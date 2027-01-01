export type SupportedLanguage = 'python' | 'javascript' | 'java' | 'cpp';

export type FlowNodeType =
  | 'start'
  | 'end'
  | 'process'
  | 'decision'
  | 'loop'
  | 'return'
  | 'call'
  | 'function';

export type ViewMode = 'cfg' | 'callgraph';
export type LayoutDirection = 'TB' | 'LR';
export type DiagnosticSeverity = 'error' | 'warning' | 'info';
export type MaintainabilityGrade = 'A' | 'B' | 'C' | 'D' | 'F';
export type DiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface BackendFlowNode {
  id: string;
  type: FlowNodeType;
  label: string;
  startLine: number;
  endLine: number;
  isUnreachable?: boolean;
  isInfiniteLoop?: boolean;
  isRecursive?: boolean;
}

export interface BackendFlowEdge {
  id: string;
  source: string;
  target: string;
  label?: string | null;
}

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  startLine: number;
  endLine: number;
  nodeId?: string | null;
}

export interface ParseMetrics {
  cyclomaticComplexity: number;
  cognitiveComplexity: number;
  maxNestingDepth: number;
  maintainabilityGrade: MaintainabilityGrade;
  nodeCount: number;
  parseTimeMs: number;
}

export interface ParseResponse {
  nodes: BackendFlowNode[];
  edges: BackendFlowEdge[];
  metrics: ParseMetrics;
  hasSyntaxError: boolean;
  errorMessage?: string | null;
  diagnostics: Diagnostic[];
  functions: string[];
  selectedFunction?: string | null;
  viewMode: ViewMode;
}

export interface TraceStep {
  stepIndex: number;
  line: number;
  event: 'line' | 'call' | 'return';
  locals: Record<string, string>;
  stdoutDelta?: string | null;
}

export interface TraceResponse {
  steps: TraceStep[];
  hitCounts: Record<number, number>;
  stdout: string;
  returnValue?: string | null;
  error?: string | null;
  executionTimeMs: number;
  truncated: boolean;
}

export interface SnapshotState {
  label: string;
  nodes: BackendFlowNode[];
  edges: BackendFlowEdge[];
  metrics: ParseMetrics;
}

export interface ChartNodeData extends Record<string, unknown> {
  label: string;
  nodeType: FlowNodeType;
  startLine: number;
  endLine: number;
  direction?: LayoutDirection;
  isSelected?: boolean;
  isUnreachable?: boolean;
  isInfiniteLoop?: boolean;
  isRecursive?: boolean;
  isActiveTrace?: boolean;
  hitCount?: number;
  heatRatio?: number;
  heatmapEnabled?: boolean;
  diffStatus?: DiffStatus;
}
