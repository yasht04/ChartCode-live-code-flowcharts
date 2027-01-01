import { PYTHON_AUTOCOVER_SCRIPT } from './pythonAutoCoverScript';
import { PYTHON_TRACER_SCRIPT } from './pythonTracerScript';

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;

interface PyodideLike {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (name: string, value: unknown) => void;
    get: (name: string) => unknown;
  };
}

export interface BranchSpecPayload {
  id: string;
  srcType: string;
  srcStart: number;
  srcEnd: number;
  tgtStart: number;
  tgtEnd: number;
  tgtType: string;
  label: string;
  sibRetRanges: Array<[number, number]>;
}

type WorkerInboundMessage =
  | { type: 'init' }
  | {
      type: 'trace';
      id: number;
      code: string;
      entryCall?: string;
      maxSteps?: number;
      maxStdout?: number;
    }
  | {
      type: 'autocover';
      id: number;
      code: string;
      fnName: string;
      existingCalls: string[];
      branchSpecs: BranchSpecPayload[];
      maxCandidates?: number;
      maxSteps?: number;
    };

let pyodidePromise: Promise<PyodideLike> | null = null;

function post(msg: Record<string, unknown>): void {
  self.postMessage(msg);
}

async function ensurePyodide(): Promise<PyodideLike> {
  if (!pyodidePromise) {
    post({ type: 'status', status: 'loading' });
    pyodidePromise = (async () => {
      try {
        const mod = (await import(/* @vite-ignore */ PYODIDE_MODULE_URL)) as {
          loadPyodide: (opts: { indexURL: string }) => Promise<PyodideLike>;
        };
        const instance = await mod.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
        await instance.runPythonAsync(PYTHON_TRACER_SCRIPT);
        await instance.runPythonAsync(PYTHON_AUTOCOVER_SCRIPT);
        post({ type: 'status', status: 'ready' });
        return instance;
      } catch (err) {
        pyodidePromise = null;
        const message = err instanceof Error ? err.message : 'Failed to load Pyodide runtime.';
        post({ type: 'status', status: 'error', message });
        throw err;
      }
    })();
  }
  return pyodidePromise;
}

self.onmessage = async (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'init') {
    try {
      await ensurePyodide();
    } catch {
      // Status error already posted
    }
    return;
  }

  if (msg.type === 'trace') {
    let pyodide: PyodideLike;
    try {
      pyodide = await ensurePyodide();
    } catch (err) {
      post({
        type: 'result',
        id: msg.id,
        result: {
          steps: [],
          hitCounts: {},
          stdout: '',
          returnValue: null,
          error:
            err instanceof Error
              ? `Failed to load Pyodide runtime: ${err.message}`
              : 'Failed to load Pyodide runtime.',
          executionTimeMs: 0,
          truncated: false,
        },
      });
      return;
    }

    post({ type: 'started', id: msg.id });

    const startedAt = performance.now();
    try {
      pyodide.globals.set('_cc_code', msg.code);
      pyodide.globals.set('_cc_entry', msg.entryCall ?? '');
      pyodide.globals.set('_cc_max_steps', msg.maxSteps ?? 500);
      pyodide.globals.set('_cc_max_stdout', msg.maxStdout ?? 16000);

      const rawJson = await pyodide.runPythonAsync(
        'run_chartcode_trace(_cc_code, _cc_entry, _cc_max_steps, _cc_max_stdout)'
      );
      const elapsedMs = performance.now() - startedAt;
      const parsed = JSON.parse(String(rawJson)) as {
        steps: Array<{
          stepIndex: number;
          line: number;
          event: 'line' | 'call' | 'return';
          locals: Record<string, string>;
          stdoutDelta?: string | null;
        }>;
        hitCounts: Record<string, number>;
        stdout: string;
        returnValue?: string | null;
        error?: string | null;
        truncated?: boolean;
      };

      const hitCounts: Record<number, number> = {};
      for (const [k, v] of Object.entries(parsed.hitCounts ?? {})) {
        hitCounts[Number(k)] = Number(v);
      }

      post({
        type: 'result',
        id: msg.id,
        result: {
          steps: parsed.steps ?? [],
          hitCounts,
          stdout: parsed.stdout ?? '',
          returnValue: parsed.returnValue ?? null,
          error: parsed.error ?? null,
          executionTimeMs: Math.round(elapsedMs * 100) / 100,
          truncated: Boolean(parsed.truncated),
        },
      });
    } catch (err) {
      const elapsedMs = performance.now() - startedAt;
      post({
        type: 'result',
        id: msg.id,
        result: {
          steps: [],
          hitCounts: {},
          stdout: '',
          returnValue: null,
          error: err instanceof Error ? err.message : 'Python trace execution failed.',
          executionTimeMs: Math.round(elapsedMs * 100) / 100,
          truncated: false,
        },
      });
    }
    return;
  }

  if (msg.type === 'autocover') {
    let pyodide: PyodideLike;
    try {
      pyodide = await ensurePyodide();
    } catch (err) {
      post({
        type: 'autocover-result',
        id: msg.id,
        result: {
          keptCalls: [],
          candidatesTested: 0,
          beforeCovered: 0,
          afterCovered: 0,
          totalBranches: msg.branchSpecs.length,
          timedOut: false,
          error:
            err instanceof Error
              ? `Failed to load Pyodide runtime: ${err.message}`
              : 'Failed to load Pyodide runtime.',
          executionTimeMs: 0,
        },
      });
      return;
    }

    post({ type: 'started', id: msg.id });

    const startedAt = performance.now();
    try {
      pyodide.globals.set('_cc_ac_code', msg.code);
      pyodide.globals.set('_cc_ac_fn', msg.fnName);
      pyodide.globals.set('_cc_ac_existing', JSON.stringify(msg.existingCalls));
      pyodide.globals.set('_cc_ac_specs', JSON.stringify(msg.branchSpecs));
      pyodide.globals.set('_cc_ac_max_cands', msg.maxCandidates ?? 40);
      pyodide.globals.set('_cc_ac_max_steps', msg.maxSteps ?? 500);

      const rawJson = await pyodide.runPythonAsync(
        'run_chartcode_autocover(_cc_ac_code, _cc_ac_fn, json.loads(_cc_ac_existing), json.loads(_cc_ac_specs), _cc_ac_max_cands, _cc_ac_max_steps)'
      );
      const elapsedMs = performance.now() - startedAt;
      const parsed = JSON.parse(String(rawJson)) as {
        keptCalls: string[];
        candidatesTested: number;
        beforeCovered: number;
        afterCovered: number;
        totalBranches: number;
        error?: string | null;
      };

      post({
        type: 'autocover-result',
        id: msg.id,
        result: {
          keptCalls: parsed.keptCalls ?? [],
          candidatesTested: parsed.candidatesTested ?? 0,
          beforeCovered: parsed.beforeCovered ?? 0,
          afterCovered: parsed.afterCovered ?? 0,
          totalBranches: parsed.totalBranches ?? msg.branchSpecs.length,
          timedOut: false,
          error: parsed.error ?? null,
          executionTimeMs: Math.round(elapsedMs * 100) / 100,
        },
      });
    } catch (err) {
      const elapsedMs = performance.now() - startedAt;
      post({
        type: 'autocover-result',
        id: msg.id,
        result: {
          keptCalls: [],
          candidatesTested: 0,
          beforeCovered: 0,
          afterCovered: 0,
          totalBranches: msg.branchSpecs.length,
          timedOut: false,
          error: err instanceof Error ? err.message : 'Auto-cover execution failed.',
          executionTimeMs: Math.round(elapsedMs * 100) / 100,
        },
      });
    }
  }
};
