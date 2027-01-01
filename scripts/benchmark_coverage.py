"""Repeatable benchmark measuring branch coverage before and after ChartCode Auto-Cover.

Usage:
    backend\\.venv\\Scripts\\python.exe scripts/benchmark_coverage.py
"""

from __future__ import annotations

import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from parsers import parse_code_to_cfg  # noqa: E402


PRESETS = [
    (
        "Binary Search",
        "binary_search",
        """def binary_search(arr, target):
    left = 0
    right = len(arr) - 1

    while left <= right:
        mid = (left + right) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            left = mid + 1
        else:
            right = mid - 1

    return -1
""",
        ["binary_search([1, 3, 5, 7, 9], 7)"],
    ),
    (
        "FizzBuzz",
        "fizz_buzz",
        """def fizz_buzz(n):
    for i in range(1, n + 1):
        if i % 15 == 0:
            print("FizzBuzz")
        elif i % 3 == 0:
            print("Fizz")
        elif i % 5 == 0:
            print("Buzz")
        else:
            print(i)
""",
        ["fizz_buzz(3)"],
    ),
    (
        "Factorial",
        "factorial",
        """def factorial(n):
    if n < 0:
        return -1
    if n == 0 or n == 1:
        return 1

    result = 1
    for i in range(2, n + 1):
        result *= i
    return result
""",
        ["factorial(5)"],
    ),
]


def load_worker_namespace() -> dict:
    tracer_ts = (ROOT / "frontend" / "src" / "workers" / "pythonTracerScript.ts").read_text(
        encoding="utf-8"
    )
    autocover_ts = (ROOT / "frontend" / "src" / "workers" / "pythonAutoCoverScript.ts").read_text(
        encoding="utf-8"
    )
    m_tracer = re.search(r"String\.raw`([\s\S]*?)`;", tracer_ts)
    m_auto = re.search(r"String\.raw`([\s\S]*?)`;", autocover_ts)
    if not m_tracer or not m_auto:
        raise RuntimeError("Could not extract Python scripts from frontend/src/workers.")

    ns: dict = {}
    exec(m_tracer.group(1), ns)
    exec(m_auto.group(1), ns)
    return ns


def build_branch_specs(code: str, fn_name: str) -> list[dict]:
    res = parse_code_to_cfg(code, "python", function_name=fn_name)
    node_map = {n.id: n for n in res.nodes}
    out_edges: dict[str, list] = {n.id: [] for n in res.nodes}
    for e in res.edges:
        out_edges.setdefault(e.source, []).append(e)

    specs: list[dict] = []
    for e in res.edges:
        src = node_map.get(e.source)
        tgt = node_map.get(e.target)
        if not src or not tgt:
            continue
        if e.label in ("loop", "while", "recursive") or not e.label:
            continue
        if src.type not in ("decision", "loop"):
            continue
        sib_ret = [
            [node_map[s.target].startLine, node_map[s.target].endLine]
            for s in out_edges.get(src.id, [])
            if s.id != e.id and node_map[s.target].type == "return"
        ]
        specs.append(
            {
                "id": e.id,
                "srcType": src.type,
                "srcStart": src.startLine,
                "srcEnd": src.endLine,
                "tgtStart": tgt.startLine,
                "tgtEnd": tgt.endLine,
                "tgtType": tgt.type,
                "label": e.label,
                "sibRetRanges": sib_ret,
            }
        )
    return specs


def main() -> None:
    ns = load_worker_namespace()
    print("| Program | Starter Call | Before | After | Added Inputs | Candidates Tested |")
    print("| :--- | :--- | :--- | :--- | :--- | :--- |")
    for title, fn_name, code, starter in PRESETS:
        specs = build_branch_specs(code, fn_name)
        res = json.loads(
            ns["run_chartcode_autocover"](code, fn_name, starter, specs, 40, 500)
        )
        total = max(1, res["totalBranches"])
        before_pct = round(res["beforeCovered"] / total * 100)
        after_pct = round(res["afterCovered"] / total * 100)
        print(
            f"| {title} | `{starter[0]}` | "
            f"{before_pct}% ({res['beforeCovered']}/{res['totalBranches']}) | "
            f"{after_pct}% ({res['afterCovered']}/{res['totalBranches']}) | "
            f"+{len(res['keptCalls'])} | {res['candidatesTested']} |"
        )


if __name__ == "__main__":
    main()
