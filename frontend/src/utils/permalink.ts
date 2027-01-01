import LZString from 'lz-string';
import type { SupportedLanguage } from '../types/chart';

export interface SharePayload {
  language: SupportedLanguage;
  code: string;
}

const VALID_LANGUAGES: ReadonlySet<string> = new Set([
  'python',
  'javascript',
  'java',
  'cpp',
]);

export function encodeShareHash(payload: SharePayload): string {
  const json = JSON.stringify(payload);
  const compressed = LZString.compressToEncodedURIComponent(json);
  return `#share=${compressed}`;
}

export function decodeShareHash(hash: string): SharePayload | null {
  if (!hash || !hash.startsWith('#share=')) {
    return null;
  }
  const encoded = hash.slice('#share='.length);
  if (!encoded) return null;

  try {
    const raw = LZString.decompressFromEncodedURIComponent(encoded);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SharePayload>;
    if (
      typeof parsed.code === 'string' &&
      typeof parsed.language === 'string' &&
      VALID_LANGUAGES.has(parsed.language)
    ) {
      return {
        language: parsed.language as SupportedLanguage,
        code: parsed.code,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function toGitHubRawUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

    if (url.hostname === 'raw.githubusercontent.com') {
      return url.toString();
    }

    if (url.hostname === 'github.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      // /owner/repo/blob/branch/path/to/file.py
      if (parts.length >= 5 && parts[2] === 'blob') {
        const owner = parts[0];
        const repo = parts[1];
        const rest = parts.slice(3).join('/');
        return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function detectLanguageFromUrl(url: string): SupportedLanguage | null {
  const lower = url.toLowerCase().split('?')[0];
  if (lower.endsWith('.py')) return 'python';
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx')
  ) {
    return 'javascript';
  }
  if (lower.endsWith('.java')) return 'java';
  if (
    lower.endsWith('.cpp') ||
    lower.endsWith('.cc') ||
    lower.endsWith('.cxx') ||
    lower.endsWith('.hpp') ||
    lower.endsWith('.h') ||
    lower.endsWith('.c')
  ) {
    return 'cpp';
  }
  return null;
}
