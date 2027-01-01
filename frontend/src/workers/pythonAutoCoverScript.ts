/**
 * Client-side coverage-guided input generator executed inside Pyodide.
 *
 * Uses AST constant extraction, mutations of existing test-call arguments,
 * strict ast.parse + ast.literal_eval validation on every candidate, and a
 * hard cap of 40 candidate runs. Keeps only candidates that run without
 * uncaught errors and cover at least one previously uncovered branch.
 */
export const PYTHON_AUTOCOVER_SCRIPT = String.raw`
import ast
import json


def validate_literal_call(candidate, expected_fn_name):
    """Accept only a single call to expected_fn_name with literal arguments."""
    if not isinstance(candidate, str) or not candidate.strip():
        return False, None
    try:
        expr = ast.parse(candidate.strip(), mode="eval")
    except SyntaxError:
        return False, None

    if not isinstance(expr.body, ast.Call):
        return False, None
    call = expr.body
    if not isinstance(call.func, ast.Name) or call.func.id != expected_fn_name:
        return False, None

    parsed_args = []
    for arg in call.args:
        if isinstance(arg, ast.Starred):
            return False, None
        try:
            parsed_args.append(ast.literal_eval(arg))
        except Exception:
            return False, None

    parsed_kwargs = {}
    for kw in call.keywords:
        if kw.arg is None:
            return False, None
        try:
            parsed_kwargs[kw.arg] = ast.literal_eval(kw.value)
        except Exception:
            return False, None

    return True, (parsed_args, parsed_kwargs)


def _format_call(fn_name, args, kwargs=None):
    parts = [repr(a) for a in args]
    if kwargs:
        for k, v in kwargs.items():
            parts.append(f"{k}={repr(v)}")
    return f"{fn_name}({', '.join(parts)})"


def _find_function_node(code, fn_name):
    try:
        tree = ast.parse(code, mode="exec")
    except SyntaxError:
        return None
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == fn_name:
            return node
    return None


def _extract_constants(fn_node):
    nums = set()
    strings = set()
    bools = [True, False]
    lists = [[], [0], [1], [1, 3, 5, 7, 9], [9, 7, 5, 3, 1]]

    if fn_node is None:
        return nums, strings, bools, lists

    for node in ast.walk(fn_node):
        if isinstance(node, ast.Constant):
            val = node.value
            if isinstance(val, bool):
                continue
            elif isinstance(val, int) and abs(val) <= 1000:
                nums.update([val - 1, val, val + 1])
            elif isinstance(val, float) and abs(val) <= 1000:
                nums.update([val - 1.0, val, val + 1.0])
            elif isinstance(val, str) and len(val) <= 32:
                strings.update(["", "a", val])
        elif isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            if isinstance(node.operand, ast.Constant) and isinstance(node.operand.value, (int, float)):
                v = -node.operand.value
                if abs(v) <= 1000:
                    nums.update([v - 1, v, v + 1])

    return nums, strings, bools, lists


def generate_candidate_calls(code, fn_name, existing_calls, max_candidates=40):
    fn_node = _find_function_node(code, fn_name)
    if fn_node is None:
        return []

    arity = len(fn_node.args.args)
    if arity == 0:
        cand = f"{fn_name}()"
        ok, _ = validate_literal_call(cand, fn_name)
        return [cand] if ok and cand not in existing_calls else []

    nums, strings, bools, lists = _extract_constants(fn_node)
    seen = set(c.strip() for c in existing_calls if isinstance(c, str))
    candidates = []

    def add_candidate(args, kwargs=None):
        if len(candidates) >= max_candidates * 2:
            return
        expr = _format_call(fn_name, args, kwargs)
        if expr in seen:
            return
        ok, _ = validate_literal_call(expr, fn_name)
        if not ok:
            return
        seen.add(expr)
        candidates.append(expr)

    # 1. High-value mutations of existing test call arguments
    parsed_existing = []
    for raw in existing_calls:
        ok, data = validate_literal_call(raw, fn_name)
        if ok:
            parsed_existing.append(data)

    for args, kwargs in parsed_existing:
        # Cross-argument list + target mutations (great for binary_search, linear_search, etc.)
        list_indices = [i for i, a in enumerate(args) if isinstance(a, list) and len(a) > 0]
        num_indices = [i for i, a in enumerate(args) if isinstance(a, (int, float)) and not isinstance(a, bool)]

        for li in list_indices:
            arr = args[li]
            # Empty and single-element list mutations
            m = list(args)
            m[li] = []
            add_candidate(m, kwargs)
            m = list(args)
            m[li] = [arr[0]]
            add_candidate(m, kwargs)

            numeric_elems = [x for x in arr if isinstance(x, (int, float)) and not isinstance(x, bool)]
            for ni in num_indices:
                if numeric_elems:
                    # Target first, last, missing low, missing high, near-middle
                    targets = [
                        numeric_elems[0],
                        numeric_elems[-1],
                        numeric_elems[0] - 1,
                        numeric_elems[-1] + 1,
                    ]
                    if len(numeric_elems) >= 3:
                        targets.append(numeric_elems[len(numeric_elems) // 2])
                    for t in targets:
                        m = list(args)
                        m[ni] = t
                        add_candidate(m, kwargs)

        # Single-argument mutations
        for i, a in enumerate(args):
            if isinstance(a, bool):
                m = list(args)
                m[i] = not a
                add_candidate(m, kwargs)
            elif isinstance(a, int):
                mutated_vals = [-1, 0, 1, -a, a - 1, a + 1]
                # Include AST-extracted boundary values (e.g. 15 for FizzBuzz, 0/1 for factorial)
                for c in sorted(nums):
                    if isinstance(c, int) and abs(c) <= 100:
                        mutated_vals.append(c)
                if 0 < a < 15:
                    mutated_vals.append(15)
                for v in mutated_vals:
                    m = list(args)
                    m[i] = v
                    add_candidate(m, kwargs)
            elif isinstance(a, float):
                for v in [-1.0, 0.0, 1.0, -a, a - 1.0, a + 1.0]:
                    m = list(args)
                    m[i] = v
                    add_candidate(m, kwargs)
            elif isinstance(a, str):
                for v in ["", "a", a.lower(), a.upper()] + sorted(strings):
                    m = list(args)
                    m[i] = v
                    add_candidate(m, kwargs)
            elif isinstance(a, list):
                m = list(args)
                m[i] = list(reversed(a))
                add_candidate(m, kwargs)

    # 2. Fresh boundary calls generated from AST constants when few/no existing calls exist
    num_pool = sorted([n for n in nums if isinstance(n, int) and abs(n) <= 50])
    for default_n in (-1, 0, 1, 2, 3, 5, 15):
        if default_n not in num_pool:
            num_pool.append(default_n)
    str_pool = sorted(strings) if strings else ["", "a"]

    if arity == 1:
        for v in num_pool:
            add_candidate([v])
        for v in lists:
            add_candidate([v])
        for v in str_pool:
            add_candidate([v])
        for v in bools:
            add_candidate([v])
    elif arity == 2:
        for arr in ([], [1], [1, 3, 5, 7, 9], [9, 7, 5, 3, 1]):
            for t in (0, 1, 5, 9, 10):
                add_candidate([arr, t])
        for v1 in (-1, 0, 1, 5):
            for v2 in (-1, 0, 1, 5):
                add_candidate([v1, v2])

    return candidates[:max_candidates]


def _extract_transitions(steps):
    """Extract ordered line-to-line transition pairs plus return flags from trace steps."""
    transitions = set()
    returns = set()
    n = len(steps)
    for i in range(n):
        cur = steps[i]
        if cur["event"] == "return":
            returns.add(cur["line"])
            continue
        if cur["event"] != "line":
            continue
        for j in range(i + 1, n):
            nxt = steps[j]
            if nxt["event"] == "call":
                continue
            if nxt["event"] == "return":
                transitions.add((cur["line"], "RET", nxt["line"]))
                break
            if nxt["event"] == "line" and nxt["line"] != cur["line"]:
                transitions.add((cur["line"], "LINE", nxt["line"]))
                break
        else:
            transitions.add((cur["line"], "END", -1))
    return transitions, returns


def _branch_hits_for_steps(steps, branch_specs):
    """Match a trace's step list against serialized CFG branch specs."""
    hit_ids = set()
    if not steps or not branch_specs:
        return hit_ids

    n = len(steps)
    for spec in branch_specs:
        eid = spec["id"]
        s_start = spec["srcStart"]
        s_end = spec["srcEnd"]
        t_start = spec["tgtStart"]
        t_end = spec["tgtEnd"]
        t_type = spec["tgtType"]
        s_type = spec.get("srcType") or ""
        label = spec.get("label") or ""
        sib_ret_ranges = spec.get("sibRetRanges") or []

        target_is_end = t_type == "end"
        found = False

        for i in range(n):
            cur = steps[i]
            cur_line = cur["line"]
            if not (s_start <= cur_line <= s_end):
                continue

            # One-line conditional (if x > 0: return 1)
            if (
                not target_is_end
                and s_start == t_start
                and s_end == t_end
                and label == "True"
                and t_type == "return"
            ):
                for j in range(i, n):
                    nxt = steps[j]
                    if nxt["event"] == "return" and nxt["line"] == s_start:
                        found = True
                        break
                    if nxt["line"] != s_start and nxt["event"] == "line":
                        break
                if found:
                    break
                continue

            if cur["event"] != "line":
                continue

            next_step = None
            for j in range(i + 1, n):
                cand = steps[j]
                if cand["event"] == "call":
                    continue
                if cand["event"] == "return" and target_is_end:
                    next_step = cand
                    break
                if cand["event"] == "line" and cand["line"] != cur_line:
                    next_step = cand
                    break
                if cand["event"] == "return" and t_type == "return" and t_start <= cand["line"] <= t_end:
                    found = True
                    break

            if found:
                break

            if next_step is None:
                if target_is_end and label in ("False", "default"):
                    found = True
                    break
                continue

            if target_is_end:
                if next_step["event"] == "return":
                    nl = next_step["line"]
                    if s_type != "loop" and nl == cur_line and label == "False":
                        continue
                    matches_sib_ret = any(rs <= nl <= re for rs, re in sib_ret_ranges)
                    if not matches_sib_ret and label in ("False", "default"):
                        found = True
                        break
                continue

            if t_start <= next_step["line"] <= t_end:
                found = True
                break

        if found:
            hit_ids.add(eid)

    return hit_ids


def run_chartcode_autocover(
    code,
    fn_name,
    existing_calls,
    branch_specs,
    max_candidates=40,
    max_steps=500,
):
    """Run up to max_candidates validated literal calls and keep only coverage-improving ones."""
    covered_ids = set()

    # Baseline coverage from existing calls
    for call_expr in existing_calls:
        ok, _ = validate_literal_call(call_expr, fn_name)
        if not ok:
            continue
        raw = run_chartcode_trace(code, call_expr, max_steps)
        res = json.loads(raw)
        if res.get("error") is not None:
            continue
        covered_ids |= _branch_hits_for_steps(res.get("steps", []), branch_specs)

    total_branches = len(branch_specs)
    if total_branches == 0 or len(covered_ids) >= total_branches:
        return json.dumps({
            "keptCalls": [],
            "candidatesTested": 0,
            "beforeCovered": len(covered_ids),
            "afterCovered": len(covered_ids),
            "totalBranches": total_branches,
            "error": None,
        })

    before_covered = len(covered_ids)
    candidates = generate_candidate_calls(code, fn_name, existing_calls, max_candidates=max_candidates)
    kept_calls = []
    tested = 0

    for cand in candidates:
        if len(covered_ids) >= total_branches:
            break
        ok, _ = validate_literal_call(cand, fn_name)
        if not ok:
            continue
        tested += 1
        raw = run_chartcode_trace(code, cand, max_steps)
        res = json.loads(raw)
        # Keep only candidates that run without uncaught errors and cover at least one new branch
        if res.get("error") is not None:
            continue
        hit = _branch_hits_for_steps(res.get("steps", []), branch_specs)
        new_hits = hit - covered_ids
        if new_hits:
            covered_ids |= new_hits
            kept_calls.append(cand)

    return json.dumps({
        "keptCalls": kept_calls,
        "candidatesTested": tested,
        "beforeCovered": before_covered,
        "afterCovered": len(covered_ids),
        "totalBranches": total_branches,
        "error": None,
    })
`;
