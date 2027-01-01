/**
 * Client-side Python execution tracer script executed inside Pyodide (WebAssembly).
 *
 * Reuses the hardened AST checks, safe builtins, public module view, and class
 * support from the former backend executor.py, running purely in the browser.
 * Step limit enforcement uses a persistent flag (`limit_hit`) instead of
 * os._exit so bare `except:` blocks cannot hide truncation and the Pyodide
 * runtime stays healthy between runs.
 */
export const PYTHON_TRACER_SCRIPT = String.raw`
import ast
import io
import json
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
BLOCKED_ATTRS = {
    "gi_frame", "gi_code", "cr_frame", "cr_code", "ag_frame", "ag_code",
    "f_back", "f_globals", "f_locals", "f_builtins", "f_code", "tb_frame", "tb_next",
}
BLOCKED_MEMBERS = {
    "Formatter", "get_type_hints", "update_wrapper", "wraps",
    "singledispatch", "singledispatchmethod",
}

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
    "__build_class__": __build_class__,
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


class _StepLimitReached(BaseException):
    pass


class _SecurityViolation(Exception):
    pass


def _safe_repr(value, max_len=120):
    try:
        r = repr(value)
    except Exception:
        r = f"<{type(value).__name__}>"
    if len(r) > max_len:
        return r[: max_len - 1] + "..."
    return r


def _check_attr(attr, base, label):
    if attr.startswith(BLOCKED_ATTR_PREFIX):
        blocked = attr not in ALLOWED_DUNDER_ATTRS
    elif attr.startswith("_"):
        blocked = not (isinstance(base, ast.Name) and base.id in ("self", "cls"))
    else:
        blocked = attr in BLOCKED_ATTRS or attr in BLOCKED_MEMBERS
    if blocked:
        raise _SecurityViolation(f"Blocked attribute access '{attr}' in {label}.")


def _validate_ast(tree, label="code"):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_MODULES:
                    raise _SecurityViolation(f"Blocked import '{alias.name}' in {label}.")
        elif isinstance(node, ast.ImportFrom):
            mod = (node.module or "").split(".")[0]
            if node.level > 0 or mod not in ALLOWED_MODULES:
                raise _SecurityViolation(f"Blocked import from '{node.module or '.'}' in {label}.")
            for alias in node.names:
                if alias.name.startswith("_") or alias.name in BLOCKED_MEMBERS:
                    raise _SecurityViolation(f"Blocked import of '{alias.name}' in {label}.")
        elif isinstance(node, ast.Attribute):
            _check_attr(node.attr, node.value, label)
        elif isinstance(node, ast.MatchClass):
            for attr in node.kwd_attrs:
                _check_attr(attr, None, label)
        elif isinstance(node, ast.Name):
            if node.id in BLOCKED_NAMES or node.id in ("__builtins__", "__build_class__"):
                raise _SecurityViolation(f"Blocked identifier '{node.id}' in {label}.")


def _public_view(module):
    return types.SimpleNamespace(**{
        k: v for k, v in vars(module).items()
        if not k.startswith("_")
        and k not in BLOCKED_MEMBERS
        and not isinstance(v, types.ModuleType)
    })


def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".")[0]
    if level != 0 or root not in ALLOWED_MODULES:
        raise _SecurityViolation(f"Import of '{name}' is blocked in the tracer.")
    return _public_view(__import__(name, globals, locals, fromlist, level))


def _snapshot_locals(frame_locals):
    snap = {}
    for k, v in frame_locals.items():
        if k.startswith("__"):
            continue
        if isinstance(v, (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)):
            continue
        snap[k] = _safe_repr(v)
        if len(snap) >= 20:
            break
    return snap


def run_chartcode_trace(code, entry_call="", max_steps=500, max_stdout=16000):
    if not code or not code.strip():
        return json.dumps({
            "steps": [],
            "hitCounts": {},
            "stdout": "",
            "returnValue": None,
            "error": "No code provided to execute.",
            "truncated": False,
        })

    steps = []
    hit_counts = {}
    stdout_buf = io.StringIO()
    last_stdout_len = 0
    limit_hit = False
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
    safe_builtins["__import__"] = _safe_import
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

    def tracer(frame, event, arg):
        nonlocal limit_hit
        filename = frame.f_code.co_filename
        if filename not in ("<user_code>", "<entry_call>"):
            return None
        if event not in ("line", "call", "return"):
            return tracer

        if event == "call" and frame.f_code.co_name == "<module>":
            return tracer
        if event == "return" and frame.f_code.co_name == "<module>":
            delta = flush_delta()
            if delta and steps:
                steps[-1]["stdoutDelta"] = (steps[-1].get("stdoutDelta") or "") + delta
            return tracer

        if limit_hit or len(steps) >= max_steps:
            # Record flag so a bare except: in user code cannot hide the step limit.
            limit_hit = True
            raise _StepLimitReached(f"Maximum trace limit of {max_steps} steps reached.")

        line_no = int(frame.f_lineno)
        if filename == "<user_code>":
            if event == "line":
                hit_counts[str(line_no)] = hit_counts.get(str(line_no), 0) + 1
            snap = _snapshot_locals(frame.f_locals)
            if event == "return":
                snap["__return__"] = _safe_repr(arg)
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
            delta = flush_delta()
            if delta and steps:
                steps[-1]["stdoutDelta"] = (steps[-1].get("stdoutDelta") or "") + delta

        return tracer

    entry_call = (entry_call or "").strip()

    try:
        user_ast = ast.parse(code, filename="<user_code>", mode="exec")
        _validate_ast(user_ast, "code")
        compiled = compile(user_ast, "<user_code>", "exec")

        entry_compiled = None
        if entry_call:
            entry_ast = ast.parse(entry_call, filename="<entry_call>", mode="eval")
            _validate_ast(entry_ast, "entryCall")
            entry_compiled = compile(entry_ast, "<entry_call>", "eval")

        sys.settrace(tracer)
        try:
            exec(compiled, env, env)
            if entry_compiled is not None and not limit_hit:
                res = eval(entry_compiled, env, env)
                if not limit_hit:
                    return_value = _safe_repr(res)
        finally:
            sys.settrace(None)

        tail_delta = flush_delta()
        if tail_delta and steps:
            steps[-1]["stdoutDelta"] = (steps[-1].get("stdoutDelta") or "") + tail_delta

    except _StepLimitReached as exc:
        limit_hit = True
        error_msg = str(exc)
    except _SecurityViolation as exc:
        error_msg = str(exc)
    except SyntaxError as exc:
        error_msg = f"Syntax error on line {exc.lineno}: {exc.msg}"
    except Exception as exc:
        error_msg = f"{type(exc).__name__}: {exc}"

    # Always report step limit if the flag tripped, even if user code caught it with except:.
    if limit_hit:
        error_msg = f"Maximum trace limit of {max_steps} steps reached."
        return_value = None

    return json.dumps({
        "steps": steps,
        "hitCounts": hit_counts,
        "stdout": stdout_buf.getvalue(),
        "returnValue": return_value,
        "error": error_msg,
        "truncated": limit_hit,
    })
`;
