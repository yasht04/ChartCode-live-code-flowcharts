from __future__ import annotations

from dataclasses import dataclass
from tree_sitter import Node

from schemas import Diagnostic, FlowEdge, FlowNode


@dataclass
class FunctionInfo:
    name: str
    params: str
    node: Node
    body: Node | None
    start_line: int
    end_line: int
    calls: list[str]


def build_call_graph(functions: list[FunctionInfo]) -> tuple[list[FlowNode], list[FlowEdge], list[Diagnostic]]:
    """Construct a directed file-level call graph from extracted functions."""
    nodes: list[FlowNode] = []
    edges: list[FlowEdge] = []
    diagnostics: list[Diagnostic] = []

    if not functions:
        return nodes, edges, diagnostics

    name_to_id: dict[str, str] = {}
    for idx, fn in enumerate(functions, start=1):
        nid = f"fn{idx}"
        name_to_id[fn.name] = nid
        is_recursive = fn.name in fn.calls
        nodes.append(
            FlowNode(
                id=nid,
                type="function",
                label=f"{fn.name}{fn.params}",
                startLine=fn.start_line,
                endLine=fn.end_line,
                isRecursive=is_recursive,
            )
        )
        if is_recursive:
            diagnostics.append(
                Diagnostic(
                    severity="info",
                    code="RECURSIVE_FUNCTION",
                    message=f"Function '{fn.name}' calls itself recursively.",
                    startLine=fn.start_line,
                    endLine=fn.end_line,
                    nodeId=nid,
                )
            )

    seen_edges: set[tuple[str, str]] = set()
    edge_seq = 0
    for fn in functions:
        src_id = name_to_id[fn.name]
        for callee in fn.calls:
            tgt_id = name_to_id.get(callee)
            if tgt_id is None:
                continue
            key = (src_id, tgt_id)
            if key in seen_edges:
                continue
            seen_edges.add(key)
            edge_seq += 1
            label = "recursive" if src_id == tgt_id else "calls"
            edges.append(FlowEdge(id=f"ce{edge_seq}", source=src_id, target=tgt_id, label=label))

    return nodes, edges, diagnostics
