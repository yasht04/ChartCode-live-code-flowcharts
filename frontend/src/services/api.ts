import type {
  ParseResponse,
  SupportedLanguage,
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
