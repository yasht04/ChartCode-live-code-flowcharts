from __future__ import annotations

from tree_sitter import Language, Node, Parser
import tree_sitter_java as tsjava

from parsers.callgraph import FunctionInfo
from parsers.cfg_builder import CFGBuilder, EdgeRef

_LANGUAGE = Language(tsjava.language())
_PARSER = Parser(_LANGUAGE)

_IGNORED_TYPES = {"line_comment", "block_comment", "comment", "empty_statement"}


def _is_always_true(cond_text: str) -> bool:
    return cond_text.strip() in {"true", "1"}


def _unwrap_block(node: Node | None) -> list[Node]:
    if node is None:
        return []
    if node.type == "block":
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
        return node.named_children[0].type == "method_invocation"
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
    elif alternative.type == "if_statement":
        false_exits = _parse_if(cfg, alternative, [(cond_id, "False")] if entries else [], is_elif=True)
    else:
        cfg.enter_nesting()
        false_exits = _parse_block(cfg, _unwrap_block(alternative), [(cond_id, "False")] if entries else [])
        cfg.exit_nesting()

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

    if node.type == "enhanced_for_statement":
        typ = cfg.text(node.child_by_field_name("type")).strip()
        name = cfg.text(node.child_by_field_name("name")).strip()
        val = cfg.text(node.child_by_field_name("value")).strip()
        header = f"for ({typ} {name} : {val})"
    else:
        init = cfg.text(node.child_by_field_name("init")).strip().rstrip(";")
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
        for group in body.named_children:
            if group.type != "switch_block_statement_group":
                continue
            label_node = next((c for c in group.named_children if c.type == "switch_label"), None)
            label_text = cfg.text(label_node).strip().rstrip(":") if label_node else "case"
            is_default = label_text == "default"
            if is_default:
                has_default = True
            else:
                cfg.record_decision()
            stmts = [c for c in group.named_children if c.type != "switch_label" and c.type not in _IGNORED_TYPES]
            fallthrough = _parse_block(cfg, stmts, fallthrough + ([(switch_id, label_text)] if entries else []))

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
            param = cfg.text(child.child_by_field_name("parameter"))
            lbl = f"catch ({param})" if param else "catch"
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
        elif child.type == "finally_clause":
            fin_body = next((c for c in child.named_children if c.type == "block"), None)
            if fin_body and exits:
                exits = _parse_block(cfg, _unwrap_block(fin_body), exits)
    return exits


def _parse_stmt(cfg: CFGBuilder, stmt: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    stype = stmt.type

    if stype == "if_statement":
        return _parse_if(cfg, stmt, entries)
    if stype == "while_statement":
        return _parse_while(cfg, stmt, entries)
    if stype == "do_statement":
        return _parse_do_while(cfg, stmt, entries)
    if stype in ("for_statement", "enhanced_for_statement"):
        return _parse_for(cfg, stmt, entries)
    if stype == "switch_expression":
        return _parse_switch(cfg, stmt, entries)
    if stype == "try_statement":
        return _parse_try(cfg, stmt, entries)
    if stype == "return_statement":
        return cfg.add_return(entries, cfg.text(stmt).rstrip(";"), stmt)
    if stype == "break_statement":
        return cfg.add_break(entries, stmt)
    if stype == "continue_statement":
        return cfg.add_continue(entries, stmt)
    if stype == "block":
        return _parse_block(cfg, _unwrap_block(stmt), entries)
    if stype == "class_declaration":
        body = stmt.child_by_field_name("body")
        methods = [c for c in (body.named_children if body else []) if c.type == "method_declaration"]
        if len(methods) == 1:
            return _parse_block(cfg, _unwrap_block(methods[0].child_by_field_name("body")), entries)
        return _parse_block(cfg, body.named_children if body else [], entries)
    if stype == "method_declaration":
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
        if cur.type == "method_invocation":
            name_n = cur.child_by_field_name("name")
            if name_n is not None:
                calls.append(name_n.text.decode("utf-8", errors="replace"))
        for child in reversed(cur.named_children):
            stack.append(child)
    return calls


def extract_java_functions(root: Node) -> list[FunctionInfo]:
    fns: list[FunctionInfo] = []
    for child in root.named_children:
        candidates: list[Node] = []
        if child.type == "class_declaration":
            body = child.child_by_field_name("body")
            if body:
                candidates = [m for m in body.named_children if m.type == "method_declaration"]
        elif child.type == "method_declaration":
            candidates = [child]

        for m in candidates:
            name_n = m.child_by_field_name("name")
            params_n = m.child_by_field_name("parameters")
            body_n = m.child_by_field_name("body")
            fns.append(
                FunctionInfo(
                    name=name_n.text.decode("utf-8", errors="replace") if name_n else "method",
                    params=params_n.text.decode("utf-8", errors="replace") if params_n else "()",
                    node=m,
                    body=body_n,
                    start_line=m.start_point[0] + 1,
                    end_line=max(m.start_point[0] + 1, m.end_point[0] + 1),
                    calls=_extract_calls(body_n),
                )
            )
    return fns


def parse_java(
    code: str,
    function_name: str | None = None,
) -> tuple[Node, CFGBuilder, list[FunctionInfo], str | None]:
    source_bytes = code.encode("utf-8")
    tree = _PARSER.parse(source_bytes)
    root = tree.root_node
    cfg = CFGBuilder(source_bytes)

    total_lines = max(1, len(code.splitlines()))
    functions = extract_java_functions(root)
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
