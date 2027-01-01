import type { BackendFlowEdge, BackendFlowNode, TraceResponse } from '../types/chart';
import type { BranchSpecPayload } from '../workers/pyodideTracer.worker';

export type PyodideStatus = 'idle' | 'loading' | 'ready' | 'error';

export const DEFAULT_TRACE_TIMEOUT_MS = 2500;
export const DEFAULT_MAX_STEPS = 500;
export const DEFAULT_MAX_STDOUT = 16_000;
export const DEFAULT_MAX_AUTOCOVER_CANDIDATES = 40;

export interface AutoCoverResult {
  keptCalls: string[];
  candidatesTested: number;
  beforeCovered: number;
  afterCovered: number;
  totalBranches: number;
  timedOut: boolean;
  error: string | null;
  executionTimeMs: number;
}

export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerOutboundMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage: (message: unknown) => void;
  terminate: () => void;
}

export type WorkerOutboundMessage =
  | { type: 'status'; status: PyodideStatus; message?: string }
  | { type: 'started'; id: number }
  | { type: 'result'; id: number; result: TraceResponse }
  | { type: 'autocover-result'; id: number; result: AutoCoverResult };

interface PendingRequest {
  id: number;
  kind: 'trace' | 'autocover';
  resolve: (result: unknown) => void;
  timeoutId: ReturnType<typeof setTimeout> | null;
  startedAt: number | null;
}

type StatusListener = (status: PyodideStatus, message?: string) => void;

function defaultWorkerFactory(): WorkerLike {
  return new Worker(new URL('../workers/pyodideTracer.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

export function buildBranchSpecs(
  nodes: BackendFlowNode[],
  edges: BackendFlowEdge[]
): BranchSpecPayload[] {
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

  const specs: BranchSpecPayload[] = [];
  for (const e of edges) {
    const src = nodeMap.get(e.source);
    const tgt = nodeMap.get(e.target);
    if (!src || !tgt) continue;
    if (e.label === 'loop' || e.label === 'while' || e.label === 'recursive') continue;
    if ((src.type !== 'decision' && src.type !== 'loop') || !e.label) continue;

    const sibRetRanges: Array<[number, number]> = [];
    for (const sib of outEdges.get(src.id) ?? []) {
      if (sib.id === e.id) continue;
      const sibNode = nodeMap.get(sib.target);
      if (sibNode && sibNode.type === 'return') {
        sibRetRanges.push([sibNode.startLine, sibNode.endLine]);
      }
    }

    specs.push({
      id: e.id,
      srcType: src.type,
      srcStart: src.startLine,
      srcEnd: src.endLine,
      tgtStart: tgt.startLine,
      tgtEnd: tgt.endLine,
      tgtType: tgt.type,
      label: e.label,
      sibRetRanges,
    });
  }
  return specs;
}

export class PyodideTracerManager {
  private worker: WorkerLike | null = null;
  private status: PyodideStatus = 'idle';
  private statusMessage: string | undefined;
  private listeners = new Set<StatusListener>();
  private nextId = 1;
  private pending: PendingRequest | null = null;
  private readonly createWorker: () => WorkerLike;
  private readonly timeoutMs: number;

  constructor(options?: { createWorker?: () => WorkerLike; timeoutMs?: number }) {
    this.createWorker = options?.createWorker ?? defaultWorkerFactory;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TRACE_TIMEOUT_MS;
  }

  getStatus(): PyodideStatus {
    return this.status;
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.status, this.statusMessage);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setStatus(status: PyodideStatus, message?: string): void {
    this.status = status;
    this.statusMessage = message;
    for (const listener of this.listeners) {
      listener(status, message);
    }
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    worker.onmessage = (event) => this.handleMessage(worker, event.data);
    worker.onerror = (event) => {
      if (this.worker !== worker) return;
      const errMsg = event.message || 'Pyodide worker encountered an unexpected error.';
      this.setStatus('error', errMsg);
      if (this.pending) {
        if (this.pending.kind === 'trace') {
          this.finishPending({
            steps: [],
            hitCounts: {},
            stdout: '',
            returnValue: null,
            error: errMsg,
            executionTimeMs: 0,
            truncated: false,
          } satisfies TraceResponse);
        } else {
          this.finishPending({
            keptCalls: [],
            candidatesTested: 0,
            beforeCovered: 0,
            afterCovered: 0,
            totalBranches: 0,
            timedOut: false,
            error: errMsg,
            executionTimeMs: 0,
          } satisfies AutoCoverResult);
        }
      }
    };
    this.worker = worker;
    return worker;
  }

  private handleMessage(source: WorkerLike, msg: WorkerOutboundMessage): void {
    if (this.worker !== source || !msg) return;

    if (msg.type === 'status') {
      this.setStatus(msg.status, msg.message);
      return;
    }

    if (msg.type === 'started') {
      if (!this.pending || this.pending.id !== msg.id) return;
      this.pending.startedAt = performance.now();
      this.pending.timeoutId = setTimeout(() => {
        if (!this.pending || this.pending.id !== msg.id) return;
        const elapsed =
          this.pending.startedAt !== null
            ? Math.round((performance.now() - this.pending.startedAt) * 100) / 100
            : this.timeoutMs;
        const kind = this.pending.kind;
        this.terminateAndPreload();
        if (kind === 'trace') {
          this.finishPending({
            steps: [],
            hitCounts: {},
            stdout: '',
            returnValue: null,
            error: `Execution timed out after ${(this.timeoutMs / 1000).toFixed(1)}s (possible infinite loop).`,
            executionTimeMs: elapsed,
            truncated: true,
          } satisfies TraceResponse);
        } else {
          this.finishPending({
            keptCalls: [],
            candidatesTested: 0,
            beforeCovered: 0,
            afterCovered: 0,
            totalBranches: 0,
            timedOut: true,
            error: `Auto-cover timed out after ${(this.timeoutMs / 1000).toFixed(1)}s.`,
            executionTimeMs: elapsed,
          } satisfies AutoCoverResult);
        }
      }, this.timeoutMs);
      return;
    }

    if (msg.type === 'result' && this.pending?.kind === 'trace' && this.pending.id === msg.id) {
      this.finishPending(msg.result);
      return;
    }

    if (
      msg.type === 'autocover-result' &&
      this.pending?.kind === 'autocover' &&
      this.pending.id === msg.id
    ) {
      this.finishPending(msg.result);
    }
  }

  private finishPending(result: unknown): void {
    const active = this.pending;
    if (!active) return;
    if (active.timeoutId !== null) {
      clearTimeout(active.timeoutId);
    }
    this.pending = null;
    active.resolve(result);
  }

  private terminateAndPreload(): void {
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    this.setStatus('idle');
    this.preload();
  }

  preload(): void {
    const worker = this.ensureWorker();
    if (this.status === 'idle' || this.status === 'error') {
      this.setStatus('loading');
      worker.postMessage({ type: 'init' });
    }
  }

  runTrace(
    code: string,
    entryCall?: string,
    options?: { maxSteps?: number; maxStdout?: number }
  ): Promise<TraceResponse> {
    if (this.pending) {
      this.finishPending(
        this.pending.kind === 'trace'
          ? ({
              steps: [],
              hitCounts: {},
              stdout: '',
              returnValue: null,
              error: 'Previous trace was superseded by a new run.',
              executionTimeMs: 0,
              truncated: false,
            } satisfies TraceResponse)
          : ({
              keptCalls: [],
              candidatesTested: 0,
              beforeCovered: 0,
              afterCovered: 0,
              totalBranches: 0,
              timedOut: false,
              error: 'Previous auto-cover run was superseded.',
              executionTimeMs: 0,
            } satisfies AutoCoverResult)
      );
    }

    const worker = this.ensureWorker();
    const id = this.nextId++;

    return new Promise<TraceResponse>((resolve) => {
      this.pending = {
        id,
        kind: 'trace',
        resolve: resolve as (result: unknown) => void,
        timeoutId: null,
        startedAt: null,
      };
      worker.postMessage({
        type: 'trace',
        id,
        code,
        entryCall: entryCall?.trim() || '',
        maxSteps: options?.maxSteps ?? DEFAULT_MAX_STEPS,
        maxStdout: options?.maxStdout ?? DEFAULT_MAX_STDOUT,
      });
    });
  }

  runAutoCover(
    code: string,
    fnName: string,
    existingCalls: string[],
    nodes: BackendFlowNode[],
    edges: BackendFlowEdge[],
    options?: { maxCandidates?: number; maxSteps?: number }
  ): Promise<AutoCoverResult> {
    if (this.pending) {
      this.finishPending(
        this.pending.kind === 'trace'
          ? ({
              steps: [],
              hitCounts: {},
              stdout: '',
              returnValue: null,
              error: 'Previous trace was superseded by auto-cover.',
              executionTimeMs: 0,
              truncated: false,
            } satisfies TraceResponse)
          : ({
              keptCalls: [],
              candidatesTested: 0,
              beforeCovered: 0,
              afterCovered: 0,
              totalBranches: 0,
              timedOut: false,
              error: 'Previous auto-cover run was superseded.',
              executionTimeMs: 0,
            } satisfies AutoCoverResult)
      );
    }

    const worker = this.ensureWorker();
    const id = this.nextId++;
    const branchSpecs = buildBranchSpecs(nodes, edges);

    return new Promise<AutoCoverResult>((resolve) => {
      this.pending = {
        id,
        kind: 'autocover',
        resolve: resolve as (result: unknown) => void,
        timeoutId: null,
        startedAt: null,
      };
      worker.postMessage({
        type: 'autocover',
        id,
        code,
        fnName,
        existingCalls,
        branchSpecs,
        maxCandidates: options?.maxCandidates ?? DEFAULT_MAX_AUTOCOVER_CANDIDATES,
        maxSteps: options?.maxSteps ?? DEFAULT_MAX_STEPS,
      });
    });
  }

  dispose(): void {
    if (this.pending) {
      this.finishPending({
        steps: [],
        hitCounts: {},
        stdout: '',
        returnValue: null,
        error: 'Tracer disposed.',
        executionTimeMs: 0,
        truncated: false,
      });
    }
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    this.setStatus('idle');
  }
}

export const pyodideTracer = new PyodideTracerManager();
