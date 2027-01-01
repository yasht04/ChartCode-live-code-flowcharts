import {
  Flame,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';

interface TraceControlsProps {
  entryCall: string;
  onEntryCallChange: (val: string) => void;
  onRunTrace: () => void;
  isTracing: boolean;
  hasTrace: boolean;
  stepCount: number;
  currentStepIndex: number;
  isPlaying: boolean;
  speed: number;
  heatmapEnabled: boolean;
  onTogglePlay: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onReset: () => void;
  onScrub: (index: number) => void;
  onSpeedChange: (speed: number) => void;
  onToggleHeatmap: () => void;
  onClose: () => void;
}

export function TraceControls({
  entryCall,
  onEntryCallChange,
  onRunTrace,
  isTracing,
  hasTrace,
  stepCount,
  currentStepIndex,
  isPlaying,
  speed,
  heatmapEnabled,
  onTogglePlay,
  onStepBack,
  onStepForward,
  onReset,
  onScrub,
  onSpeedChange,
  onToggleHeatmap,
  onClose,
}: TraceControlsProps) {
  return (
    <div
      className="shrink-0 border-b px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 z-10 ide-transition"
      style={{
        background: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Entry call + Run */}
      <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-lg">
        <span
          className="text-[10.5px] font-cmd font-semibold uppercase tracking-wide shrink-0"
          style={{ color: 'var(--sem-success)' }}
        >
          TRACE
        </span>
        <input
          type="text"
          value={entryCall}
          onChange={(e) => onEntryCallChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onRunTrace();
          }}
          placeholder="Call expression, e.g. binary_search([1,3,5,7,9], 7)"
          className="ide-input font-cmd flex-1 min-w-[160px]"
        />
        <button
          type="button"
          onClick={onRunTrace}
          disabled={isTracing}
          className="ide-btn ide-btn-primary shrink-0"
        >
          {isTracing ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Play className="w-3 h-3 fill-current" />
          )}
          <span>{isTracing ? 'Running' : 'Run'}</span>
        </button>
      </div>

      {/* Playback controls */}
      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={onReset}
          disabled={!hasTrace}
          title="Reset trace"
          className="ide-btn ide-btn-icon"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={onStepBack}
          disabled={!hasTrace || currentStepIndex <= 0}
          title="Step back"
          className="ide-btn ide-btn-icon"
        >
          <SkipBack className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={!hasTrace}
          title={isPlaying ? 'Pause' : 'Play'}
          className="ide-btn"
          style={
            hasTrace
              ? {
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }
              : undefined
          }
        >
          {isPlaying ? (
            <Pause className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3 fill-current" />
          )}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          onClick={onStepForward}
          disabled={!hasTrace || currentStepIndex >= stepCount - 1}
          title="Step forward"
          className="ide-btn ide-btn-icon"
        >
          <SkipForward className="w-3 h-3" />
        </button>

        {hasTrace && stepCount > 0 && (
          <div className="flex items-center gap-1.5 px-1.5">
            <input
              type="range"
              min={0}
              max={Math.max(0, stepCount - 1)}
              value={currentStepIndex}
              onChange={(e) => onScrub(Number(e.target.value))}
              aria-label="Trace timeline scrubber"
              style={{ accentColor: 'var(--accent)' }}
              className="w-24 sm:w-32 cursor-pointer"
            />
            <span
              className="text-[11px] font-cmd tabular-nums whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              {currentStepIndex + 1}/{stepCount}
            </span>
          </div>
        )}

        <select
          value={speed}
          onChange={(e) => onSpeedChange(Number(e.target.value))}
          aria-label="Playback speed"
          className="ide-select font-cmd tabular-nums cursor-pointer"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={2}>2x</option>
        </select>

        <button
          type="button"
          onClick={onToggleHeatmap}
          disabled={!hasTrace}
          title="Toggle execution heatmap"
          className="ide-btn"
          style={
            heatmapEnabled
              ? {
                  background: 'var(--sem-warning-bg)',
                  borderColor: 'var(--sem-warning)',
                  color: 'var(--sem-warning)',
                }
              : undefined
          }
        >
          <Flame className="w-3 h-3" />
          <span className="hidden sm:inline">Heatmap</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          title="Close trace bar"
          className="ide-btn ide-btn-icon"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
