from __future__ import annotations

from tree_sitter import Language, Node, Parser
import tree_sitter_python as tspython

from parsers.callgraph import FunctionInfo
from parsers.cfg_builder import CFGBuilder, EdgeRef

_LANGUAGE = Language(tspython.language())
_PARSER = Parser(_LANGUAGE)

_IGNORED_TYPES = {"comment", "pass_statement", "decorator"}


def _is_always_true(cond_text: str) -> bool:
    return cond_text.strip() in {"True", "1"}


def _parse_block(cfg: CFGBuilder, stmts: list[Node], entries: list[EdgeRef]) -> list[EdgeRef]:
    current = entries
    for stmt in stmts:
        if stmt.type in _IGNORED_TYPES or stmt.type == "ERROR":
            continue
        # Preserve dead code statements after return/break/continue as unreachable nodes
        current = _parse_stmt(cfg, stmt, current)
    return current


def _is_pure_call(node: Node) -> bool:
    if node.type == "expression_statement" and node.named_child_count > 0:
        inner = node.named_children[0]
        if inner.type == "call":
            return True
        if inner.type == "await" and inner.named_child_count > 0:
            return inner.named_children[0].type == "call"
    return False


def _parse_if(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    cond = node.child_by_field_name("condition")
    consequence = node.child_by_field_name("consequence")
    cond_label = cfg.text(cond) if cond else "condition"
    start_line = node.start_point[0] + 1
    end_line = (cond.end_point[0] + 1) if cond else start_line

    cfg.record_decision(is_elif=False)
    cond_id = cfg.add_node("decision", f"if {cond_label}", start_line, end_line)
    cfg.connect(entries, cond_id)

    cfg.enter_nesting()
    true_stmts = consequence.named_children if consequence else []
    true_exits = _parse_block(cfg, true_stmts, [(cond_id, "True")] if entries else [])
    cfg.exit_nesting()

    alternatives = node.children_by_field_name("alternative")
    false_exits = _parse_alternatives(cfg, alternatives, [(cond_id, "False")] if entries else [])
    return true_exits + false_exits


def _parse_alternatives(
    cfg: CFGBuilder, alternatives: list[Node], entries: list[EdgeRef]
) -> list[EdgeRef]:
    if not alternatives:
        return entries

    alt = alternatives[0]
    rest = alternatives[1:]

    if alt.type == "elif_clause":
        cond = alt.child_by_field_name("condition")
        consequence = alt.child_by_field_name("consequence")
        cond_label = cfg.text(cond) if cond else "condition"
        start_line = alt.start_point[0] + 1
        end_line = (cond.end_point[0] + 1) if cond else start_line

        cfg.record_decision(is_elif=True)
        cond_id = cfg.add_node("decision", f"elif {cond_label}", start_line, end_line)
        cfg.connect(entries, cond_id)

        cfg.enter_nesting()
        true_stmts = consequence.named_children if consequence else []
        true_exits = _parse_block(cfg, true_stmts, [(cond_id, "True")] if entries else [])
        cfg.exit_nesting()

        false_exits = _parse_alternatives(cfg, rest, [(cond_id, "False")] if entries else [])
        return true_exits + false_exits

    if alt.type == "else_clause":
        body = alt.child_by_field_name("body")
        body_stmts = body.named_children if body else []
        cfg.enter_nesting()
        exits = _parse_block(cfg, body_stmts, entries)
        cfg.exit_nesting()
        return exits

    return entries


def _parse_while(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    cond = node.child_by_field_name("condition")
    body = node.child_by_field_name("body")
    cond_label = cfg.text(cond) if cond else "condition"
    start_line = node.start_point[0] + 1
    end_line = (cond.end_point[0] + 1) if cond else start_line

    cfg.record_decision()
    loop_id = cfg.add_node("loop", f"while {cond_label}", start_line, end_line)
    cfg.connect(entries, loop_id)

    ctx = cfg.push_loop(loop_id)
    cfg.enter_nesting()
    body_stmts = body.named_children if body else []
    body_exits = _parse_block(cfg, body_stmts, [(loop_id, "True")] if entries else [])
    cfg.exit_nesting()
    cfg.pop_loop()

    for src, lbl in body_exits + ctx.continue_targets:
        cfg.add_edge(src, loop_id, lbl or "loop")

    out_exits: list[EdgeRef] = []
    if entries and not _is_always_true(cond_label):
        out_exits.append((loop_id, "False"))
    return out_exits + ctx.break_exits


def _parse_for(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    left = node.child_by_field_name("left")
    right = node.child_by_field_name("right")
    body = node.child_by_field_name("body")
    header_text = f"for {cfg.text(left)} in {cfg.text(right)}" if left and right else "for loop"
    start_line = node.start_point[0] + 1
    end_line = (right.end_point[0] + 1) if right else start_line

    cfg.record_decision()
    loop_id = cfg.add_node("loop", header_text, start_line, end_line)
    cfg.connect(entries, loop_id)

    ctx = cfg.push_loop(loop_id)
    cfg.enter_nesting()
    body_stmts = body.named_children if body else []
    body_exits = _parse_block(cfg, body_stmts, [(loop_id, "True")] if entries else [])
    cfg.exit_nesting()
    cfg.pop_loop()

    for src, lbl in body_exits + ctx.continue_targets:
        cfg.add_edge(src, loop_id, lbl or "loop")

    return ([(loop_id, "False")] if entries else []) + ctx.break_exits


def _parse_match(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    subject = node.child_by_field_name("subject")
    body = node.child_by_field_name("body")
    start_line = node.start_point[0] + 1
    end_line = (subject.end_point[0] + 1) if subject else start_line

    switch_id = cfg.add_node("decision", f"match {cfg.text(subject)}", start_line, end_line)
    cfg.connect(entries, switch_id)

    exits: list[EdgeRef] = []
    has_default = False

    cfg.enter_nesting()
    if body:
        for child in body.named_children:
            if child.type != "case_clause":
                continue
            pattern_nodes = [c for c in child.named_children if c.type not in ("block", "if_clause")]
            pattern_text = cfg.text(pattern_nodes[0]) if pattern_nodes else "_"
            is_default = pattern_text.strip() == "_"
            if is_default:
                has_default = True
                edge_label = "default"
            else:
                cfg.record_decision()
                edge_label = f"case {pattern_text}"

            consequence = child.child_by_field_name("consequence")
            case_stmts = consequence.named_children if consequence else []
            exits.extend(_parse_block(cfg, case_stmts, [(switch_id, edge_label)] if entries else []))
    cfg.exit_nesting()

    if entries and not has_default:
        exits.append((switch_id, "default"))
    return exits


def _parse_try(cfg: CFGBuilder, node: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    body = node.child_by_field_name("body")
    body_stmts = body.named_children if body else []
    exits = _parse_block(cfg, body_stmts, entries)

    for child in node.named_children:
        if child.type == "except_clause":
            cfg.record_decision()
            header = cfg.text(child).split(":")[0].strip()
            exc_id = cfg.add_node(
                "decision",
                header or "except",
                child.start_point[0] + 1,
                child.start_point[0] + 1,
            )
            cfg.connect(entries, exc_id)
            exc_body = next((c for c in child.named_children if c.type == "block"), None)
            exc_stmts = exc_body.named_children if exc_body else []
            cfg.enter_nesting()
            exits.extend(_parse_block(cfg, exc_stmts, [(exc_id, "True")] if entries else []))
            cfg.exit_nesting()
        elif child.type == "finally_clause":
            fin_body = child.child_by_field_name("body") or next(
                (c for c in child.named_children if c.type == "block"), None
            )
            if fin_body and exits:
                exits = _parse_block(cfg, fin_body.named_children, exits)
    return exits


def _parse_stmt(cfg: CFGBuilder, stmt: Node, entries: list[EdgeRef]) -> list[EdgeRef]:
    stype = stmt.type

    if stype == "if_statement":
        return _parse_if(cfg, stmt, entries)
    if stype == "while_statement":
        return _parse_while(cfg, stmt, entries)
    if stype == "for_statement":
        return _parse_for(cfg, stmt, entries)
    if stype == "match_statement":
        return _parse_match(cfg, stmt, entries)
    if stype == "try_statement":
        return _parse_try(cfg, stmt, entries)
    if stype == "return_statement":
        return cfg.add_return(entries, cfg.text(stmt), stmt)
    if stype == "break_statement":
        return cfg.add_break(entries, stmt)
    if stype == "continue_statement":
        return cfg.add_continue(entries, stmt)
    if stype == "decorated_definition":
        inner = stmt.child_by_field_name("definition")
        if inner:
            return _parse_stmt(cfg, inner, entries)
        return entries
    if stype == "function_definition":
        body = stmt.child_by_field_name("body")
        return _parse_block(cfg, body.named_children if body else [], entries)
    if stype == "class_definition":
        body = stmt.child_by_field_name("body")
        return _parse_block(cfg, body.named_children if body else [], entries)
    if stype == "with_statement":
        body = stmt.child_by_field_name("body")
        header = cfg.text(stmt).split(":")[0].strip()
        start, _ = cfg.line_span(stmt)
        nid = cfg.add_node("process", header, start, start)
        cfg.connect(entries, nid)
        return _parse_block(cfg, body.named_children if body else [], [(nid, None)] if entries else [])
    if _is_pure_call(stmt):
        return cfg.add_simple(entries, "call", cfg.text(stmt), stmt)
    if stype in ("import_statement", "import_from_statement"):
        return cfg.add_simple(entries, "process", cfg.text(stmt), stmt)
    if stype == "expression_statement":
        if stmt.named_child_count == 1 and stmt.named_children[0].type == "string":
            return entries
        return cfg.add_simple(entries, "process", cfg.text(stmt), stmt)

    return cfg.add_simple(entries, "process", cfg.text(stmt), stmt)


def _extract_calls(node: Node | None) -> list[str]:
    if node is None:
        return []
    calls: list[str] = []
    stack = [node]
    while stack:
        cur = stack.pop()
        if cur.type == "call":
            fn = cur.child_by_field_name("function")
            if fn is not None:
                if fn.type == "identifier":
                    calls.append(fn.text.decode("utf-8", errors="replace"))
                elif fn.type == "attribute":
                    attr = fn.child_by_field_name("attribute")
                    if attr is not None:
                        calls.append(attr.text.decode("utf-8", errors="replace"))
        for child in reversed(cur.named_children):
            stack.append(child)
    return calls


def extract_python_functions(root: Node) -> list[FunctionInfo]:
    fns: list[FunctionInfo] = []
    for child in root.named_children:
        target = child
        if child.type == "decorated_definition":
            defn = child.child_by_field_name("definition")
            if defn and defn.type == "function_definition":
                target = defn
            else:
                continue
        if target.type == "function_definition":
            name_node = target.child_by_field_name("name")
            params_node = target.child_by_field_name("parameters")
            body_node = target.child_by_field_name("body")
            name = name_node.text.decode("utf-8", errors="replace") if name_node else "fn"
            params = params_node.text.decode("utf-8", errors="replace") if params_node else "()"
            start_line = target.start_point[0] + 1
            end_line = max(start_line, target.end_point[0] + 1)
            fns.append(
                FunctionInfo(
                    name=name,
                    params=params,
                    node=target,
                    body=body_node,
                    start_line=start_line,
                    end_line=end_line,
                    calls=_extract_calls(body_node),
                )
            )
    return fns


def parse_python(
    code: str,
    function_name: str | None = None,
) -> tuple[Node, CFGBuilder, list[FunctionInfo], str | None]:
    source_bytes = code.encode("utf-8")
    tree = _PARSER.parse(source_bytes)
    root = tree.root_node
    cfg = CFGBuilder(source_bytes)

    total_lines = max(1, len(code.splitlines()))
    functions = extract_python_functions(root)
    selected: FunctionInfo | None = None

    if function_name:
        selected = next((f for f in functions if f.name == function_name), None)
    if selected is None and functions:
        selected = functions[0]

    if selected is not None:
        stmts = selected.body.named_children if selected.body else []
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
