import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, WifiOff } from 'lucide-react';
import { LANGUAGE_META } from '../data/examples';
import type { PyodideStatus } from '../services/pyodideTracer';
import type { ParseMetrics, SupportedLanguage } from '../types/chart';

export type ThemeMode = 'dark' | 'light';

interface StatusBarProps {
  cursorPos: { line: number; col: number };
  language: SupportedLanguage;
  metrics: ParseMetrics;
  hasSyntaxError: boolean;
  isOffline: boolean;
  isParsing: boolean;
  viewMode: 'cfg' | 'callgraph';
  pyodideStatus: PyodideStatus;
  pyodideMessage?: string;
}

export function StatusBar({
  cursorPos,
  language,
  metrics,
  hasSyntaxError,
  isOffline,
  isParsing,
  viewMode,
  pyodideStatus,
  pyodideMessage,
}: StatusBarProps) {
  return (
    <footer
      className="h-[26px] shrink-0 px-3 flex items-center justify-between gap-4 border-t text-[11px] font-cmd tabular-nums select-none ide-transition"
      style={{
        background: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-secondary)',
      }}
    >
      {/* Left: Connection / Sync status + Pyodide runtime indicator */}
      <div className="flex items-center gap-3 min-w-0">
        {isOffline ? (
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--sem-error)' }}>
            <WifiOff className="w-3 h-3" />
            Offline
          </span>
        ) : hasSyntaxError ? (
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--sem-warning)' }}>
            <AlertTriangle className="w-3 h-3" />
            Syntax incomplete
          </span>
        ) : (
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--sem-success)' }}>
            <CheckCircle2 className="w-3 h-3" />
            {isParsing ? 'Syncing...' : 'Synced'}
          </span>
        )}
        <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
          |
        </span>
        <span className="hidden sm:inline truncate">
          View:{' '}
          <strong style={{ color: 'var(--text-primary)' }}>
            {viewMode === 'callgraph' ? 'Call Graph' : 'CFG'}
          </strong>
        </span>

        {pyodideStatus !== 'idle' && (
          <>
            <span className="hidden md:inline" style={{ color: 'var(--text-muted)' }}>
              |
            </span>
            {pyodideStatus === 'loading' ? (
              <span
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
                style={{ color: 'var(--sem-info)' }}
                title="Downloading and initializing Pyodide WebAssembly Python runtime"
              >
                <Loader2 className="w-3 h-3 animate-spin" />
                Loading Python runtime...
              </span>
            ) : pyodideStatus === 'ready' ? (
              <span
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
                style={{ color: 'var(--sem-success)' }}
                title="Pyodide client-side Python runtime is loaded and ready"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ background: 'var(--sem-success)' }}
                />
                Pyodide ready
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 whitespace-nowrap"
                style={{ color: 'var(--sem-error)' }}
                title={pyodideMessage ?? 'Pyodide failed to initialize'}
              >
                <AlertCircle className="w-3 h-3" />
                Pyodide error
              </span>
            )}
          </>
        )}
      </div>

      {/* Right: Cursor, Language, Parse time, Complexity */}
      <div className="flex items-center gap-3 shrink-0">
        <span>
          Ln {cursorPos.line}, Col {cursorPos.col}
        </span>
        <span style={{ color: 'var(--text-muted)' }}>|</span>
        <span style={{ color: 'var(--text-primary)' }}>{LANGUAGE_META[language].label}</span>
        <span className="hidden md:inline" style={{ color: 'var(--text-muted)' }}>
          |
        </span>
        <span className="hidden md:inline">
          Parse: <span style={{ color: 'var(--text-primary)' }}>{metrics.parseTimeMs.toFixed(1)} ms</span>
        </span>
        <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
          |
        </span>
        <span className="hidden sm:inline">
          CC: <span style={{ color: 'var(--text-primary)' }}>{metrics.cyclomaticComplexity}</span>
        </span>
        <span className="hidden lg:inline">
          Nodes: <span style={{ color: 'var(--text-primary)' }}>{metrics.nodeCount}</span>
        </span>
      </div>
    </footer>
  );
}
