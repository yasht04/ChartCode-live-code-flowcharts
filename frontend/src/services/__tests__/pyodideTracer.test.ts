import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PyodideTracerManager,
  type WorkerLike,
  type WorkerOutboundMessage,
} from '../pyodideTracer';
import { PYTHON_TRACER_SCRIPT } from '../../workers/pythonTracerScript';

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<WorkerOutboundMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  sent: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.sent.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(data: WorkerOutboundMessage): void {
    this.onmessage?.({ data } as MessageEvent<WorkerOutboundMessage>);
  }
}

describe('PyodideTracerManager', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the execution timeout only after started message and preloads fresh worker on timeout', async () => {
    vi.useFakeTimers();
    const workers: FakeWorker[] = [];
    const manager = new PyodideTracerManager({
      createWorker: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      timeoutMs: 2500,
    });

    const statuses: string[] = [];
    manager.subscribeStatus((s) => statuses.push(s));
    expect(statuses).toEqual(['idle']);

    const promise = manager.runTrace('while True: pass');
    expect(workers).toHaveLength(1);
    const firstWorker = workers[0];

    // Simulate slow Pyodide CDN download (> 2500ms) before `started` arrives
    firstWorker.emit({ type: 'status', status: 'loading' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(firstWorker.terminated).toBe(false);

    // Pyodide ready -> execution begins -> timeout starts now
    firstWorker.emit({ type: 'status', status: 'ready' });
    firstWorker.emit({ type: 'started', id: 1 });

    await vi.advanceTimersByTimeAsync(2499);
    expect(firstWorker.terminated).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;
    expect(result.truncated).toBe(true);
    expect(result.error).toContain('timed out');
    expect(firstWorker.terminated).toBe(true);

    // Fresh worker immediately preloaded in the background
    expect(workers).toHaveLength(2);
    expect(workers[1].sent).toEqual([{ type: 'init' }]);
    expect(statuses).toContain('loading');
    expect(statuses).toContain('ready');
  });

  it('returns trace result cleanly when worker finishes before timeout', async () => {
    const workers: FakeWorker[] = [];
    const manager = new PyodideTracerManager({
      createWorker: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      timeoutMs: 2500,
    });

    const promise = manager.runTrace('x = 1\nprint(x)', '');
    const worker = workers[0];
    worker.emit({ type: 'status', status: 'ready' });
    worker.emit({ type: 'started', id: 1 });
    worker.emit({
      type: 'result',
      id: 1,
      result: {
        steps: [{ stepIndex: 0, line: 1, event: 'line', locals: { x: '1' } }],
        hitCounts: { 1: 1 },
        stdout: '1\n',
        returnValue: null,
        error: null,
        executionTimeMs: 4.2,
        truncated: false,
      },
    });

    const res = await promise;
    expect(res.error).toBeNull();
    expect(res.stdout).toBe('1\n');
    expect(res.hitCounts[1]).toBe(1);
    expect(res.steps).toHaveLength(1);
    expect(worker.terminated).toBe(false);
  });

  it('uses a limit_hit flag instead of os._exit in Python tracer script', () => {
    expect(PYTHON_TRACER_SCRIPT).not.toContain('os._exit');
    expect(PYTHON_TRACER_SCRIPT).toContain('limit_hit = True');
    expect(PYTHON_TRACER_SCRIPT).toContain('__build_class__');
    expect(PYTHON_TRACER_SCRIPT).toContain('def _public_view');
  });
});
