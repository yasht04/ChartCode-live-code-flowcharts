import { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CoverageSummary, MissedBranch } from '../utils/coverage';

interface CoveragePanelProps {
  testCalls: string[];
  callErrors: Record<number, string>;
  coverage: CoverageSummary | null;
  isRunning: boolean;
  isAutoCovering: boolean;
  autoCoverSummary: string | null;
  onAddCall: (callExpr: string) => void;
  onRemoveCall: (index: number) => void;
  onRunCoverage: () => void;
  onAutoCover: () => void;
  onSelectMissedBranch: (branch: MissedBranch) => void;
  onClose: () => void;
}

export function CoveragePanel({
  testCalls,
  callErrors,
  coverage,
  isRunning,
  isAutoCovering,
  autoCoverSummary,
  onAddCall,
  onRemoveCall,
  onRunCoverage,
  onAutoCover,
  onSelectMissedBranch,
  onClose,
}: CoveragePanelProps) {
  const [draftCall, setDraftCall] = useState('');

  const pct = coverage?.percentage ?? 0;
  const isFullCoverage =
    coverage !== null && coverage.totalBranches > 0 && coverage.coveredBranches >= coverage.totalBranches;

  const badgeColor =
    coverage === null
      ? 'var(--text-secondary)'
      : pct === 100
      ? 'var(--sem-success)'
      : pct >= 60
      ? 'var(--sem-warning)'
      : 'var(--sem-error)';

  const handleAdd = () => {
    const trimmed = draftCall.trim();
    if (!trimmed) return;
    onAddCall(trimmed);
    setDraftCall('');
  };

  return (
    <div
      className="shrink-0 border-b px-2.5 py-2 flex flex-col gap-2 z-10 ide-transition"
      style={{
        background: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Top Row: Title, Badge, Run, Auto-Cover, Close */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-[10.5px] font-cmd font-semibold uppercase tracking-wide"
            style={{ color: 'var(--accent)' }}
          >
            COVERAGE
          </span>

          {coverage ? (
            <span
              className="inline-flex items-center gap-1.5 px-2 h-[22px] border font-cmd text-[11px] font-semibold tabular-nums"
              style={{
                borderRadius: 'var(--radius-1)',
                borderColor: badgeColor,
                color: badgeColor,
              }}
            >
              <span>{coverage.percentage}%</span>
              <span style={{ color: 'var(--text-muted)' }}>
                ({coverage.coveredBranches}/{coverage.totalBranches} branches)
              </span>
            </span>
          ) : (
            <span className="text-[11px] font-cmd" style={{ color: 'var(--text-muted)' }}>
              Run to measure branch coverage
            </span>
          )}

          {autoCoverSummary && (
            <span
              className="hidden md:inline text-[11px] font-cmd"
              style={{ color: 'var(--sem-success)' }}
            >
              {autoCoverSummary}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRunCoverage}
            disabled={isRunning || isAutoCovering || testCalls.length === 0}
            className="ide-btn ide-btn-primary"
          >
            {isRunning ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Play className="w-3 h-3 fill-current" />
            )}
            <span>{isRunning ? 'Running...' : 'Run All'}</span>
          </button>

          <button
            type="button"
            onClick={onAutoCover}
            disabled={isRunning || isAutoCovering || isFullCoverage}
            title={
              isFullCoverage
                ? 'All branches are already covered'
                : 'Generate literal inputs to cover missed branches (checks branch execution, not return-value correctness)'
            }
            className="ide-btn"
            style={
              !isFullCoverage
                ? {
                    borderColor: 'var(--sem-purple)',
                    color: 'var(--sem-purple)',
                  }
                : undefined
            }
          >
            {isAutoCovering ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>{isAutoCovering ? 'Generating...' : 'Auto-Cover Missed Branches'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close coverage panel"
            className="ide-btn ide-btn-icon"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Body Grid: Test Calls + Missed Branches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        {/* Test Calls List */}
        <div
          className="p-2 border flex flex-col gap-1.5 max-h-28 overflow-auto"
          style={{
            background: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            borderRadius: 'var(--radius-2)',
          }}
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draftCall}
              onChange={(e) => setDraftCall(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAdd();
              }}
              placeholder="Add test call, e.g. binary_search([1,3,5], 9)"
              className="ide-input font-cmd flex-1 min-w-0"
            />
            <button
              type="button"
              onClick={handleAdd}
              className="ide-btn ide-btn-icon shrink-0"
              title="Add test call"
              aria-label="Add test call"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-col gap-1">
            {testCalls.map((call, idx) => (
              <div
                key={`${call}-${idx}`}
                className="flex items-center justify-between gap-2 px-2 py-0.5 border font-cmd text-[11px]"
                style={{
                  background: 'var(--bg-elevated)',
                  borderColor: callErrors[idx] ? 'var(--sem-error-border)' : 'var(--border-subtle)',
                  borderRadius: 'var(--radius-1)',
                }}
              >
                <span className="truncate" style={{ color: 'var(--text-primary)' }} title={callErrors[idx] || call}>
                  {call}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveCall(idx)}
                  className="p-0.5 shrink-0 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                  title="Remove call"
                  aria-label={`Remove ${call}`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Missed Branches List */}
        <div
          className="p-2 border flex flex-col gap-1 max-h-28 overflow-auto font-cmd"
          style={{
            background: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            borderRadius: 'var(--radius-2)',
          }}
        >
          {!coverage ? (
            <span className="text-[11px] px-1" style={{ color: 'var(--text-muted)' }}>
              Click Run All to inspect covered and missed branches.
            </span>
          ) : coverage.missedBranches.length === 0 ? (
            <div
              className="flex items-center gap-1.5 text-[11px] px-1"
              style={{ color: 'var(--sem-success)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>100% branch coverage ({coverage.coveredBranches}/{coverage.totalBranches} branches hit).</span>
            </div>
          ) : (
            coverage.missedBranches.map((mb) => (
              <button
                key={mb.edgeId}
                type="button"
                onClick={() => onSelectMissedBranch(mb)}
                className="w-full text-left px-2 py-1 border text-[11px] cursor-pointer ide-transition hover:opacity-90"
                style={{
                  background: 'var(--sem-error-bg)',
                  borderColor: 'var(--sem-error-border)',
                  borderRadius: 'var(--radius-1)',
                  color: 'var(--sem-error)',
                }}
              >
                {mb.description}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
