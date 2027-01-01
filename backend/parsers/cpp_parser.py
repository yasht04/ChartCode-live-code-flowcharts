from __future__ import annotations

from tree_sitter import Language, Node, Parser
import tree_sitter_cpp as tscpp

from parsers.callgraph import FunctionInfo
from parsers.cfg_builder import CFGBuilder, EdgeRef

_LANGUAGE = Language(tscpp.language())
_PARSER = Parser(_LANGUAGE)

_IGNORED_TYPES = {
    "comment",
    "preproc_include",
    "using_declaration",
    "empty_statement",
}


def _is_always_true(cond_text: str) -> bool:
    return cond_text.strip() in {"true", "1"}


def _unwrap_block(node: Node | None) -> list[Node]:
    if node is None:
        return []
    if node.type == "compound_statement":
        return [c for c in node.named_children if c.type not in _IGNORED_TYPES]
    return [node]


def _parse_block(cfg: CFGBuilder, stmts: list[Node], entries: list[EdgeRef]) -> list[EdgeRef]:
    current = entries
    for stmt in stmts:
        if stmt.type in _IGNORED_TYPES or stmt.type == "ERROR":
            continue
        current = _parse_stmt(cfg, stmt, current)
    return current


def _is_pure_call(node: Node) -> bool:
    if node.type == "expression_statement" and node.named_child_count > 0:
        return node.named_children[0].type == "call_expression"
    return False


def _clean_cond(text: str) -> str:
    t = text.strip()
    if t.startswith("(") and t.endswith(")"):
        return t[1:-1].strip()
    return t


def _parse_if(cfg: CFGBuilder, node: Node, entries: list[EdgeRef], is_elif: bool = False) -> list[EdgeRef]:
    cond = node.child_by_field_name("condition")
    consequence = node.child_by_field_name("consequence")
    alternative = node.child_by_field_name("alternative")

    keyword = "else if" if is_elif else "if"
    cond_text = _clean_cond(cfg.text(cond)) if cond else "condition"
    start_line = node.start_point[0] + 1
    end_line = (cond.end_point[0] + 1) if cond else start_line

    cfg.record_decision(is_elif=is_elif)
    cond_id = cfg.add_node("decision", f"{keyword} ({cond_text})", start_line, end_line)
    cfg.connect(entries, cond_id)

    cfg.enter_nesting()
    true_exits = _parse_block(cfg, _unwrap_block(consequence), [(cond_id, "True")] if entries else [])
    cfg.exit_nesting()

    if alternative is None:
        false_exits: list[EdgeRef] = [(cond_id, "False")] if entries else []
    else:
        alt_body = next((c for c in alternative.named_children if c.type != "comment"), None)
        if alt_body and alt_body.type == "if_statement":
            false_exits = _parse_if(cfg, alt_body, [(cond_id, "False")] if entries else [], is_elif=True)
        elif alt_body:
            cfg.enter_nesting()
            false_exits = _parse_block(cfg, _unwrap_block(alt_body), [(cond_id, "False")] if entries else [])
            cfg.exit_nesting()
        else:
            false_exits = [(cond_id, "False")] if entries else []

    return true_exits + false_exits


def _parse_while(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    cond = node.child_by_field_name("condition")
    body = node.child_by_field_name("body")
    cond_text = _clean_cond(cfg.text(cond)) if cond else "condition"
    start_line = node.start_point[0] + 1
    end_line = (cond.end_point[0] + 1) if cond else start_line

    cfg.record_decision()
    loop_id = cfg.add_node("loop", f"while ({cond_text})", start_line, end_line)
    cfg.connect(entries, loop_id)

    ctx = cfg.push_loop(loop_id)
    cfg.enter_nesting()
    body_exits = _parse_block(cfg, _unwrap_block(body), [(loop_id, "True")] if entries else [])
    cfg.exit_nesting()
    cfg.pop_loop()

    for src, lbl in body_exits + ctx.continue_targets:
        cfg.add_edge(src, loop_id, lbl or "loop")

    out_exits: list[EdgeRef] = []
    if entries and not _is_always_true(cond_text):
        out_exits.append((loop_id, "False"))
    return out_exits + ctx.break_exits


def _parse_do_while(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    cond = node.child_by_field_name("condition")
    body = node.child_by_field_name("body")
    cond_text = _clean_cond(cfg.text(cond)) if cond else "condition"
    start_line = node.start_point[0] + 1

    cfg.record_decision()
    loop_id = cfg.add_node(
        "loop",
        f"do / while ({cond_text})",
        start_line,
        (cond.end_point[0] + 1) if cond else start_line,
    )
    cfg.connect(entries, loop_id)

    ctx = cfg.push_loop(loop_id, is_do_while=True)
    cfg.enter_nesting()
    body_exits = _parse_block(cfg, _unwrap_block(body), [(loop_id, "do")] if entries else [])
    cfg.exit_nesting()
    cfg.pop_loop()

    for src, lbl in body_exits + ctx.continue_targets:
        cfg.add_edge(src, loop_id, lbl or "while")

    out_exits: list[EdgeRef] = []
    if entries and not _is_always_true(cond_text):
        out_exits.append((loop_id, "False"))
    return out_exits + ctx.break_exits


def _parse_for(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    body = node.child_by_field_name("body")
    start_line = node.start_point[0] + 1
    always_true = False

    if node.type == "for_range_loop":
        typ = cfg.text(node.child_by_field_name("type")).strip()
        decl = cfg.text(node.child_by_field_name("declarator")).strip()
        right = cfg.text(node.child_by_field_name("right")).strip()
        header = f"for ({typ} {decl} : {right})"
    else:
        init = cfg.text(node.child_by_field_name("initializer")).strip().rstrip(";")
        cond = cfg.text(node.child_by_field_name("condition")).strip().rstrip(";")
        update = cfg.text(node.child_by_field_name("update")).strip()
        header = f"for ({init}; {cond}; {update})"
        always_true = cond == "" or _is_always_true(cond)

    cfg.record_decision()
    loop_id = cfg.add_node("loop", header, start_line, start_line)
    cfg.connect(entries, loop_id)

    ctx = cfg.push_loop(loop_id)
    cfg.enter_nesting()
    body_exits = _parse_block(cfg, _unwrap_block(body), [(loop_id, "True")] if entries else [])
    cfg.exit_nesting()
    cfg.pop_loop()

    for src, lbl in body_exits + ctx.continue_targets:
        cfg.add_edge(src, loop_id, lbl or "loop")

    out_exits: list[EdgeRef] = []
    if entries and not always_true:
        out_exits.append((loop_id, "False"))
    return out_exits + ctx.break_exits


def _parse_switch(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    cond = node.child_by_field_name("condition")
    body = node.child_by_field_name("body")
    start_line = node.start_point[0] + 1

    switch_id = cfg.add_node(
        "decision", f"switch ({_clean_cond(cfg.text(cond))})", start_line, start_line
    )
    cfg.connect(entries, switch_id)

    ctx = cfg.push_switch()
    cfg.enter_nesting()
    fallthrough: list[EdgeRef] = []
    has_default = False

    if body:
        for child in body.named_children:
            if child.type != "case_statement":
                continue
            val = child.child_by_field_name("value")
            if val is not None:
                cfg.record_decision()
                edge_label = f"case {cfg.text(val)}"
                stmts = [c for c in child.named_children if c != val and c.type not in _IGNORED_TYPES]
            else:
                has_default = True
                edge_label = "default"
                stmts = [c for c in child.named_children if c.type not in _IGNORED_TYPES]
            fallthrough = _parse_block(cfg, stmts, fallthrough + ([(switch_id, edge_label)] if entries else []))

    cfg.exit_nesting()
    cfg.pop_switch()
    exits = fallthrough + ctx.break_exits
    if entries and not has_default:
        exits.append((switch_id, "default"))
    return exits


def _parse_try(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    body = node.child_by_field_name("body")
    exits = _parse_block(cfg, _unwrap_block(body), entries)

    for child in node.named_children:
        if child.type == "catch_clause":
            cfg.record_decision()
            params = cfg.text(child.child_by_field_name("parameters"))
            lbl = f"catch {params}" if params else "catch"
            cid = cfg.add_node("decision", lbl, child.start_point[0] + 1, child.start_point[0] + 1)
            cfg.connect(entries, cid)
            cfg.enter_nesting()
            exits.extend(
                _parse_block(
                    cfg,
                    _unwrap_block(child.child_by_field_name("body")),
                    [(cid, "True")] if entries else [],
                )
            )
            cfg.exit_nesting()
    return exits


def _parse_stmt(cfg: CFGBuilder, stmt: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    stype = stmt.type

    if stype == "if_statement":
        return _parse_if(cfg, stmt, entries)
    if stype == "while_statement":
        return _parse_while(cfg, stmt, entries)
    if stype == "do_statement":
        return _parse_do_while(cfg, stmt, entries)
    if stype in ("for_statement", "for_range_loop"):
        return _parse_for(cfg, stmt, entries)
    if stype == "switch_statement":
        return _parse_switch(cfg, stmt, entries)
    if stype == "try_statement":
        return _parse_try(cfg, stmt, entries)
    if stype == "return_statement":
        return cfg.add_return(entries, cfg.text(stmt).rstrip(";"), stmt)
    if stype == "break_statement":
        return cfg.add_break(entries, stmt)
    if stype == "continue_statement":
        return cfg.add_continue(entries, stmt)
    if stype == "compound_statement":
        return _parse_block(cfg, _unwrap_block(stmt), entries)
    if stype == "function_definition":
        return _parse_block(cfg, _unwrap_block(stmt.child_by_field_name("body")), entries)
    if _is_pure_call(stmt):
        return cfg.add_simple(entries, "call", cfg.text(stmt).rstrip(";"), stmt)

    return cfg.add_simple(entries, "process", cfg.text(stmt).rstrip(";"), stmt)


def _extract_calls(node: Node | None) -> list[str]:
    if node is None:
        return []
    calls: list[str] = []
    stack = [node]
    while stack:
        cur = stack.pop()
        if cur.type == "call_expression":
            fn = cur.child_by_field_name("function")
            if fn is not None:
                if fn.type == "identifier":
                    calls.append(fn.text.decode("utf-8", errors="replace"))
                elif fn.type == "field_expression":
                    field = fn.child_by_field_name("field")
                    if field is not None:
                        calls.append(field.text.decode("utf-8", errors="replace"))
                elif fn.type == "qualified_identifier":
                    name_n = fn.child_by_field_name("name")
                    if name_n is not None:
                        calls.append(name_n.text.decode("utf-8", errors="replace"))
        for child in reversed(cur.named_children):
            stack.append(child)
    return calls


def _extract_cpp_name_and_params(decl: Node | None) -> tuple[str, str]:
    if decl is None:
        return "fn", "()"
    cur = decl
    while cur.type in ("pointer_declarator", "reference_declarator"):
        inner = cur.child_by_field_name("declarator")
        if inner is None:
            break
        cur = inner
    if cur.type == "function_declarator":
        name_n = cur.child_by_field_name("declarator")
        params_n = cur.child_by_field_name("parameters")
        name = name_n.text.decode("utf-8", errors="replace").strip() if name_n else "fn"
        params = params_n.text.decode("utf-8", errors="replace").strip() if params_n else "()"
        return name, params
    return decl.text.decode("utf-8", errors="replace").strip(), "()"


def extract_cpp_functions(root: Node) -> list[FunctionInfo]:
    fns: list[FunctionInfo] = []
    for child in root.named_children:
        if child.type == "function_definition":
            decl = child.child_by_field_name("declarator")
            body_n = child.child_by_field_name("body")
            name, params = _extract_cpp_name_and_params(decl)
            fns.append(
                FunctionInfo(
                    name=name,
                    params=params,
                    node=child,
                    body=body_n,
                    start_line=child.start_point[0] + 1,
                    end_line=max(child.start_point[0] + 1, child.end_point[0] + 1),
                    calls=_extract_calls(body_n),
                )
            )
    return fns


def parse_cpp(
    code: str,
    function_name: str | None = None,
) -> tuple[Node, CFGBuilder, list[FunctionInfo], str | None]:
    source_bytes = code.encode("utf-8")
    tree = _PARSER.parse(source_bytes)
    root = tree.root_node
    cfg = CFGBuilder(source_bytes)

    total_lines = max(1, len(code.splitlines()))
    functions = extract_cpp_functions(root)
    selected: FunctionInfo | None = None

    if function_name:
        selected = next((f for f in functions if f.name == function_name), None)
    if selected is None and functions:
        selected = functions[0]

    if selected is not None:
        stmts = _unwrap_block(selected.body)
        cfg.build_start_end(
            f"Start: {selected.name}{selected.params}",
            selected.start_line,
            selected.end_line,
            lambda entries: _parse_block(cfg, stmts, entries),
        )
        return root, cfg, functions, selected.name

    stmts = [c for c in root.named_children if c.type not in _IGNORED_TYPES]
    cfg.build_start_end(
        "Start",
        1,
        total_lines,
        lambda entries: _parse_block(cfg, stmts, entries),
    )
    return root, cfg, functions, None
