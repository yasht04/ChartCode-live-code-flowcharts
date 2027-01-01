import {
  ArrowDownUp,
  ArrowLeftRight,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Command,
  Copy,
  Download,
  GitBranch,
  GitCompare,
  Github,
  Loader2,
  Moon,
  Network,
  Play,
  Share2,
  Sun,
  Workflow,
} from 'lucide-react';
import type {
  LayoutDirection,
  MaintainabilityGrade,
  ParseMetrics,
  ViewMode,
} from '../types/chart';
import type { ThemeMode } from './StatusBar';

export type ActionFeedback = 'idle' | 'loading' | 'done';

interface TopBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  metrics: ParseMetrics;
  hasGraph: boolean;
  viewMode: ViewMode;
  direction: LayoutDirection;
  isPython: boolean;
  traceMode: boolean;
  coverageMode: boolean;
  hasSnapshot: boolean;
  diffMode: boolean;
  pngState: ActionFeedback;
  svgState: ActionFeedback;
  mermaidState: ActionFeedback;
  shareState: ActionFeedback;
  onViewModeChange: (mode: ViewMode) => void;
  onToggleDirection: () => void;
  onToggleTraceMode: () => void;
  onToggleCoverageMode: () => void;
  onPinSnapshot: () => void;
  onToggleDiffMode: () => void;
  onOpenPalette: () => void;
  onOpenGitHubImport: () => void;
  onShare: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onCopyMermaid: () => void;
}

function getGradeColor(grade: MaintainabilityGrade): string {
  switch (grade) {
    case 'A':
      return 'var(--sem-success)';
    case 'B':
      return 'var(--sem-info)';
    case 'C':
    case 'D':
      return 'var(--sem-warning)';
    case 'F':
      return 'var(--sem-error)';
  }
}

function ActionIcon({
  state,
  idle,
}: {
  state: ActionFeedback;
  idle: React.ReactNode;
}) {
  if (state === 'loading') return <Loader2 className="w-3.5 h-3.5 animate-spin" />;
  if (state === 'done') return <Check className="w-3.5 h-3.5" style={{ color: 'var(--sem-success)' }} />;
  return <>{idle}</>;
}

export function TopBar({
  theme,
  onToggleTheme,
  metrics,
  hasGraph,
  viewMode,
  direction,
  isPython,
  traceMode,
  coverageMode,
  hasSnapshot,
  diffMode,
  pngState,
  svgState,
  mermaidState,
  shareState,
  onViewModeChange,
  onToggleDirection,
  onToggleTraceMode,
  onToggleCoverageMode,
  onPinSnapshot,
  onToggleDiffMode,
  onOpenPalette,
  onOpenGitHubImport,
  onShare,
  onExportPng,
  onExportSvg,
  onCopyMermaid,
}: TopBarProps) {
  const gradeColor = getGradeColor(metrics.maintainabilityGrade);

  return (
    <header
      className="h-[42px] shrink-0 px-2.5 flex items-center justify-between gap-2 border-b z-20 overflow-x-auto ide-transition"
      style={{
        background: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: Brand */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="w-6 h-6 flex items-center justify-center shrink-0"
          style={{
            background: 'var(--accent)',
            borderRadius: 'var(--radius-1)',
            color: '#ffffff',
          }}
        >
          <Workflow className="w-3.5 h-3.5" />
        </div>
        <span
          className="text-[13.5px] font-semibold tracking-tight"
          style={{ color: 'var(--text-primary)' }}
        >
          Chart<span style={{ color: 'var(--accent)' }}>Code</span>
        </span>
        <span
          className="hidden md:inline-flex items-center px-1.5 h-[18px] text-[10px] font-cmd font-semibold border tabular-nums"
          title={`Maintainability Grade ${metrics.maintainabilityGrade} | Cognitive ${metrics.cognitiveComplexity} | Max nesting ${metrics.maxNestingDepth}`}
          style={{
            borderRadius: 'var(--radius-1)',
            borderColor: gradeColor,
            color: gradeColor,
          }}
        >
          {metrics.maintainabilityGrade}
        </span>
      </div>

      {/* Center: Primary IDE Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* CFG / Calls segmented control */}
        <div
          className="inline-flex items-center p-[2px] border"
          style={{
            background: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            borderRadius: 'var(--radius-1)',
          }}
        >
          <button
            type="button"
            onClick={() => onViewModeChange('cfg')}
            title="Control-Flow Graph view"
            style={{
              borderRadius: '3px',
              background: viewMode === 'cfg' ? 'var(--bg-elevated)' : 'transparent',
              color: viewMode === 'cfg' ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderColor: viewMode === 'cfg' ? 'var(--border-subtle)' : 'transparent',
            }}
            className="h-[20px] px-2 text-[11px] font-medium border cursor-pointer ide-transition"
          >
            CFG
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('callgraph')}
            title="File-level Call Graph view"
            style={{
              borderRadius: '3px',
              background: viewMode === 'callgraph' ? 'var(--bg-elevated)' : 'transparent',
              color: viewMode === 'callgraph' ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderColor: viewMode === 'callgraph' ? 'var(--border-subtle)' : 'transparent',
            }}
            className="inline-flex items-center gap-1 h-[20px] px-2 text-[11px] font-medium border cursor-pointer ide-transition"
          >
            <Network className="w-3 h-3" />
            Calls
          </button>
        </div>

        {/* TB / LR direction */}
        <button
          type="button"
          onClick={onToggleDirection}
          title={`Layout direction: ${direction === 'TB' ? 'Top to Bottom' : 'Left to Right'}`}
          className="ide-btn font-cmd"
        >
          {direction === 'TB' ? (
            <ArrowDownUp className="w-3 h-3" style={{ color: 'var(--sem-info)' }} />
          ) : (
            <ArrowLeftRight className="w-3 h-3" style={{ color: 'var(--sem-info)' }} />
          )}
          <span>{direction}</span>
        </button>

        {/* Trace toggle */}
        <button
          type="button"
          onClick={onToggleTraceMode}
          disabled={!isPython}
          title={isPython ? 'Toggle client-side Python tracer (Pyodide)' : 'Tracing available for Python'}
          className="ide-btn"
          style={
            traceMode
              ? {
                  background: 'var(--sem-success-bg)',
                  borderColor: 'var(--sem-success)',
                  color: 'var(--sem-success)',
                }
              : undefined
          }
        >
          <Play
            className="w-3 h-3"
            style={{ color: isPython ? 'var(--sem-success)' : undefined }}
          />
          <span className="hidden sm:inline">Trace</span>
        </button>

        {/* Branch Coverage toggle */}
        <button
          type="button"
          onClick={onToggleCoverageMode}
          disabled={!isPython}
          title={
            isPython
              ? 'Toggle branch coverage and auto-cover panel'
              : 'Branch coverage available for Python'
          }
          className="ide-btn"
          style={
            coverageMode
              ? {
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }
              : undefined
          }
        >
          <GitBranch
            className="w-3 h-3"
            style={{ color: isPython ? 'var(--accent)' : undefined }}
          />
          <span className="hidden sm:inline">Coverage</span>
        </button>

        {/* Pin Snapshot & Diff */}
        <button
          type="button"
          onClick={onPinSnapshot}
          disabled={!hasGraph}
          title={hasSnapshot ? 'Snapshot pinned: click to update baseline' : 'Pin current graph as diff baseline'}
          className="ide-btn"
          style={
            hasSnapshot
              ? {
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }
              : undefined
          }
        >
          {hasSnapshot ? (
            <BookmarkCheck className="w-3.5 h-3.5" />
          ) : (
            <BookmarkPlus className="w-3.5 h-3.5" />
          )}
          <span className="hidden xl:inline">{hasSnapshot ? 'Pinned' : 'Pin'}</span>
        </button>

        {hasSnapshot && (
          <button
            type="button"
            onClick={onToggleDiffMode}
            title="Compare current graph with pinned snapshot"
            className="ide-btn"
            style={
              diffMode
                ? {
                    background: 'var(--sem-warning-bg)',
                    borderColor: 'var(--sem-warning)',
                    color: 'var(--sem-warning)',
                  }
                : undefined
            }
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Diff</span>
          </button>
        )}
      </div>

      {/* Right: Utility, Theme, Exports */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onOpenPalette}
          title="Command Palette (Ctrl+K)"
          className="ide-btn ide-btn-icon"
          aria-label="Open Command Palette"
        >
          <Command className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenGitHubImport}
          title="Import from GitHub URL"
          className="ide-btn ide-btn-icon"
          aria-label="Import from GitHub URL"
        >
          <Github className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onShare}
          title="Copy shareable permalink"
          className="ide-btn ide-btn-icon"
          aria-label="Share permalink"
        >
          <ActionIcon state={shareState} idle={<Share2 className="w-3.5 h-3.5" />} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
          className="ide-btn ide-btn-icon"
          aria-label={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5" style={{ color: 'var(--sem-warning)' }} />
          ) : (
            <Moon className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          )}
        </button>

        <span
          className="w-[1px] h-4 mx-0.5 shrink-0"
          style={{ background: 'var(--border-subtle)' }}
        />

        <button
          type="button"
          onClick={onExportPng}
          disabled={!hasGraph || pngState === 'loading'}
          className="ide-btn"
          title="Export PNG"
        >
          <ActionIcon state={pngState} idle={<Download className="w-3 h-3" />} />
          <span>PNG</span>
        </button>

        <button
          type="button"
          onClick={onExportSvg}
          disabled={!hasGraph || svgState === 'loading'}
          className="ide-btn"
          title="Export SVG"
        >
          <ActionIcon state={svgState} idle={<Download className="w-3 h-3" />} />
          <span>SVG</span>
        </button>

        <button
          type="button"
          onClick={onCopyMermaid}
          disabled={!hasGraph}
          className="ide-btn ide-btn-primary"
          title="Copy Mermaid.js syntax"
        >
          <ActionIcon state={mermaidState} idle={<Copy className="w-3 h-3" />} />
          <span className="hidden lg:inline">Mermaid</span>
        </button>
      </div>
    </header>
  );
}
