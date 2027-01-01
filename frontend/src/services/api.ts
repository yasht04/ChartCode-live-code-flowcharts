import type {
  ParseResponse,
  SupportedLanguage,
  TraceResponse,
  ViewMode,
} from '../types/chart';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export async function parseCode(
  code: string,
  language: SupportedLanguage,
  options?: {
    functionName?: string | null;
    viewMode?: ViewMode;
    signal?: AbortSignal;
  }
): Promise<ParseResponse> {
  const response = await fetch(`${API_BASE}/api/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      language,
      functionName: options?.functionName ?? undefined,
      viewMode: options?.viewMode ?? 'cfg',
    }),
    signal: options?.signal,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Parse request failed (${response.status}): ${text || response.statusText}`);
  }

  return response.json() as Promise<ParseResponse>;
}

export async function traceCode(
  code: string,
  entryCall?: string,
  signal?: AbortSignal
): Promise<TraceResponse> {
  const response = await fetch(`${API_BASE}/api/trace`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      language: 'python',
      entryCall: entryCall?.trim() || undefined,
    }),
    signal,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Trace request failed (${response.status}): ${text || response.statusText}`);
  }

  return response.json() as Promise<TraceResponse>;
}
