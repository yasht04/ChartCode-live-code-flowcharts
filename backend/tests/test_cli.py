from pathlib import Path
import subprocess
import sys

import cli


def _git(cwd: Path, *args: str) -> str:
    proc = subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        check=True,
    )
    return proc.stdout.strip()


def _init_repo(tmp_path: Path) -> None:
    _git(tmp_path, "init", "-b", "main")
    _git(tmp_path, "config", "user.name", "Test User")
    _git(tmp_path, "config", "user.email", "test@example.com")


def test_pr_diff_complexity_delta_unreachable_and_mermaid(tmp_path: Path, monkeypatch):
    _init_repo(tmp_path)
    src = tmp_path / "calc.py"
    src.write_text(
        "def compute(x):\n"
        "    if x > 0:\n"
        "        return x\n"
        "    return 0\n",
        encoding="utf-8",
    )
    _git(tmp_path, "add", ".")
    _git(tmp_path, "commit", "-m", "base")
    base = _git(tmp_path, "rev-parse", "HEAD")

    src.write_text(
        "def compute(x):\n"
        "    if x > 0:\n"
        "        if x % 2 == 0:\n"
        "            return x * 2\n"
        "            dead = 1\n"
        "        return x\n"
        "    return 0\n",
        encoding="utf-8",
    )
    _git(tmp_path, "add", ".")
    _git(tmp_path, "commit", "-m", "head")
    head = _git(tmp_path, "rev-parse", "HEAD")

    report_path = tmp_path / "report.md"
    monkeypatch.chdir(tmp_path)

    exit_ok = cli.main(["pr-diff", "--base", base, "--head", head, "--output", str(report_path)])
    assert exit_ok == 0
    md = report_path.read_text(encoding="utf-8")
    assert md.startswith("<!-- chartcode-pr-bot -->")
    assert "2 -> 3 (+1)" in md
    assert "UNREACHABLE_CODE" in md
    assert "<details>" in md
    assert "flowchart TD" in md
    assert "\u2014" not in md

    exit_fail = cli.main(
        [
            "pr-diff",
            "--base",
            base,
            "--head",
            head,
            "--output",
            str(report_path),
            "--fail-on-unreachable",
        ]
    )
    assert exit_fail == 1


def test_pr_diff_new_deleted_and_renamed_files_and_functions(tmp_path: Path, monkeypatch):
    _init_repo(tmp_path)
    old_mod = tmp_path / "old_mod.py"
    old_mod.write_text(
        "def greet(name):\n"
        "    if name:\n"
        "        return name\n"
        "    return 'anon'\n",
        encoding="utf-8",
    )
    drop_mod = tmp_path / "drop_me.js"
    drop_mod.write_text("function bye(x) { return x; }\n", encoding="utf-8")
    _git(tmp_path, "add", ".")
    _git(tmp_path, "commit", "-m", "base")
    base = _git(tmp_path, "rev-parse", "HEAD")

    # Rename file + rename function
    _git(tmp_path, "mv", "old_mod.py", "new_mod.py")
    (tmp_path / "new_mod.py").write_text(
        "def say_hi(name):\n"
        "    if name:\n"
        "        return name\n"
        "    return 'anon'\n",
        encoding="utf-8",
    )
    # Delete file
    _git(tmp_path, "rm", "drop_me.js")
    # Add new file with infinite loop
    (tmp_path / "spin.cpp").write_text(
        "int spin(int x) {\n"
        "    for (;;) {\n"
        "        x++;\n"
        "    }\n"
        "    return x;\n"
        "}\n",
        encoding="utf-8",
    )
    _git(tmp_path, "add", ".")
    _git(tmp_path, "commit", "-m", "changes")
    head = _git(tmp_path, "rev-parse", "HEAD")

    report_path = tmp_path / "report.md"
    monkeypatch.chdir(tmp_path)
    code = cli.main(["pr-diff", "--base", base, "--head", head, "--output", str(report_path)])
    assert code == 0

    md = report_path.read_text(encoding="utf-8")
    assert "old_mod.py -> new_mod.py" in md
    assert "greet -> say_hi" in md
    assert "Renamed" in md
    assert "drop_me.js" in md
    assert "Deleted" in md
    assert "spin.cpp" in md
    assert "Added" in md
    assert "INFINITE_LOOP" in md


def test_analyze_files_mode(tmp_path: Path, monkeypatch):
    sample = tmp_path / "demo.java"
    sample.write_text(
        "public class Demo {\n"
        "    public static int check(int n) {\n"
        "        if (n > 0) return 1;\n"
        "        return 0;\n"
        "    }\n"
        "}\n",
        encoding="utf-8",
    )
    out = tmp_path / "out.md"
    monkeypatch.chdir(tmp_path)
    exit_code = cli.main(["analyze", "--files", "demo.java", "--output", str(out)])
    assert exit_code == 0
    md = out.read_text(encoding="utf-8")
    assert md.startswith("<!-- chartcode-pr-bot -->")
    assert "check" in md
    assert "flowchart TD" in md


def test_report_truncates_safely_under_github_limit():
    huge_mermaid = "flowchart TD\n" + "\n".join(
        f'    n{i}["step {i} with a long descriptive label"] --> n{i + 1}' for i in range(400)
    )
    reports = [
        cli.FunctionReport(
            file_path=f"pkg/file_{i}.py",
            function_name=f"fn_{i}",
            change_type="Modified",
            before_cc=2,
            after_cc=5,
            before_grade="A",
            after_grade="B",
            new_diagnostics=[],
            mermaid=huge_mermaid,
        )
        for i in range(25)
    ]
    md = cli.render_markdown_report(reports)
    assert md.startswith("<!-- chartcode-pr-bot -->")
    assert len(md) < 65_536
    assert "truncated" in md.lower()
    assert "\u2014" not in md


def test_cli_module_invocation_from_caller_dir(tmp_path: Path):
    sample = tmp_path / "mod.py"
    sample.write_text("def add(a, b):\n    return a + b\n", encoding="utf-8")
    out = tmp_path / "cli_out.md"
    backend_dir = Path(__file__).resolve().parent.parent

    env_script = (
        f"import sys; sys.path.insert(0, r'{backend_dir}'); "
        "import cli; raise SystemExit(cli.main(['analyze', '--files', 'mod.py', '--output', 'cli_out.md']))"
    )
    proc = subprocess.run(
        [sys.executable, "-c", env_script],
        cwd=str(tmp_path),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert out.is_file()
    assert "add" in out.read_text(encoding="utf-8")
