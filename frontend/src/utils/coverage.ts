import type { BackendFlowEdge, BackendFlowNode, TraceStep } from '../types/chart';

export interface MissedBranch {
  edgeId: string;
  sourceId: string;
  targetId: string;
  sourceLine: number;
  sourceLabel: string;
  branchLabel: string;
  description: string;
}

export interface CoverageSummary {
  totalBranches: number;
  coveredBranches: number;
  percentage: number;
  coveredEdgeIds: string[];
  uncoveredBranchEdgeIds: string[];
  missedBranches: MissedBranch[];
}

export interface EdgeCoverageInput {
  nodes: BackendFlowNode[];
  edges: BackendFlowEdge[];
  traces: TraceStep[][];
}

function isBranchEdge(edge: BackendFlowEdge, sourceNode: BackendFlowNode | undefined): boolean {
  if (!sourceNode) return false;
  if (edge.label === 'loop' || edge.label === 'while' || edge.label === 'recursive') {
    return false;
  }
  if (sourceNode.type === 'decision' || sourceNode.type === 'loop') {
    return Boolean(edge.label);
  }
  return false;
}

function isLineInNode(line: number, node: BackendFlowNode): boolean {
  return line >= node.startLine && line <= node.endLine;
}

/**
 * Find the narrowest CFG node matching a source line (excluding `end` unless no other node matches).
 */
function nodesMatchingLine(nodes: BackendFlowNode[], line: number): BackendFlowNode[] {
  const hits = nodes.filter((n) => n.type !== 'end' && isLineInNode(line, n));
  if (hits.length === 0) return [];
  hits.sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine));
  return hits;
}

/**
 * Check whether an edge's target was reached after visiting `source` during a trace.
 * Properly handles:
 *   - `if` without `else` (False edge jumps straight past the body to next node or End)
 *   - `while` / `for` body (`True`) and exit (`False`) edges
 *   - one-line conditionals (`if x > 0: return 1`, where body shares the same line)
 */
function wasEdgeTakenInTrace(
  edge: BackendFlowEdge,
  sourceNode: BackendFlowNode,
  targetNode: BackendFlowNode,
  allNodes: BackendFlowNode[],
  steps: TraceStep[],
  lineSteps: TraceStep[],
  nodeMap: Map<string, BackendFlowNode>,
  outEdges: Map<string, BackendFlowEdge[]>
): boolean {
  if (lineSteps.length === 0) return false;

  // Build quick lookup: for a given step index in `lineSteps`, find the next meaningful line step
  const branchSiblings = (outEdges.get(sourceNode.id) ?? []).filter(
    (e) => e.id !== edge.id && isBranchEdge(e, sourceNode)
  );

  // Special case: branch target is `End` (e.g., `if` without `else` at end of function,
  // or loop exit at end of function). It is covered if the trace leaves the function
  // directly after `sourceNode` without entering any sibling branch body.
  const targetIsEnd = targetNode.type === 'end';

  // Build set of lines belonging strictly to sibling branches (for disambiguating fallthrough/exit)
  const siblingTargetIds = new Set(branchSiblings.map((e) => e.target));

  // Track exact step indices where the tracer is inside `sourceNode`
  for (let i = 0; i < steps.length; i++) {
    const cur = steps[i];
    if (!isLineInNode(cur.line, sourceNode)) continue;

    // One-line conditional case: source & target share the exact same line (e.g. `if x > 0: return 1`)
    if (
      targetNode.type !== 'end' &&
      sourceNode.startLine === targetNode.startLine &&
      sourceNode.endLine === targetNode.endLine &&
      edge.label === 'True'
    ) {
      if (targetNode.type === 'return') {
        // Look ahead for a `return` event on that line before moving to another line
        for (let j = i; j < steps.length; j++) {
          const nxt = steps[j];
          if (nxt.event === 'return' && nxt.line === sourceNode.startLine) {
            return true;
          }
          if (nxt.line !== sourceNode.startLine && nxt.event === 'line') {
            break;
          }
        }
        continue;
      }
    }

    // Standard case: find the next `line` or `return` event on a different line (or targeting End)
    if (cur.event !== 'line') continue;

    let nextStep: TraceStep | null = null;
    for (let j = i + 1; j < steps.length; j++) {
      const candidate = steps[j];
      if (candidate.event === 'call') continue;
      if (candidate.event === 'return' && targetIsEnd) {
        // A `return` right after a loop header or if-without-else exits to End
        nextStep = candidate;
        break;
      }
      if (candidate.event === 'line' && candidate.line !== cur.line) {
        nextStep = candidate;
        break;
      }
      if (candidate.event === 'return' && targetNode.type === 'return' && isLineInNode(candidate.line, targetNode)) {
        return true;
      }
    }

    if (nextStep === null) {
      // Trace ended immediately after evaluating this source node (e.g. fell off end of function)
      if (targetIsEnd && (edge.label === 'False' || edge.label === 'default')) {
        return true;
      }
      continue;
    }

    if (targetIsEnd) {
      if (nextStep.event === 'return') {
        // If `sourceNode` is a decision/loop and function returns from the next line or implicitly:
        const retMatchesSibling = branchSiblings.some((sib) => {
          const sibNode = nodeMap.get(sib.target);
          return sibNode && sibNode.type === 'return' && isLineInNode(nextStep!.line, sibNode);
        });
        // Check if `nextStep.line` belongs to source itself (one-line `if cond: return`)
        if (sourceNode.type !== 'loop' && nextStep.line === cur.line && edge.label === 'False') {
          continue;
        }
        if (!retMatchesSibling && (edge.label === 'False' || edge.label === 'default')) {
          return true;
        }
      }
      continue;
    }

    // If nextStep directly hits `targetNode` (and check whether another sibling matches narrower)
    if (isLineInNode(nextStep.line, targetNode)) {
      const matchedNodes = nodesMatchingLine(allNodes, nextStep.line);
      const isDirectMatch =
        matchedNodes.length === 0 ||
        matchedNodes.some((m) => m.id === targetNode.id) ||
        !siblingTargetIds.has(matchedNodes[0]?.id);
      if (isDirectMatch) {
        return true;
      }
    }

    // For `if` without `else` where `False` edge points to a node whose line is AFTER the body,
    // check `elif` chains: if `nextStep.line` hits a decision node or statement at `>= targetNode.startLine`
    // that is NOT inside a sibling branch body.
    if (edge.label === 'False' && targetNode.type === 'decision' && isLineInNode(nextStep.line, targetNode)) {
      return true;
    }
  }

  return false;
}

/**
 * Compute deterministic branch coverage across one or more execution traces.
 */
export function computeBranchCoverage(input: EdgeCoverageInput): CoverageSummary {
  const { nodes, edges, traces } = input;
  const nodeMap = new Map<string, BackendFlowNode>();
  const outEdges = new Map<string, BackendFlowEdge[]>();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    outEdges.set(n.id, []);
  }
  for (const e of edges) {
    const list = outEdges.get(e.source) ?? [];
    list.push(e);
    outEdges.set(e.source, list);
  }

  const branchEdges = edges.filter((e) => isBranchEdge(e, nodeMap.get(e.source)));
  const coveredSet = new Set<string>();
  const uncoveredSet = new Set<string>();
  const missedBranches: MissedBranch[] = [];

  for (const edge of branchEdges) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) continue;

    let covered = false;
    for (const steps of traces) {
      const lineSteps = steps.filter((s) => s.event === 'line');
      if (
        wasEdgeTakenInTrace(
          edge,
          src,
          tgt,
          nodes,
          steps,
          lineSteps,
          nodeMap,
          outEdges
        )
      ) {
        covered = true;
        break;
      }
    }

    if (covered) {
      coveredSet.add(edge.id);
    } else {
      uncoveredSet.add(edge.id);
      const label = edge.label || 'branch';
      missedBranches.push({
        edgeId: edge.id,
        sourceId: src.id,
        targetId: tgt.id,
        sourceLine: src.startLine,
        sourceLabel: src.label,
        branchLabel: label,
        description: `Line ${src.startLine}: ${src.label} -> ${label} branch never taken`,
      });
    }
  }

  const totalBranches = branchEdges.length;
  const coveredBranches = coveredSet.size;
  const percentage =
    totalBranches === 0 ? 100 : Math.round((coveredBranches / totalBranches) * 100);

  return {
    totalBranches,
    coveredBranches,
    percentage,
    coveredEdgeIds: Array.from(coveredSet),
    uncoveredBranchEdgeIds: Array.from(uncoveredSet),
    missedBranches,
  };
}
