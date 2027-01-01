from __future__ import annotations

import argparse
from dataclasses import dataclass, field
from pathlib import Path
import subprocess
import sys
from typing import Optional

from parsers import parse_code_to_cfg
from schemas import Diagnostic, FlowEdge, FlowNode, ParseResponse, SupportedLanguage

BOT_MARKER = "<!-- chartcode-pr-bot -->"
MAX_REPORT_CHARS = 62_000  # Safely under GitHub's 65,536 comment limit

EXT_TO_LANG: dict[str, SupportedLanguage] = {
    ".py": "python",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".java": "java",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".h": "cpp",
}


def detect_language(path: str) -> Optional[SupportedLanguage]:
    return EXT_TO_LANG.get(Path(path).suffix.lower())


def _escape_mermaid(label: str) -> str:
    return (
        label.replace('"', "#quot;")
        .replace("[", "#91;")
        .replace("]", "#93;")
        .replace("{", "#123;")
        .replace("}", "#125;")
        .replace("<", "#lt;")
        .replace(">", "#gt;")
    )


def generate_mermaid(nodes: list[FlowNode], edges: list[FlowEdge]) -> str:
    """Render a CFG as Mermaid.js flowchart TD syntax."""
    if not nodes:
        return "flowchart TD\n"

    lines: list[str] = ["flowchart TD"]
    for n in nodes:
        text = _escape_mermaid(n.label)
        if n.type in ("start", "end"):
            lines.append(f'    {n.id}(["{text}"])')
        elif n.type == "decision":
            lines.append(f'    {n.id}{{"{text}"}}')
        elif n.type == "loop":
            lines.append(f'    {n.id}{{{{"{text}"}}}}')
        elif n.type == "call":
            lines.append(f'    {n.id}[["{text}"]]')
        elif n.type == "return":
            lines.append(f'    {n.id}[/"{text}"/]')
        else:
            lines.append(f'    {n.id}["{text}"]')

    if edges:
        lines.append("")
    for e in edges:
        if e.label:
            lbl = _escape_mermaid(e.label)
            lines.append(f'    {e.source} -->|"{lbl}"| {e.target}')
        else:
            lines.append(f"    {e.source} --> {e.target}")
    return "\n".join(lines) + "\n"


def _run_git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )


def _git_show(ref: str, path: str, cwd: Path) -> Optional[str]:
    proc = _run_git(["show", f"{ref}:{path}"], cwd)
    if proc.returncode != 0:
        return None
    return proc.stdout


@dataclass
class ChangedFile:
    status: str  # A, D, M, R
    old_path: Optional[str]
    new_path: Optional[str]
    old_code: Optional[str]
    new_code: Optional[str]
    language: SupportedLanguage


def _collect_pr_diff_files(base: str, head: str, cwd: Path) -> list[ChangedFile]:
    proc = _run_git(["diff", "--name-status", "-M", base, head], cwd)
    if proc.returncode != 0:
        raise RuntimeError(f"git diff failed: {proc.stderr.strip() or proc.stdout.strip()}")

    changed: list[ChangedFile] = []
    for raw_line in proc.stdout.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split("\t")
        code = parts[0]
        status = code[0]

        if status == "R" and len(parts) >= 3:
            old_path, new_path = parts[1], parts[2]
            lang = detect_language(new_path) or detect_language(old_path)
            if not lang:
                continue
            changed.append(
                ChangedFile(
                    status="R",
                    old_path=old_path,
                    new_path=new_path,
                    old_code=_git_show(base, old_path, cwd),
                    new_code=_git_show(head, new_path, cwd),
                    language=lang,
                )
            )
        elif status == "A" and len(parts) >= 2:
            new_path = parts[1]
            lang = detect_language(new_path)
            if not lang:
                continue
            changed.append(
                ChangedFile(
                    status="A",
                    old_path=None,
                    new_path=new_path,
                    old_code=None,
                    new_code=_git_show(head, new_path, cwd),
                    language=lang,
                )
            )
        elif status == "D" and len(parts) >= 2:
            old_path = parts[1]
            lang = detect_language(old_path)
            if not lang:
                continue
            changed.append(
                ChangedFile(
                    status="D",
                    old_path=old_path,
                    new_path=None,
                    old_code=_git_show(base, old_path, cwd),
                    new_code=None,
                    language=lang,
                )
            )
        elif len(parts) >= 2:
            path = parts[1]
            lang = detect_language(path)
            if not lang:
                continue
            changed.append(
                ChangedFile(
                    status="M",
                    old_path=path,
                    new_path=path,
                    old_code=_git_show(base, path, cwd),
                    new_code=_git_show(head, path, cwd),
                    language=lang,
                )
            )

    return changed


def _parse_functions_map(code: Optional[str], language: SupportedLanguage) -> dict[str, ParseResponse]:
    if not code or not code.strip():
        return {}
    initial = parse_code_to_cfg(code, language, view_mode="cfg")
    if not initial.functions:
        return {"<module>": initial}

    result: dict[str, ParseResponse] = {}
    for fn_name in initial.functions:
        result[fn_name] = parse_code_to_cfg(
            code, language, function_name=fn_name, view_mode="cfg"
        )
    return result


@dataclass
class FunctionReport:
    file_path: str
    function_name: str
    change_type: str  # Added, Deleted, Modified, Renamed
    before_cc: Optional[int]
    after_cc: Optional[int]
    before_grade: Optional[str]
    after_grade: Optional[str]
    new_diagnostics: list[Diagnostic] = field(default_factory=list)
    mermaid: Optional[str] = None


def _diag_key(d: Diagnostic) -> tuple[str, str]:
    return (d.code, d.message)


def _match_renamed_functions(
    removed_fns: dict[str, ParseResponse],
    added_fns: dict[str, ParseResponse],
) -> list[tuple[str, str]]:
    """Pair removed/added functions whose normalized node label sequences match."""
    pairs: list[tuple[str, str]] = []
    used_added: set[str] = set()

    def sig(res: ParseResponse) -> tuple[tuple[str, str], ...]:
        return tuple((n.type, n.label) for n in res.nodes if n.type not in ("start", "end"))

    for old_name, old_res in removed_fns.items():
        old_sig = sig(old_res)
        if not old_sig:
            continue
        for new_name, new_res in added_fns.items():
            if new_name in used_added:
                continue
            if sig(new_res) == old_sig:
                pairs.append((old_name, new_name))
                used_added.add(new_name)
                break
    return pairs


def _format_cc_delta(before_cc: Optional[int], after_cc: Optional[int]) -> str:
    if before_cc is None and after_cc is not None:
        return f"- -> {after_cc}"
    if before_cc is not None and after_cc is None:
        return f"{before_cc} -> -"
    if before_cc is None or after_cc is None:
        return "-"
    delta = after_cc - before_cc
    if delta == 0:
        return f"{before_cc} -> {after_cc} (0)"
    sign = "+" if delta > 0 else ""
    return f"{before_cc} -> {after_cc} ({sign}{delta})"


def _format_grade_delta(before_grade: Optional[str], after_grade: Optional[str]) -> str:
    if before_grade is None and after_grade is not None:
        return f"- -> {after_grade}"
    if before_grade is not None and after_grade is None:
        return f"{before_grade} -> -"
    if before_grade is None or after_grade is None:
        return "-"
    return f"{before_grade} -> {after_grade}"


def analyze_changed_files(files: list[ChangedFile]) -> tuple[list[FunctionReport], bool]:
    """Compare before/after CFG metrics and diagnostics for changed files."""
    reports: list[FunctionReport] = []
    has_new_unreachable = False

    for cf in files:
        display_path = cf.new_path or cf.old_path or "unknown"
        if cf.status == "R" and cf.old_path and cf.new_path:
            display_path = f"{cf.old_path} -> {cf.new_path}"

        before_map = _parse_functions_map(cf.old_code, cf.language)
        after_map = _parse_functions_map(cf.new_code, cf.language)

        before_names = set(before_map.keys())
        after_names = set(after_map.keys())
        common_names = sorted(before_names & after_names)
        removed_only = {k: before_map[k] for k in sorted(before_names - after_names)}
        added_only = {k: after_map[k] for k in sorted(after_names - before_names)}

        renamed_pairs = _match_renamed_functions(removed_only, added_only)
        renamed_old = {o for o, _ in renamed_pairs}
        renamed_new = {n for _, n in renamed_pairs}

        for old_name, new_name in renamed_pairs:
            b = removed_only[old_name]
            a = added_only[new_name]
            b_keys = {_diag_key(d) for d in b.diagnostics}
            new_diags = [d for d in a.diagnostics if _diag_key(d) not in b_keys]
            if any(d.code == "UNREACHABLE_CODE" for d in new_diags):
                has_new_unreachable = True
            reports.append(
                FunctionReport(
                    file_path=display_path,
                    function_name=f"{old_name} -> {new_name}",
                    change_type="Renamed",
                    before_cc=b.metrics.cyclomaticComplexity,
                    after_cc=a.metrics.cyclomaticComplexity,
                    before_grade=b.metrics.maintainabilityGrade,
                    after_grade=a.metrics.maintainabilityGrade,
                    new_diagnostics=new_diags,
                    mermaid=generate_mermaid(a.nodes, a.edges),
                )
            )

        for fn_name in common_names:
            b = before_map[fn_name]
            a = after_map[fn_name]
            b_sig = tuple((n.type, n.label) for n in b.nodes)
            a_sig = tuple((n.type, n.label) for n in a.nodes)
            b_keys = {_diag_key(d) for d in b.diagnostics}
            new_diags = [d for d in a.diagnostics if _diag_key(d) not in b_keys]
            if (
                b_sig == a_sig
                and b.metrics.cyclomaticComplexity == a.metrics.cyclomaticComplexity
                and b.metrics.maintainabilityGrade == a.metrics.maintainabilityGrade
                and not new_diags
            ):
                continue
            if any(d.code == "UNREACHABLE_CODE" for d in new_diags):
                has_new_unreachable = True
            reports.append(
                FunctionReport(
                    file_path=display_path,
                    function_name=fn_name,
                    change_type="Modified",
                    before_cc=b.metrics.cyclomaticComplexity,
                    after_cc=a.metrics.cyclomaticComplexity,
                    before_grade=b.metrics.maintainabilityGrade,
                    after_grade=a.metrics.maintainabilityGrade,
                    new_diagnostics=new_diags,
                    mermaid=generate_mermaid(a.nodes, a.edges),
                )
            )

        for fn_name, a in added_only.items():
            if fn_name in renamed_new:
                continue
            new_diags = list(a.diagnostics)
            if any(d.code == "UNREACHABLE_CODE" for d in new_diags):
                has_new_unreachable = True
            reports.append(
                FunctionReport(
                    file_path=display_path,
                    function_name=fn_name,
                    change_type="Added",
                    before_cc=None,
                    after_cc=a.metrics.cyclomaticComplexity,
                    before_grade=None,
                    after_grade=a.metrics.maintainabilityGrade,
                    new_diagnostics=new_diags,
                    mermaid=generate_mermaid(a.nodes, a.edges),
                )
            )

        for fn_name, b in removed_only.items():
            if fn_name in renamed_old:
                continue
            reports.append(
                FunctionReport(
                    file_path=display_path,
                    function_name=fn_name,
                    change_type="Deleted",
                    before_cc=b.metrics.cyclomaticComplexity,
                    after_cc=None,
                    before_grade=b.metrics.maintainabilityGrade,
                    after_grade=None,
                    new_diagnostics=[],
                    mermaid=None,
                )
            )

    return reports, has_new_unreachable


def render_markdown_report(
    reports: list[FunctionReport],
    title: str = "ChartCode PR Report",
    max_chars: int = MAX_REPORT_CHARS,
) -> str:
    """Build a GitHub-safe Markdown PR report staying under max_chars."""
    header = [BOT_MARKER, f"## {title}", ""]

    if not reports:
        header.append("No supported source-file function changes detected.")
        return "\n".join(header) + "\n"

    table_header = [
        "| File | Function | Status | Complexity | Grade | New Warnings |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
    ]
    table_rows = [
        f"| `{r.file_path}` | `{r.function_name}` | {r.change_type} | "
        f"`{_format_cc_delta(r.before_cc, r.after_cc)}` | "
        f"`{_format_grade_delta(r.before_grade, r.after_grade)}` | "
        f"{len(r.new_diagnostics)} |"
        for r in reports
    ]

    warnings: list[str] = []
    for r in reports:
        for d in r.new_diagnostics:
            sev = d.severity.upper()
            warnings.append(
                f"- **[{sev}]** `{r.file_path}:{d.startLine}` (`{r.function_name}` / `{d.code}`): {d.message}"
            )

    warnings_section = ["", "### Static Analysis Findings", ""]
    if warnings:
        warnings_section.extend(warnings)
    else:
        warnings_section.append("No new static analysis warnings introduced.")

    mermaid_blocks: list[str] = []
    for r in reports:
        if r.mermaid and r.change_type in ("Modified", "Added", "Renamed", "Analyzed"):
            mermaid_blocks.append(
                "\n".join(
                    [
                        f"<details>",
                        f"<summary><code>{r.file_path}</code> :: <code>{r.function_name}</code> ({r.change_type})</summary>",
                        "",
                        "```mermaid",
                        r.mermaid.rstrip(),
                        "```",
                        "",
                        "</details>",
                    ]
                )
            )

    def assemble(rows: list[str], warns: list[str], blocks: list[str], note: str = "") -> str:
        parts = header + table_header + rows + warns
        if blocks:
            parts.extend(["", "### Flowcharts", ""])
            parts.extend(blocks)
        if note:
            parts.extend(["", f"> {note}"])
        return "\n".join(parts).strip() + "\n"

    full = assemble(table_rows, warnings_section, mermaid_blocks)
    if len(full) <= max_chars:
        return full

    # Step 1: drop Mermaid blocks from the end until under limit
    kept_blocks = list(mermaid_blocks)
    dropped_blocks = 0
    while kept_blocks and len(
        assemble(
            table_rows,
            warnings_section,
            kept_blocks,
            f"Report truncated: omitted {dropped_blocks} flowchart block(s) to stay under GitHub's 65,536-character limit.",
        )
    ) > max_chars:
        kept_blocks.pop()
        dropped_blocks += 1

    if dropped_blocks > 0:
        candidate = assemble(
            table_rows,
            warnings_section,
            kept_blocks,
            f"Report truncated: omitted {dropped_blocks} flowchart block(s) to stay under GitHub's 65,536-character limit.",
        )
        if len(candidate) <= max_chars:
            return candidate

    # Step 2: trim warnings list if still too large
    kept_warns = list(warnings)
    dropped_warns = 0
    while kept_warns:
        warn_sec = ["", "### Static Analysis Findings", ""] + kept_warns
        candidate = assemble(
            table_rows,
            warn_sec,
            [],
            f"Report truncated: omitted {dropped_blocks} flowchart block(s) and {dropped_warns} warning(s).",
        )
        if len(candidate) <= max_chars:
            return candidate
        kept_warns.pop()
        dropped_warns += 1

    # Step 3: trim table rows as a last resort
    kept_rows = list(table_rows)
    dropped_rows = 0
    while kept_rows:
        warn_sec = ["", "### Static Analysis Findings", "", "Warnings omitted due to report size limit."]
        candidate = assemble(
            kept_rows,
            warn_sec,
            [],
            f"Report truncated: omitted {dropped_rows} function row(s) to stay under GitHub's 65,536-character limit.",
        )
        if len(candidate) <= max_chars:
            return candidate
        kept_rows.pop()
        dropped_rows += 1

    # Hard fallback guarantee
    return (BOT_MARKER + "\n## ChartCode PR Report\n\nReport truncated due to size limit.\n")[:max_chars]


def _cmd_pr_diff(args: argparse.Namespace) -> int:
    cwd = Path.cwd()
    files = _collect_pr_diff_files(args.base, args.head, cwd)
    reports, has_new_unreachable = analyze_changed_files(files)
    markdown = render_markdown_report(reports, title="ChartCode PR Report")

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(markdown, encoding="utf-8")

    if args.fail_on_unreachable and has_new_unreachable:
        return 1
    return 0


def _cmd_analyze(args: argparse.Namespace) -> int:
    cwd = Path.cwd()
    reports: list[FunctionReport] = []
    has_unreachable = False

    for raw_file in args.files:
        file_path = Path(raw_file)
        if not file_path.is_absolute():
            file_path = cwd / file_path
        lang = detect_language(str(file_path))
        if not lang or not file_path.is_file():
            continue
        code = file_path.read_text(encoding="utf-8", errors="replace")
        fn_map = _parse_functions_map(code, lang)
        rel = str(raw_file).replace("\\", "/")
        for fn_name, res in fn_map.items():
            if any(d.code == "UNREACHABLE_CODE" for d in res.diagnostics):
                has_unreachable = True
            reports.append(
                FunctionReport(
                    file_path=rel,
                    function_name=fn_name,
                    change_type="Analyzed",
                    before_cc=None,
                    after_cc=res.metrics.cyclomaticComplexity,
                    before_grade=None,
                    after_grade=res.metrics.maintainabilityGrade,
                    new_diagnostics=list(res.diagnostics),
                    mermaid=generate_mermaid(res.nodes, res.edges),
                )
            )

    markdown = render_markdown_report(reports, title="ChartCode Analysis Report")
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(markdown, encoding="utf-8")

    if args.fail_on_unreachable and has_unreachable:
        return 1
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="chartcode-cli",
        description="Analyze code changes and generate ChartCode Markdown reports.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    pr_diff = sub.add_parser("pr-diff", help="Analyze changed functions between two git refs.")
    pr_diff.add_argument("--base", required=True, help="Base git ref (e.g. origin/main).")
    pr_diff.add_argument("--head", required=True, help="Head git ref (e.g. HEAD).")
    pr_diff.add_argument("--output", required=True, help="Output Markdown file path.")
    pr_diff.add_argument(
        "--fail-on-unreachable",
        action="store_true",
        help="Exit with code 1 if new unreachable code is introduced.",
    )
    pr_diff.set_defaults(func=_cmd_pr_diff)

    analyze = sub.add_parser("analyze", help="Analyze one or more source files directly.")
    analyze.add_argument("--files", nargs="+", required=True, help="Source files to analyze.")
    analyze.add_argument("--output", required=True, help="Output Markdown file path.")
    analyze.add_argument(
        "--fail-on-unreachable",
        action="store_true",
        help="Exit with code 1 if unreachable code is found.",
    )
    analyze.set_defaults(func=_cmd_analyze)

    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
