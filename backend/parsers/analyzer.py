from __future__ import annotations

from collections import deque
import re

from schemas import Diagnostic, FlowEdge, FlowNode, MaintainabilityGrade

_INFINITE_COND_RE = re.compile(
    r"^\s*(?:while\s*\(?\s*(?:True|true|1)\s*\)?|for\s*\(\s*;\s*;\s*\))\s*$"
)


def compute_maintainability_grade(
    cyclomatic: int,
    cognitive: int,
    max_nesting: int,
    infinite_loops: int,
    unreachable_count: int,
) -> MaintainabilityGrade:
    """Assign an A–F maintainability grade from complexity & control-flow health."""
    score = 100
    score -= max(0, cyclomatic - 2) * 4
    score -= max(0, cognitive - 2) * 2
    score -= max(0, max_nesting - 2) * 8
    score -= infinite_loops * 25
    score -= unreachable_count * 5

    if score >= 82 and infinite_loops == 0:
        return "A"
    if score >= 68 and infinite_loops == 0:
        return "B"
    if score >= 52:
        return "C"
    if score >= 36:
        return "D"
    return "F"


def _bfs_reachable(start_ids: list[str], adj: dict[str, list[str]]) -> set[str]:
    visited: set[str] = set()
    queue = deque(start_ids)
    for sid in start_ids:
        visited.add(sid)
    while queue:
        cur = queue.popleft()
        for nxt in adj.get(cur, []):
            if nxt not in visited:
                visited.add(nxt)
                queue.append(nxt)
    return visited


def analyze_cfg(
    nodes: list[FlowNode],
    edges: list[FlowEdge],
    cyclomatic: int,
    cognitive: int,
    max_nesting: int,
) -> tuple[list[Diagnostic], MaintainabilityGrade]:
    """Run graph-based static analysis on a CFG and mutate node flags in place."""
    if not nodes:
        return [], "A"

    diagnostics: list[Diagnostic] = []
    node_map = {n.id: n for n in nodes}
    adj: dict[str, list[str]] = {n.id: [] for n in nodes}
    rev_adj: dict[str, list[str]] = {n.id: [] for n in nodes}
    out_edges: dict[str, list[FlowEdge]] = {n.id: [] for n in nodes}

    for e in edges:
        if e.source in adj and e.target in node_map:
            adj[e.source].append(e.target)
            rev_adj[e.target].append(e.source)
            out_edges[e.source].append(e)

    start_ids = [n.id for n in nodes if n.type == "start"]
    end_ids = [n.id for n in nodes if n.type == "end"]

    # 1. Unreachable / Dead Code Detection (BFS from Start)
    reachable_from_start = _bfs_reachable(start_ids, adj) if start_ids else {n.id for n in nodes}
    unreachable_count = 0

    for n in nodes:
        if n.type == "end":
            continue
        if n.id not in reachable_from_start:
            n.isUnreachable = True
            unreachable_count += 1
            diagnostics.append(
                Diagnostic(
                    severity="warning",
                    code="UNREACHABLE_CODE",
                    message=f"Unreachable code: '{n.label}' can never be executed.",
                    startLine=n.startLine,
                    endLine=n.endLine,
                    nodeId=n.id,
                )
            )

    # 2. Potential Infinite Loop Detection
    # A loop is flagged if End is not reachable from it (reverse BFS from End)
    # OR if its header is unconditionally true with no non-loop exit path.
    can_reach_end = _bfs_reachable(end_ids, rev_adj) if end_ids else set()
    infinite_loops = 0

    for n in nodes:
        if n.type != "loop":
            continue
        is_uncond = bool(_INFINITE_COND_RE.match(n.label))
        no_exit_to_end = n.id in reachable_from_start and bool(end_ids) and n.id not in can_reach_end

        if no_exit_to_end or (is_uncond and n.id not in can_reach_end):
            n.isInfiniteLoop = True
            infinite_loops += 1
            diagnostics.append(
                Diagnostic(
                    severity="error",
                    code="INFINITE_LOOP",
                    message=f"Potential infinite loop: '{n.label}' has no reachable exit.",
                    startLine=n.startLine,
                    endLine=n.endLine,
                    nodeId=n.id,
                )
            )
        elif is_uncond:
            # Check if there is at least one break/return edge leaving the loop body
            # If the loop can reach End, it has a break or return inside — just emit info.
            diagnostics.append(
                Diagnostic(
                    severity="info",
                    code="UNCONDITIONAL_LOOP",
                    message=f"Loop '{n.label}' relies on an internal break or return to exit.",
                    startLine=n.startLine,
                    endLine=n.endLine,
                    nodeId=n.id,
                )
            )

    # 3. Complexity & Nesting Audit
    if max_nesting >= 4:
        target = start_ids[0] if start_ids else nodes[0].id
        diagnostics.append(
            Diagnostic(
                severity="warning",
                code="DEEP_NESTING",
                message=f"Deep control-flow nesting detected (depth {max_nesting}). Consider early returns or extracting helpers.",
                startLine=node_map[target].startLine,
                endLine=node_map[target].endLine,
                nodeId=target,
            )
        )
    elif max_nesting == 3:
        target = start_ids[0] if start_ids else nodes[0].id
        diagnostics.append(
            Diagnostic(
                severity="info",
                code="MODERATE_NESTING",
                message="Nesting depth is 3. Flattening conditionals may improve readability.",
                startLine=node_map[target].startLine,
                endLine=node_map[target].endLine,
                nodeId=target,
            )
        )

    if cyclomatic >= 15:
        target = start_ids[0] if start_ids else nodes[0].id
        diagnostics.append(
            Diagnostic(
                severity="error",
                code="HIGH_COMPLEXITY",
                message=f"Very high cyclomatic complexity ({cyclomatic}). Strongly consider splitting this function.",
                startLine=node_map[target].startLine,
                endLine=node_map[target].endLine,
                nodeId=target,
            )
        )
    elif cyclomatic >= 10:
        target = start_ids[0] if start_ids else nodes[0].id
        diagnostics.append(
            Diagnostic(
                severity="warning",
                code="HIGH_COMPLEXITY",
                message=f"High cyclomatic complexity ({cyclomatic}). Consider refactoring into smaller functions.",
                startLine=node_map[target].startLine,
                endLine=node_map[target].endLine,
                nodeId=target,
            )
        )

    grade = compute_maintainability_grade(
        cyclomatic=cyclomatic,
        cognitive=cognitive,
        max_nesting=max_nesting,
        infinite_loops=infinite_loops,
        unreachable_count=unreachable_count,
    )
    return diagnostics, grade
