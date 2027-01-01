import dagre from '@dagrejs/dagre';
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type {
  BackendFlowEdge,
  BackendFlowNode,
  ChartNodeData,
  DiffStatus,
  FlowNodeType,
  LayoutDirection,
} from '../types/chart';

export interface LayoutOptions {
  direction?: LayoutDirection;
  theme?: 'dark' | 'light';
  selectedNodeId?: string | null;
  activeTraceNodeId?: string | null;
  prevTraceNodeId?: string | null;
  hitCounts?: Record<number, number>;
  heatmapEnabled?: boolean;
  diffStatuses?: Record<string, DiffStatus> | null;
  coverageEnabled?: boolean;
  coveredEdgeIds?: ReadonlySet<string> | null;
  uncoveredBranchEdgeIds?: ReadonlySet<string> | null;
}

export function getNodeDimensions(
  type: FlowNodeType,
  label: string
): { width: number; height: number } {
  const len = label.length;
  switch (type) {
    case 'start':
    case 'end':
      return { width: Math.min(300, Math.max(120, len * 8 + 52)), height: 40 };
    case 'decision': {
      const w = Math.min(264, Math.max(170, len * 6.5 + 84));
      const h = Math.min(118, Math.max(86, w * 0.46));
      return { width: Math.round(w), height: Math.round(h) };
    }
    case 'loop':
      return { width: Math.min(290, Math.max(176, len * 7.6 + 64)), height: 50 };
    case 'function':
      return { width: Math.min(300, Math.max(176, len * 7.8 + 58)), height: 50 };
    case 'return':
    case 'call':
      return { width: Math.min(290, Math.max(164, len * 7.5 + 52)), height: 46 };
    case 'process':
    default:
      return { width: Math.min(290, Math.max(156, len * 7.5 + 40)), height: 44 };
  }
}

function getEdgeStyle(
  theme: 'dark' | 'light',
  label?: string | null,
  isBackEdge = false,
  isActiveTraceEdge = false
) {
  const isLight = theme === 'light';
  const success = isLight ? '#008009' : '#00d959';
  const warning = isLight ? '#f56300' : '#ff9500';
  const info = isLight ? '#0071e3' : '#2997ff';
  const purple = '#ac39ff';
  const error = isLight ? '#e30000' : '#ff3333';
  const neutral = isLight ? '#86868b' : '#6e6e73';
  const labelBg = isLight ? '#ffffff' : '#1d1d1f';
  const borderNeutral = isLight ? '#d2d2d7' : '#333336';
  const textPrimary = isLight ? '#1d1d1f' : '#f5f5f7';

  if (isActiveTraceEdge) {
    return {
      stroke: success,
      strokeWidth: 2.5,
      strokeDasharray: undefined,
      labelColor: success,
      labelBg,
      borderColor: success,
    };
  }
  if (isBackEdge || label === 'loop' || label === 'while') {
    return {
      stroke: info,
      strokeWidth: 1.5,
      strokeDasharray: '5 3',
      labelColor: info,
      labelBg,
      borderColor: info,
    };
  }
  if (label === 'recursive') {
    return {
      stroke: purple,
      strokeWidth: 1.6,
      strokeDasharray: '5 3',
      labelColor: purple,
      labelBg,
      borderColor: purple,
    };
  }
  if (label === 'calls') {
    return {
      stroke: info,
      strokeWidth: 1.5,
      strokeDasharray: undefined,
      labelColor: info,
      labelBg,
      borderColor: info,
    };
  }
  if (label === 'True' || label === 'do') {
    return {
      stroke: success,
      strokeWidth: 1.5,
      labelColor: success,
      labelBg,
      borderColor: success,
    };
  }
  if (label === 'False') {
    return {
      stroke: error,
      strokeWidth: 1.5,
      labelColor: error,
      labelBg,
      borderColor: error,
    };
  }
  if (label && (label.startsWith('case ') || label === 'default')) {
    return {
      stroke: warning,
      strokeWidth: 1.5,
      labelColor: warning,
      labelBg,
      borderColor: warning,
    };
  }
  return {
    stroke: neutral,
    strokeWidth: 1.4,
    labelColor: textPrimary,
    labelBg,
    borderColor: borderNeutral,
  };
}

export function layoutFlowchart(
  rawNodes: BackendFlowNode[],
  rawEdges: BackendFlowEdge[],
  options: LayoutOptions | string | null = null
): { nodes: Node<ChartNodeData>[]; edges: Edge[] } {
  if (rawNodes.length === 0) {
    return { nodes: [], edges: [] };
  }

  const opts: LayoutOptions =
    typeof options === 'string' || options === null
      ? { selectedNodeId: options }
      : options;

  const direction: LayoutDirection = opts.direction ?? 'TB';
  const theme: 'dark' | 'light' = opts.theme ?? 'dark';
  const hitCounts = opts.hitCounts ?? {};
  const heatmapEnabled = Boolean(opts.heatmapEnabled);
  const diffStatuses = opts.diffStatuses ?? null;

  const nodeHitMap = new Map<string, number>();
  let maxHit = 0;
  for (const n of rawNodes) {
    let hits = 0;
    for (let ln = n.startLine; ln <= n.endLine; ln++) {
      hits = Math.max(hits, hitCounts[ln] ?? 0);
    }
    nodeHitMap.set(n.id, hits);
    if (hits > maxHit) maxHit = hits;
  }

  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: direction,
    nodesep: direction === 'LR' ? 44 : 50,
    ranksep: direction === 'LR' ? 72 : 60,
    marginx: 36,
    marginy: 36,
    edgesep: 24,
  });

  const dimsMap = new Map<string, { width: number; height: number }>();

  for (const n of rawNodes) {
    const dims = getNodeDimensions(n.type, n.label);
    dimsMap.set(n.id, dims);
    graph.setNode(n.id, dims);
  }

  for (const e of rawEdges) {
    if (e.label === 'loop' || e.label === 'while' || e.source === e.target) {
      continue;
    }
    graph.setEdge(e.source, e.target);
  }

  dagre.layout(graph);

  const posMap = new Map<string, { x: number; y: number }>();
  const nodes: Node<ChartNodeData>[] = rawNodes.map((n) => {
    const pos = graph.node(n.id);
    const dims = dimsMap.get(n.id)!;
    const x = (pos?.x ?? 0) - dims.width / 2;
    const y = (pos?.y ?? 0) - dims.height / 2;
    posMap.set(n.id, { x: pos?.x ?? 0, y: pos?.y ?? 0 });

    const hits = nodeHitMap.get(n.id) ?? 0;
    const heatRatio = maxHit > 0 && hits > 0 ? hits / maxHit : 0;

    return {
      id: n.id,
      type: n.type,
      position: { x, y },
      width: dims.width,
      height: dims.height,
      data: {
        label: n.label,
        nodeType: n.type,
        startLine: n.startLine,
        endLine: n.endLine,
        direction,
        isSelected: n.id === opts.selectedNodeId,
        isUnreachable: Boolean(n.isUnreachable),
        isInfiniteLoop: Boolean(n.isInfiniteLoop),
        isRecursive: Boolean(n.isRecursive),
        isActiveTrace: n.id === opts.activeTraceNodeId,
        hitCount: hits,
        heatRatio,
        heatmapEnabled,
        diffStatus: diffStatuses?.[n.id],
      },
    };
  });

  const edges: Edge[] = rawEdges.map((e) => {
    const srcPos = posMap.get(e.source);
    const tgtPos = posMap.get(e.target);
    const isSelfLoop = e.source === e.target;
    const isBackEdge =
      isSelfLoop ||
      e.label === 'loop' ||
      e.label === 'while' ||
      (srcPos !== undefined &&
        tgtPos !== undefined &&
        (direction === 'TB' ? tgtPos.y < srcPos.y - 4 : tgtPos.x < srcPos.x - 4));

    const isActiveTraceEdge = Boolean(
      opts.activeTraceNodeId &&
        opts.prevTraceNodeId &&
        e.source === opts.prevTraceNodeId &&
        e.target === opts.activeTraceNodeId
    );

    let styleCfg = getEdgeStyle(theme, e.label, isBackEdge, isActiveTraceEdge);
    if (opts.coverageEnabled) {
      const isLight = theme === 'light';
      const labelBg = isLight ? '#ffffff' : '#1d1d1f';
      if (opts.coveredEdgeIds?.has(e.id)) {
        const green = isLight ? '#008009' : '#00d959';
        styleCfg = {
          stroke: green,
          strokeWidth: 2.2,
          strokeDasharray: undefined,
          labelColor: green,
          labelBg,
          borderColor: green,
        };
      } else if (opts.uncoveredBranchEdgeIds?.has(e.id)) {
        const red = isLight ? '#e30000' : '#ff3333';
        styleCfg = {
          stroke: red,
          strokeWidth: 2,
          strokeDasharray: '6 4',
          labelColor: red,
          labelBg,
          borderColor: red,
        };
      }
    }

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: isBackEdge ? 'loop-out' : undefined,
      targetHandle: isBackEdge ? 'loop-in' : undefined,
      type: 'smoothstep',
      animated: isBackEdge || isActiveTraceEdge,
      label: e.label ?? undefined,
      labelStyle: {
        fill: styleCfg.labelColor,
        fontSize: 10.5,
        fontWeight: 600,
        fontFamily: "'Cascadia Mono', Consolas, 'Courier New', monospace",
      },
      labelBgStyle: {
        fill: styleCfg.labelBg,
        fillOpacity: 1,
        stroke: styleCfg.borderColor,
        strokeWidth: 1,
      },
      labelBgPadding: [5, 2],
      labelBgBorderRadius: 4,
      style: {
        stroke: styleCfg.stroke,
        strokeWidth: styleCfg.strokeWidth,
        strokeDasharray: styleCfg.strokeDasharray,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: styleCfg.stroke,
        width: 14,
        height: 14,
      },
    };
  });

  return { nodes, edges };
}
