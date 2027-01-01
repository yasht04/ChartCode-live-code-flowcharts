import pytest
from fastapi.testclient import TestClient

from executor import trace_python_code
from main import app

client = TestClient(app)


def test_trace_binary_search_with_entry_call():
    code = """
def binary_search(arr, target):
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
"""
    res = trace_python_code(code, entry_call="binary_search([1, 3, 5, 7, 9], 7)")
    assert res.error is None
    assert len(res.steps) > 5
    assert res.returnValue == "3"
    assert len(res.hitCounts) > 0
    assert any(s.locals.get("mid") == "3" for s in res.steps)


def test_trace_captures_stdout_and_delta():
    code = """
for i in range(3):
    print("val", i)
"""
    res = trace_python_code(code)
    assert res.error is None
    assert res.stdout == "val 0\nval 1\nval 2\n"
    deltas = [s.stdoutDelta for s in res.steps if s.stdoutDelta]
    assert "".join(deltas) == "val 0\nval 1\nval 2\n"
    assert res.hitCounts.get(3) == 3


def test_trace_blocks_unsafe_imports_and_builtins():
    for snippet in [
        "import os\nos.listdir('.')",
        "import subprocess\nsubprocess.run(['echo', 'hi'])",
        "f = open('secret.txt', 'r')",
        "eval('1 + 1')",
        "x = ().__class__.__bases__",
    ]:
        res = trace_python_code(snippet)
        assert res.error is not None
        assert "blocked" in res.error.lower() or "security" in res.error.lower()


def test_trace_allows_safe_math_module():
    code = """
import math
result = math.factorial(5)
print(result)
"""
    res = trace_python_code(code)
    assert res.error is None
    assert res.stdout.strip() == "120"


def test_trace_infinite_loop_step_limit():
    code = """
x = 0
while True:
    x += 1
"""
    res = trace_python_code(code, max_steps=60)
    assert res.truncated is True
    assert res.error is not None
    assert "step" in res.error.lower() or "limit" in res.error.lower()
    assert len(res.steps) == 60


def test_trace_endpoint_returns_200_and_enforces_size_limit():
    resp = client.post("/api/trace", json={"code": "x = 1 + 2\nprint(x)", "language": "python"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["stdout"].strip() == "3"
    assert len(data["steps"]) >= 2

    huge = "x = 1\n" * 12000
    resp_big = client.post("/api/trace", json={"code": huge, "language": "python"})
    assert resp_big.status_code == 413


@pytest.mark.parametrize("code", [
    "import collections\nx = collections._sys",
    "from collections import _sys as s",
    "import dataclasses\nx = dataclasses.sys",
    "import enum\nx = enum.bltns",
    "g = (i for i in [1])\nx = g.gi_frame",
    "import string\nx = string.Formatter",
    "x = __builtins__",
    "match 1:\n    case object(__class__=c):\n        pass",
])
def test_rejects_escape_routes(code):
    assert trace_python_code(code).error is not None


@pytest.mark.parametrize("code, expected", [
    ("class Node:\n    def __init__(self, v):\n        self._v = v\n    def get(self):\n        return self._v\nprint(Node(1).get())", "1"),
    ("class A:\n    def __init__(self):\n        self.x = 2\nclass B(A):\n    def __init__(self):\n        super().__init__()\nprint(B().x)", "2"),
    ("from dataclasses import dataclass\n@dataclass\nclass P:\n    x: int\nprint(P(3).x)", "3"),
    ("from enum import Enum\nclass C(Enum):\n    R = 1\nprint(C.R.value)", "1"),
    ("from collections import deque\nprint(deque([4]).popleft())", "4"),
    ("import collections.abc\nimport math\nprint(math.isqrt(25))", "5"),
    ("from typing import List\nimport heapq\nh: List[int] = []\nheapq.heappush(h, 6)\nprint(h[0])", "6"),
    ("print(bin(5), end=None)", "0b101"),
])
def test_normal_code_still_runs(code, expected):
    result = trace_python_code(code)
    assert result.error is None
    assert result.stdout.strip() == expected


def test_step_limit_cannot_be_swallowed():
    code = "i = 0\ntry:\n    while True:\n        i += 1\nexcept:\n    pass\nprint('after')"
    result = trace_python_code(code)
    assert result.truncated
    assert "trace limit" in result.error
    assert "after" not in result.stdout
