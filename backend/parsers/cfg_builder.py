from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional
from tree_sitter import Node

from schemas import FlowEdge, FlowNode, FlowNodeType

EdgeRef = tuple[str, Optional[str]]


def clean_label(text: str, max_len: int = 64) -> str:
    """Collapse internal whitespace and truncate long labels for readable nodes."""
    collapsed = " ".join(text.strip().split())
    if not collapsed:
        return "..."
    if len(collapsed) > max_len:
        return collapsed[: max_len - 1].rstrip() + "…"
    return collapsed


def find_syntax_error(root: Node) -> Optional[str]:
    """Return a concise description of the first syntax error in a Tree-sitter tree."""
    if not root.has_error:
        return None

    stack: list[Node] = [root]
    while stack:
        current = stack.pop()
        if current.is_missing:
            line = current.start_point[0] + 1
            col = current.start_point[1] + 1
            return f"Missing '{current.type}' near line {line}, column {col}."
        if current.type == "ERROR":
            line = current.start_point[0] + 1
            col = current.start_point[1] + 1
            snippet = clean_label(current.text.decode("utf-8", errors="replace"), 32)
            if snippet and snippet != "...":
                return f"Syntax error near '{snippet}' at line {line}, column {col}."
            return f"Syntax error at line {line}, column {col}."
        if current.has_error:
            for child in reversed(current.children):
                if child.has_error or child.is_missing or child.type == "ERROR":
                    stack.append(child)

    return "Incomplete or invalid syntax detected."


@dataclass
class LoopContext:
    header_id: str
    continue_targets: list[EdgeRef] = field(default_factory=list)
    break_exits: list[EdgeRef] = field(default_factory=list)
    is_do_while: bool = False


@dataclass
class SwitchContext:
    break_exits: list[EdgeRef] = field(default_factory=list)


class CFGBuilder:
    """Constructs a clean control-flow graph with complexity & nesting tracking."""

    def __init__(self, source_bytes: bytes) -> None:
        self.source_bytes = source_bytes
        self.nodes: list[FlowNode] = []
        self.edges: list[FlowEdge] = []
        self._node_seq = 0
        self._edge_seq = 0
        self._seen_edges: set[tuple[str, str, Optional[str]]] = set()
        self.decision_points = 0
        self.cognitive_complexity = 0
        self.nesting_depth = 0
        self.max_nesting_depth = 0
        self.return_exits: list[EdgeRef] = []
        self.loop_stack: list[LoopContext] = []
        self.switch_stack: list[SwitchContext] = []
        self._scope_order: list[str] = []

    def text(self, node: Optional[Node]) -> str:
        if node is None:
            return ""
        return node.text.decode("utf-8", errors="replace")

    def line_span(self, node: Optional[Node], fallback_line: int = 1) -> tuple[int, int]:
        if node is None:
            return fallback_line, fallback_line
        start = node.start_point[0] + 1
        end = max(start, node.end_point[0] + 1)
        return start, end

    def add_node(
        self,
        node_type: FlowNodeType,
        label: str,
        start_line: int,
        end_line: int,
    ) -> str:
        self._node_seq += 1
        node_id = f"n{self._node_seq}"
        self.nodes.append(
            FlowNode(
                id=node_id,
                type=node_type,
                label=clean_label(label),
                startLine=max(1, start_line),
                endLine=max(max(1, start_line), end_line),
            )
        )
        return node_id

    def add_edge(self, source: str, target: str, label: Optional[str] = None) -> None:
        key = (source, target, label)
        if key in self._seen_edges:
            return
        self._seen_edges.add(key)
        self._edge_seq += 1
        self.edges.append(
            FlowEdge(id=f"e{self._edge_seq}", source=source, target=target, label=label)
        )

    def connect(self, entries: list[EdgeRef], target: str) -> None:
        for src, label in entries:
            self.add_edge(src, target, label)

    def record_decision(self, is_elif: bool = False) -> None:
        self.decision_points += 1
        if is_elif:
            self.cognitive_complexity += 1
        else:
            self.cognitive_complexity += 1 + self.nesting_depth

    def enter_nesting(self) -> None:
        self.nesting_depth += 1
        if self.nesting_depth > self.max_nesting_depth:
            self.max_nesting_depth = self.nesting_depth

    def exit_nesting(self) -> None:
        self.nesting_depth = max(0, self.nesting_depth - 1)

    def add_simple(
        self,
        entries: list[EdgeRef],
        node_type: FlowNodeType,
        label: str,
        node: Node,
    ) -> list[EdgeRef]:
        start, end = self.line_span(node)
        nid = self.add_node(node_type, label, start, end)
        self.connect(entries, nid)
        return [(nid, None)]

    def add_return(self, entries: list[EdgeRef], label: str, node: Node) -> list[EdgeRef]:
        start, end = self.line_span(node)
        nid = self.add_node("return", label, start, end)
        self.connect(entries, nid)
        if entries:
            self.return_exits.append((nid, None))
        return []

    def add_break(self, entries: list[EdgeRef], node: Node) -> list[EdgeRef]:
        start, end = self.line_span(node)
        nid = self.add_node("process", "break", start, end)
        self.connect(entries, nid)
        if not entries:
            return []
        if self.switch_stack and (
            not self.loop_stack or self._nearest_breakable() == "switch"
        ):
            self.switch_stack[-1].break_exits.append((nid, None))
        elif self.loop_stack:
            self.loop_stack[-1].break_exits.append((nid, None))
        else:
            return [(nid, None)]
        return []

    def add_continue(self, entries: list[EdgeRef], node: Node) -> list[EdgeRef]:
        start, end = self.line_span(node)
        nid = self.add_node("process", "continue", start, end)
        self.connect(entries, nid)
        if not entries:
            return []
        if self.loop_stack:
            self.loop_stack[-1].continue_targets.append((nid, "loop"))
            return []
        return [(nid, None)]

    def _nearest_breakable(self) -> Optional[str]:
        return self._scope_order[-1] if self._scope_order else None

    def push_loop(self, header_id: str, is_do_while: bool = False) -> LoopContext:
        ctx = LoopContext(header_id=header_id, is_do_while=is_do_while)
        self.loop_stack.append(ctx)
        self._scope_order.append("loop")
        return ctx

    def pop_loop(self) -> LoopContext:
        self._scope_order.pop()
        return self.loop_stack.pop()

    def push_switch(self) -> SwitchContext:
        ctx = SwitchContext()
        self.switch_stack.append(ctx)
        self._scope_order.append("switch")
        return ctx

    def pop_switch(self) -> SwitchContext:
        self._scope_order.pop()
        return self.switch_stack.pop()

    def build_start_end(
        self,
        start_label: str,
        start_line: int,
        end_line: int,
        body_builder,
    ) -> None:
        start_id = self.add_node("start", start_label, start_line, start_line)
        exits: list[EdgeRef] = body_builder([(start_id, None)])
        end_id = self.add_node("end", "End", end_line, end_line)

        all_exits = exits + self.return_exits
        if all_exits:
            self.connect(all_exits, end_id)
        else:
            # Check if there's an infinite loop with no exit — don't invent a fake Start->End edge
            has_loop = any(n.type == "loop" for n in self.nodes)
            if not has_loop:
                self.add_edge(start_id, end_id, None)

    @property
    def cyclomatic_complexity(self) -> int:
        return 1 + self.decision_points
