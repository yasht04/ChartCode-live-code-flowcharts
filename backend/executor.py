from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from typing import Optional

from schemas import TraceResponse, TraceStep

MAX_EXECUTION_TIMEOUT_S = 2.0
MAX_TRACE_STEPS = 500
MAX_STDOUT_CHARS = 16_000

# NOTE: the AST filter below is defense in depth, NOT a security boundary.
# Never expose this to untrusted users without OS-level isolation.

# Isolated Python runner executed inside `python -I -S -c ...`
_SANDBOX_RUNNER = r"""
import ast
import io
import json
import os
import sys
import types

ALLOWED_MODULES = {
    "math",
    "collections",
    "itertools",
    "functools",
    "heapq",
    "bisect",
    "string",
    "re",
    "statistics",
    "decimal",
    "fractions",
    "typing",
    "dataclasses",
    "enum",
    "copy",
}

BLOCKED_ATTR_PREFIX = "__"
ALLOWED_DUNDER_ATTRS = {"__init__", "__str__", "__repr__", "__len__", "__lt__", "__eq__", "__name__"}
# Attributes that walk from a generator / traceback to interpreter frames
BLOCKED_ATTRS = {
    "gi_frame", "gi_code", "cr_frame", "cr_code", "ag_frame", "ag_code",
    "f_back", "f_globals", "f_locals", "f_builtins", "f_code", "tb_frame", "tb_next",
}
# Module members that reach attributes or eval() through strings
BLOCKED_MEMBERS = {"Formatter", "get_type_hints", "update_wrapper", "wraps", "singledispatch", "singledispatchmethod"}
MEMORY_LIMIT_BYTES = 256 * 1024 * 1024

SAFE_BUILTINS = {
    "abs": abs,
    "all": all,
    "any": any,
    "bool": bool,
    "chr": chr,
    "complex": complex,
    "dict": dict,
    "divmod": divmod,
    "enumerate": enumerate,
    "filter": filter,
    "float": float,
    "frozenset": frozenset,
    "hash": hash,
    "hex": hex,
    "int": int,
    "isinstance": isinstance,
    "issubclass": issubclass,
    "iter": iter,
    "len": len,
    "list": list,
    "map": map,
    "max": max,
    "min": min,
    "next": next,
    "object": object,
    "oct": oct,
    "ord": ord,
    "pow": pow,
    "range": range,
    "repr": repr,
    "reversed": reversed,
    "round": round,
    "set": set,
    "bin": bin,
    "bytes": bytes,
    "bytearray": bytearray,
    "callable": callable,
    "format": format,
    "super": super,
    "property": property,
    "staticmethod": staticmethod,
    "classmethod": classmethod,
    "__build_class__": __build_class__,  # required for any `class` statement
    "AttributeError": AttributeError,
    "NameError": NameError,
    "RecursionError": RecursionError,
    "OverflowError": OverflowError,
    "ArithmeticError": ArithmeticError,
    "LookupError": LookupError,
    "NotImplementedError": NotImplementedError,
    "slice": slice,
    "sorted": sorted,
    "str": str,
    "sum": sum,
    "tuple": tuple,
    "zip": zip,
    "True": True,
    "False": False,
    "None": None,
    "Exception": Exception,
    "ValueError": ValueError,
    "TypeError": TypeError,
    "IndexError": IndexError,
    "KeyError": KeyError,
    "ZeroDivisionError": ZeroDivisionError,
    "StopIteration": StopIteration,
    "RuntimeError": RuntimeError,
    "AssertionError": AssertionError,
}

BLOCKED_NAMES = {
    "open",
    "exec",
    "eval",
    "compile",
    "input",
    "breakpoint",
    "__import__",
    "globals",
    "locals",
    "vars",
    "getattr",
    "setattr",
    "delattr",
    "memoryview",
    "os",
    "sys",
    "subprocess",
    "shutil",
    "socket",
    "pathlib",
    "ctypes",
    "importlib",
}


class SecurityViolation(Exception):
    pass


def safe_repr(value, max_len=120):
    try:
        r = repr(value)
    except Exception:
        r = f"<{type(value).__name__}>"
    if len(r) > max_len:
        return r[: max_len - 1] + "…"
    return r


def validate_ast(tree, label="code"):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_MODULES:
                    raise SecurityViolation(f"Blocked import '{alias.name}' in {label}.")
        elif isinstance(node, ast.ImportFrom):
            mod = (node.module or "").split(".")[0]
            if node.level > 0 or mod not in ALLOWED_MODULES:
                raise SecurityViolation(f"Blocked import from '{node.module or '.'}' in {label}.")
            for alias in node.names:
                if alias.name.startswith("_") or alias.name in BLOCKED_MEMBERS:
                    raise SecurityViolation(f"Blocked import of '{alias.name}' in {label}.")
        elif isinstance(node, ast.Attribute):
            check_attr(node.attr, node.value, label)
        elif isinstance(node, ast.MatchClass):
            # `case object(attr=x)` reads attributes without an ast.Attribute node
            for attr in node.kwd_attrs:
                check_attr(attr, None, label)
        elif isinstance(node, ast.Name):
            if node.id in BLOCKED_NAMES or node.id in ("__builtins__", "__build_class__"):
                raise SecurityViolation(f"Blocked identifier '{node.id}' in {label}.")


def check_attr(attr, base, label):
    if attr.startswith(BLOCKED_ATTR_PREFIX):
        blocked = attr not in ALLOWED_DUNDER_ATTRS
    elif attr.startswith("_"):
        # Private attributes only on the user's own objects
        blocked = not (isinstance(base, ast.Name) and base.id in ("self", "cls"))
    else:
        blocked = attr in BLOCKED_ATTRS or attr in BLOCKED_MEMBERS
    if blocked:
        raise SecurityViolation(f"Blocked attribute access '{attr}' in {label}.")


def public_view(module):
    # Expose public members only, never the modules a module imported
    return types.SimpleNamespace(**{
        k: v for k, v in vars(module).items()
        if not k.startswith("_")
        and k not in BLOCKED_MEMBERS
        and not isinstance(v, types.ModuleType)
    })


def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".")[0]
    if level != 0 or root not in ALLOWED_MODULES:
        raise SecurityViolation(f"Import of '{name}' is blocked in the sandbox.")
    return public_view(__import__(name, globals, locals, fromlist, level))


def limit_resources():
    try:
        import resource  # Linux / macOS only; on Windows rely on the container
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY_LIMIT_BYTES, MEMORY_LIMIT_BYTES))
        resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    except (ImportError, ValueError, OSError):
        pass


def snapshot_locals(frame_locals):
    snap = {}
    for k, v in frame_locals.items():
        if k.startswith("__"):
            continue
        if isinstance(v, (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)):
            continue
        snap[k] = safe_repr(v)
        if len(snap) >= 20:
            break
    return snap


def main():
    raw = sys.stdin.read()
    payload = json.loads(raw)
    code = payload.get("code", "")
    entry_call = (payload.get("entryCall") or "").strip()
    max_steps = int(payload.get("maxSteps", 500))
    max_stdout = int(payload.get("maxStdout", 16000))
    limit_resources()

    steps = []
    hit_counts = {}
    stdout_buf = io.StringIO()
    last_stdout_len = 0
    truncated = False
    error_msg = None
    return_value = None

    def safe_print(*args, sep=None, end=None, **kwargs):
        sep = " " if sep is None else sep
        end = "\n" if end is None else end
        cur = stdout_buf.tell()
        if cur >= max_stdout:
            return
        text = sep.join(str(a) for a in args) + end
        remaining = max_stdout - cur
        stdout_buf.write(text[:remaining])

    safe_builtins = dict(SAFE_BUILTINS)
    safe_builtins["__import__"] = safe_import
    safe_builtins["print"] = safe_print

    env = {"__builtins__": safe_builtins, "__name__": "__main__"}

    def flush_delta():
        nonlocal last_stdout_len
        cur = stdout_buf.getvalue()
        if len(cur) > last_stdout_len:
            delta = cur[last_stdout_len:]
            last_stdout_len = len(cur)
            return delta
        return None

    def emit():
        sys.stdout.write(json.dumps({
            "steps": steps,
            "hitCounts": hit_counts,
            "stdout": stdout_buf.getvalue(),
            "returnValue": return_value,
            "error": error_msg,
            "truncated": truncated,
        }))
        sys.stdout.flush()

    def tracer(frame, event, arg):
        nonlocal truncated, error_msg
        filename = frame.f_code.co_filename
        if filename not in ("<user_code>", "<entry_call>"):
            return None
        if event not in ("line", "call", "return"):
            return tracer

        # Skip the synthetic module-level call event for cleaner playback
        if event == "call" and frame.f_code.co_name == "<module>":
            return tracer
        if event == "return" and frame.f_code.co_name == "<module>":
            delta = flush_delta()
            if delta and steps:
                steps[-1]["stdoutDelta"] = (steps[-1].get("stdoutDelta") or "") + delta
            return tracer

        if len(steps) >= max_steps:
            # Exit the process: an exception here could be swallowed by `except:`
            truncated = True
            error_msg = f"Maximum trace limit of {max_steps} steps reached."
            emit()
            os._exit(0)

        line_no = int(frame.f_lineno)
        if filename == "<user_code>":
            if event == "line":
                hit_counts[str(line_no)] = hit_counts.get(str(line_no), 0) + 1
            snap = snapshot_locals(frame.f_locals)
            if event == "return":
                snap["__return__"] = safe_repr(arg)
            delta = flush_delta()
            step = {
                "stepIndex": len(steps),
                "line": line_no,
                "event": event,
                "locals": snap,
            }
            if delta:
                step["stdoutDelta"] = delta
            steps.append(step)
        elif filename == "<entry_call>" and event == "return":
            # Keep user_code focused; flush stdout if any
            delta = flush_delta()
            if delta and steps:
                steps[-1]["stdoutDelta"] = (steps[-1].get("stdoutDelta") or "") + delta

        return tracer

    try:
        user_ast = ast.parse(code, filename="<user_code>", mode="exec")
        validate_ast(user_ast, "code")
        compiled = compile(user_ast, "<user_code>", "exec")

        entry_compiled = None
        if entry_call:
            entry_ast = ast.parse(entry_call, filename="<entry_call>", mode="eval")
            validate_ast(entry_ast, "entryCall")
            entry_compiled = compile(entry_ast, "<entry_call>", "eval")

        sys.settrace(tracer)
        try:
            exec(compiled, env, env)
            if entry_compiled is not None:
                res = eval(entry_compiled, env, env)
                return_value = safe_repr(res)
        finally:
            sys.settrace(None)

        # Attach any trailing print output to the last recorded step
        tail_delta = flush_delta()
        if tail_delta and steps:
            steps[-1]["stdoutDelta"] = (steps[-1].get("stdoutDelta") or "") + tail_delta

    except SecurityViolation as exc:
        error_msg = str(exc)
    except SyntaxError as exc:
        error_msg = f"Syntax error on line {exc.lineno}: {exc.msg}"
    except Exception as exc:
        error_msg = f"{type(exc).__name__}: {exc}"

    emit()


if __name__ == "__main__":
    main()
"""


def trace_python_code(
    code: str,
    entry_call: Optional[str] = None,
    timeout_s: float = MAX_EXECUTION_TIMEOUT_S,
    max_steps: int = MAX_TRACE_STEPS,
) -> TraceResponse:
    """Trace Python code in a restricted subprocess with sys.settrace.

    NOTE: The AST filter is defense in depth, not a hardened security boundary.
    Do not expose this endpoint to untrusted public traffic without OS-level isolation.
    """
    started = time.perf_counter()

    if not code.strip():
        return TraceResponse(
            steps=[],
            hitCounts={},
            stdout="",
            error="No code provided to execute.",
            executionTimeMs=0.0,
        )

    payload = json.dumps(
        {
            "code": code,
            "entryCall": entry_call or "",
            "maxSteps": max_steps,
            "maxStdout": MAX_STDOUT_CHARS,
        }
    )

    try:
        proc = subprocess.run(
            [sys.executable, "-I", "-S", "-c", _SANDBOX_RUNNER],
            # Do not hand server secrets to the child (Windows needs SYSTEMROOT)
            env={k: os.environ[k] for k in ("SYSTEMROOT",) if k in os.environ},
            cwd=tempfile.gettempdir(),
            input=payload,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        return TraceResponse(
            steps=[],
            hitCounts={},
            stdout="",
            error=f"Execution timed out after {timeout_s:.1f}s (possible infinite loop).",
            executionTimeMs=round(elapsed_ms, 2),
            truncated=True,
        )
    except Exception as exc:
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        return TraceResponse(
            steps=[],
            hitCounts={},
            stdout="",
            error=f"Failed to run tracer subprocess: {exc}",
            executionTimeMs=round(elapsed_ms, 2),
        )

    elapsed_ms = (time.perf_counter() - started) * 1000.0

    if not proc.stdout.strip():
        stderr_hint = (proc.stderr or "").strip()[:300]
        return TraceResponse(
            steps=[],
            hitCounts={},
            stdout="",
            error=stderr_hint or "Tracer subprocess returned no output.",
            executionTimeMs=round(elapsed_ms, 2),
        )

    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError:
        return TraceResponse(
            steps=[],
            hitCounts={},
            stdout="",
            error="Failed to decode tracer output.",
            executionTimeMs=round(elapsed_ms, 2),
        )

    raw_hits = data.get("hitCounts", {})
    hit_counts = {int(k): int(v) for k, v in raw_hits.items()}
    steps = [TraceStep(**s) for s in data.get("steps", [])]

    return TraceResponse(
        steps=steps,
        hitCounts=hit_counts,
        stdout=data.get("stdout", ""),
        returnValue=data.get("returnValue"),
        error=data.get("error"),
        executionTimeMs=round(elapsed_ms, 2),
        truncated=bool(data.get("truncated", False)),
    )
