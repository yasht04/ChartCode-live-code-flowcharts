import { useState } from 'react';
import { Github, Loader2, X } from 'lucide-react';
import type { SupportedLanguage } from '../types/chart';
import { detectLanguageFromUrl, toGitHubRawUrl } from '../utils/permalink';

interface GitHubImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (code: string, language?: SupportedLanguage) => void;
}

export function GitHubImportModal({ isOpen, onClose, onImport }: GitHubImportModalProps) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const rawUrl = toGitHubRawUrl(url);
    if (!rawUrl) {
      setError('Enter a valid github.com/.../blob/... or raw.githubusercontent.com URL.');
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch(rawUrl);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
      }
      const text = await resp.text();
      if (new Blob([text]).size > 50 * 1024) {
        throw new Error('File exceeds the 50 KB maximum payload size.');
      }
      const detected = detectLanguageFromUrl(rawUrl) ?? undefined;
      onImport(text, detected);
      setUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch file from GitHub.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'var(--bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border overflow-hidden ide-popover"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-3)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-2.5 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Github className="w-4 h-4" style={{ color: 'var(--text-primary)' }} />
            <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Import from GitHub URL
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-0.5 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-3">
          <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Paste a public <code style={{ color: 'var(--accent)' }}>github.com/.../blob/...</code> or{' '}
            <code style={{ color: 'var(--accent)' }}>raw.githubusercontent.com</code> URL. Language is
            auto-detected from the file extension.
          </p>

          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://github.com/user/repo/blob/main/algo.py"
            required
            className="ide-input font-cmd w-full h-8"
          />

          {error && (
            <div
              className="text-[11.5px] font-cmd border px-2.5 py-1.5"
              style={{
                borderRadius: 'var(--radius-1)',
                background: 'var(--sem-error-bg)',
                borderColor: 'var(--sem-error-border)',
                color: 'var(--sem-error)',
              }}
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 mt-1">
            <button type="button" onClick={onClose} className="ide-btn">
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="ide-btn ide-btn-primary"
            >
              {loading && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{loading ? 'Fetching...' : 'Import'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
