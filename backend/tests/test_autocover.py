from pathlib import Path
import re

import pytest

from parsers import parse_code_to_cfg

ROOT = Path(__file__).resolve().parent.parent.parent


def _load_worker_python_namespace() -> dict:
    tracer_ts = (ROOT / "frontend" / "src" / "workers" / "pythonTracerScript.ts").read_text(
        encoding="utf-8"
    )
    autocover_ts = (ROOT / "frontend" / "src" / "workers" / "pythonAutoCoverScript.ts").read_text(
        encoding="utf-8"
    )
    m_tracer = re.search(r"String\.raw`([\s\S]*?)`;", tracer_ts)
    m_auto = re.search(r"String\.raw`([\s\S]*?)`;", autocover_ts)
    assert m_tracer and m_auto

    ns: dict = {}
    exec(m_tracer.group(1), ns)
    exec(m_auto.group(1), ns)
    return ns


def _build_branch_specs(code: str, fn_name: str) -> list[dict]:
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


@pytest.mark.parametrize(
    "expr",
    [
        "foo(1, -5)",
        "foo([1, 2, 3], {'a': True})",
        "foo((1, 'hi'), None)",
        "foo(x=False, y=[])",
    ],
)
def test_validate_literal_call_accepts_safe_literals(expr: str):
    ns = _load_worker_python_namespace()
    ok, _ = ns["validate_literal_call"](expr, "foo")
    assert ok is True


@pytest.mark.parametrize(
    "expr",
    [
        "other(1)",
        "foo(open('x'))",
        "foo(1 + 2)",
        "foo([i for i in range(3)])",
        "foo(*[1, 2])",
        "foo(**{'a': 1})",
        "foo(x)",
        "1; foo(1)",
    ],
)
def test_validate_literal_call_rejects_non_literals_and_wrong_calls(expr: str):
    ns = _load_worker_python_namespace()
    ok, _ = ns["validate_literal_call"](expr, "foo")
    assert ok is False


def test_autocover_improves_branch_coverage_on_all_presets():
    import json

    ns = _load_worker_python_namespace()
    presets = [
        (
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

    for fn_name, code, starter in presets:
        specs = _build_branch_specs(code, fn_name)
        raw = ns["run_chartcode_autocover"](code, fn_name, starter, specs, 40, 500)
        res = json.loads(raw)
        assert res["afterCovered"] > res["beforeCovered"], f"{fn_name} did not improve: {res}"
        assert res["candidatesTested"] <= 40
        assert len(res["keptCalls"]) >= 1
        assert res["afterCovered"] == res["totalBranches"], f"{fn_name} missed branches: {res}"
