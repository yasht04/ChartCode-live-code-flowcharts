import type {
  BackendFlowEdge,
  BackendFlowNode,
  DiffStatus,
  ParseMetrics,
  SnapshotState,
} from '../types/chart';

export interface MetricsDelta {
  complexityBefore: number;
  complexityAfter: number;
  complexityPct: number;
  nodesBefore: number;
  nodesAfter: number;
  gradeBefore: string;
  gradeAfter: string;
}

export interface FlowchartDiffResult {
  nodes: BackendFlowNode[];
  edges: BackendFlowEdge[];
  nodeStatuses: Record<string, DiffStatus>;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  delta: MetricsDelta;
}

function normalizeLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim();
}

function nodeSignature(n: BackendFlowNode): string {
  return `${n.type}::${normalizeLabel(n.label)}`;
}

export function computeFlowchartDiff(
  baseline: SnapshotState,
  currentNodes: BackendFlowNode[],
  currentEdges: BackendFlowEdge[],
  currentMetrics: ParseMetrics
): FlowchartDiffResult {
  const nodeStatuses: Record<string, DiffStatus> = {};

  // Match nodes by exact (type, label) signature first using multisets
  const baseBuckets = new Map<string, BackendFlowNode[]>();
  for (const bn of baseline.nodes) {
    const sig = nodeSignature(bn);
    const list = baseBuckets.get(sig) ?? [];
    list.push(bn);
    baseBuckets.set(sig, list);
  }

  const matchedBaseIds = new Set<string>();
  const unmatchedCurrent: BackendFlowNode[] = [];

  for (const cn of currentNodes) {
    const sig = nodeSignature(cn);
    const bucket = baseBuckets.get(sig);
    if (bucket && bucket.length > 0) {
      const matched = bucket.shift()!;
      matchedBaseIds.add(matched.id);
      nodeStatuses[cn.id] = 'unchanged';
    } else {
      unmatchedCurrent.push(cn);
    }
  }

  const unmatchedBase = baseline.nodes.filter((bn) => !matchedBaseIds.has(bn.id));

  // Secondary match: same type & line number (within ±1 line) => modified node
  const stillUnmatchedBase = new Set(unmatchedBase.map((b) => b.id));
  let modifiedCount = 0;
  let addedCount = 0;

  for (const cn of unmatchedCurrent) {
    const candidate = unmatchedBase.find(
      (bn) =>
        stillUnmatchedBase.has(bn.id) &&
        bn.type === cn.type &&
        Math.abs(bn.startLine - cn.startLine) <= 1
    );
    if (candidate) {
      stillUnmatchedBase.delete(candidate.id);
      nodeStatuses[cn.id] = 'modified';
      modifiedCount += 1;
    } else {
      nodeStatuses[cn.id] = 'added';
      addedCount += 1;
    }
  }

  // Remaining unmatched baseline nodes appear as faded/dashed removed ghost nodes
  const mergedNodes: BackendFlowNode[] = [...currentNodes];
  const mergedEdges: BackendFlowEdge[] = [...currentEdges];
  let removedCount = 0;

  for (const bn of unmatchedBase) {
    if (!stillUnmatchedBase.has(bn.id)) continue;
    removedCount += 1;
    const ghostId = `removed_${bn.id}`;
    nodeStatuses[ghostId] = 'removed';
    mergedNodes.push({
      ...bn,
      id: ghostId,
    });
  }

  const cxBefore = baseline.metrics.cyclomaticComplexity;
  const cxAfter = currentMetrics.cyclomaticComplexity;
  const cxPct = cxBefore > 0 ? Math.round(((cxAfter - cxBefore) / cxBefore) * 100) : 0;

  return {
    nodes: mergedNodes,
    edges: mergedEdges,
    nodeStatuses,
    addedCount,
    removedCount,
    modifiedCount,
    delta: {
      complexityBefore: cxBefore,
      complexityAfter: cxAfter,
      complexityPct: cxPct,
      nodesBefore: baseline.metrics.nodeCount,
      nodesAfter: currentMetrics.nodeCount,
      gradeBefore: baseline.metrics.maintainabilityGrade,
      gradeAfter: currentMetrics.maintainabilityGrade,
    },
  };
}
