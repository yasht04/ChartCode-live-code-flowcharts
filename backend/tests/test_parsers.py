from fastapi.testclient import TestClient

from main import app
from parsers import parse_code_to_cfg

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"


def test_parse_endpoint_empty_code():
    resp = client.post("/api/parse", json={"code": "   \n  ", "language": "python"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["nodes"] == []
    assert data["edges"] == []
    assert data["hasSyntaxError"] is False
    assert data["metrics"]["nodeCount"] == 0


def test_python_nested_conditionals_and_loop():
    code = """
def classify(nums):
    total = 0
    for n in nums:
        if n > 0:
            if n % 2 == 0:
                total += n
            else:
                print(n)
        elif n < 0:
            continue
        else:
            break
    return total
"""
    res = parse_code_to_cfg(code, "python")
    assert not res.hasSyntaxError
    node_types = {n.type for n in res.nodes}
    assert {"start", "end", "process", "loop", "decision", "return", "call"}.issubset(node_types)

    # True / False labeled edges and loop back-edge exist
    labels = {e.label for e in res.edges if e.label}
    assert "True" in labels
    assert "False" in labels
    assert "loop" in labels

    # Decision points: 1 for + 1 if + 1 if + 1 elif = 4 => complexity 5
    assert res.metrics.cyclomaticComplexity == 5
    assert res.metrics.nodeCount == len(res.nodes)
    assert res.metrics.parseTimeMs >= 0


def test_python_syntax_error_graceful():
    code = "def broken(x):\n    if x > 0:\n        print(x\n"
    resp = client.post("/api/parse", json={"code": code, "language": "python"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["hasSyntaxError"] is True
    assert data["errorMessage"]


def test_javascript_switch_loop_and_nested_if():
    code = """
function evaluate(items, mode) {
  let result = 0;
  for (let i = 0; i < items.length; i++) {
    switch (mode) {
      case "add":
        if (items[i] > 0) {
          result += items[i];
        }
        break;
      case "log":
        console.log(items[i]);
        break;
      default:
        result = 0;
    }
  }
  return result;
}
"""
    res = parse_code_to_cfg(code, "javascript")
    assert not res.hasSyntaxError
    node_types = {n.type for n in res.nodes}
    assert {"start", "end", "loop", "decision", "call", "return"}.issubset(node_types)
    edge_labels = {e.label for e in res.edges if e.label}
    assert "True" in edge_labels
    assert "False" in edge_labels
    assert any(lbl.startswith("case ") for lbl in edge_labels)
    assert "default" in edge_labels
    # for(1) + case add(1) + if(1) + case log(1) = 4 => complexity 5
    assert res.metrics.cyclomaticComplexity == 5


def test_javascript_syntax_error_graceful():
    code = "function foo(a) { if (a > 1 { return a; }"
    res = parse_code_to_cfg(code, "javascript")
    assert res.hasSyntaxError is True
    assert res.errorMessage is not None


def test_java_nested_conditionals_and_while():
    code = """
public class Search {
    public static int binarySearch(int[] arr, int target) {
        int left = 0;
        int right = arr.length - 1;
        while (left <= right) {
            int mid = (left + right) / 2;
            if (arr[mid] == target) {
                return mid;
            } else if (arr[mid] < target) {
                left = mid + 1;
            } else {
                right = mid - 1;
            }
        }
        return -1;
    }
}
"""
    res = parse_code_to_cfg(code, "java")
    assert not res.hasSyntaxError
    node_types = {n.type for n in res.nodes}
    assert {"start", "end", "process", "loop", "decision", "return"}.issubset(node_types)
    # while(1) + if(1) + else if(1) = 3 => complexity 4
    assert res.metrics.cyclomaticComplexity == 4
    start_node = next(n for n in res.nodes if n.type == "start")
    assert "binarySearch" in start_node.label


def test_java_syntax_error_graceful():
    code = "public class Broken { public void test() { if (x > 0) { "
    res = parse_code_to_cfg(code, "java")
    assert res.hasSyntaxError is True
    assert res.errorMessage is not None


def test_cpp_loops_switch_and_nested_if():
    code = """
#include <iostream>

int process(int n) {
    int sum = 0;
    for (int i = 0; i < n; i++) {
        if (i % 2 == 0) {
            while (sum < 10) {
                sum++;
            }
        } else {
            sum += i;
        }
    }
    return sum;
}
"""
    res = parse_code_to_cfg(code, "cpp")
    assert not res.hasSyntaxError
    node_types = {n.type for n in res.nodes}
    assert {"start", "end", "process", "loop", "decision", "return"}.issubset(node_types)
    # for(1) + if(1) + while(1) = 3 => complexity 4
    assert res.metrics.cyclomaticComplexity == 4


def test_cpp_syntax_error_graceful():
    code = "int main() { for (int i = 0; i < 10 { return 0; }"
    res = parse_code_to_cfg(code, "cpp")
    assert res.hasSyntaxError is True
    assert res.errorMessage is not None


def test_api_parse_rejects_invalid_language():
    resp = client.post("/api/parse", json={"code": "x = 1", "language": "ruby"})
    assert resp.status_code == 422


def test_line_numbers_are_positive_and_ordered():
    code = "x = 1\nif x > 0:\n    print(x)\n"
    res = parse_code_to_cfg(code, "python")
    assert not res.hasSyntaxError
    for node in res.nodes:
        assert node.startLine >= 1
        assert node.endLine >= node.startLine


def test_python_unreachable_code_detection():
    code = """
def sample(x):
    return x + 1
    y = 2
    print(y)
"""
    res = parse_code_to_cfg(code, "python")
    assert not res.hasSyntaxError
    unreachable = [n for n in res.nodes if n.isUnreachable]
    assert len(unreachable) >= 2
    diag_codes = {d.code for d in res.diagnostics}
    assert "UNREACHABLE_CODE" in diag_codes


def test_python_infinite_loop_detection():
    code = """
def spin():
    x = 0
    while True:
        x += 1
"""
    res = parse_code_to_cfg(code, "python")
    assert not res.hasSyntaxError
    inf_nodes = [n for n in res.nodes if n.isInfiniteLoop]
    assert len(inf_nodes) == 1
    assert any(d.code == "INFINITE_LOOP" and d.severity == "error" for d in res.diagnostics)


def test_python_while_true_with_return_not_infinite():
    code = """
def find(n):
    i = 0
    while True:
        if i == n:
            return i
        i += 1
"""
    res = parse_code_to_cfg(code, "python")
    assert not res.hasSyntaxError
    assert all(not n.isInfiniteLoop for n in res.nodes)
    assert any(d.code == "UNCONDITIONAL_LOOP" and d.severity == "info" for d in res.diagnostics)


def test_deep_nesting_and_cognitive_complexity():
    code = """
def deep(a, b, c, d):
    if a:
        if b:
            if c:
                if d:
                    return 1
    return 0
"""
    res = parse_code_to_cfg(code, "python")
    assert res.metrics.maxNestingDepth == 4
    # cognitive: 1 + 2 + 3 + 4 = 10
    assert res.metrics.cognitiveComplexity == 10
    assert any(d.code == "DEEP_NESTING" for d in res.diagnostics)
    assert res.metrics.maintainabilityGrade in ("B", "C", "D", "F")


def test_python_multi_function_and_callgraph():
    code = """
def helper(x):
    return x * 2

def fact(n):
    if n <= 1:
        return 1
    return n * fact(n - 1)

def main():
    return helper(fact(4))
"""
    res_sel = parse_code_to_cfg(code, "python", function_name="fact")
    assert res_sel.functions == ["helper", "fact", "main"]
    assert res_sel.selectedFunction == "fact"
    assert any("fact" in n.label for n in res_sel.nodes if n.type == "start")

    res_cg = parse_code_to_cfg(code, "python", view_mode="callgraph")
    assert res_cg.viewMode == "callgraph"
    assert len(res_cg.nodes) == 3
    labels = {e.label for e in res_cg.edges}
    assert "recursive" in labels
    assert "calls" in labels
    assert any(n.isRecursive and "fact" in n.label for n in res_cg.nodes)


def test_javascript_callgraph_and_unreachable():
    code = """
function helper(x) {
  return x + 1;
  console.log("never");
}
function run(n) {
  return helper(n);
}
"""
    res_cfg = parse_code_to_cfg(code, "javascript", function_name="helper")
    assert any(n.isUnreachable for n in res_cfg.nodes)
    res_cg = parse_code_to_cfg(code, "javascript", view_mode="callgraph")
    assert res_cg.functions == ["helper", "run"]
    assert len(res_cg.edges) == 1


def test_java_multi_method_and_callgraph():
    code = """
public class MathOps {
    public static int fib(int n) {
        if (n <= 1) return n;
        return fib(n - 1) + fib(n - 2);
    }
    public static int run() {
        return fib(6);
    }
}
"""
    res = parse_code_to_cfg(code, "java", view_mode="callgraph")
    assert res.functions == ["fib", "run"]
    assert any(n.isRecursive for n in res.nodes)
    assert len(res.edges) == 2


def test_cpp_multi_function_and_infinite_loop():
    code = """
int helper(int x) {
    for (;;) {
        x++;
    }
    return x;
}
int main() {
    return helper(1);
}
"""
    res_cfg = parse_code_to_cfg(code, "cpp", function_name="helper")
    assert any(n.isInfiniteLoop for n in res_cfg.nodes)
    res_cg = parse_code_to_cfg(code, "cpp", view_mode="callgraph")
    assert res_cg.functions == ["helper", "main"]
    assert len(res_cg.edges) == 1


def test_stale_function_name_falls_back_to_first_function():
    code = """
def helper(x):
    return x * 2
    y = 999

def main():
    return helper(4)
"""
    res = parse_code_to_cfg(code, "python", function_name="does_not_exist")
    assert res.selectedFunction == "helper"
    assert res.functions == ["helper", "main"]
    unreachable = [n for n in res.nodes if n.isUnreachable]
    assert len(unreachable) == 1
    assert unreachable[0].startLine == 4


def test_server_side_trace_endpoint_removed():
    resp = client.post("/api/trace", json={"code": "print(1)", "language": "python"})
    assert resp.status_code == 404


def test_parse_endpoint_enforces_size_limit():
    huge = "x = 1\n" * 12000
    resp = client.post("/api/parse", json={"code": huge, "language": "python"})
    assert resp.status_code == 413



