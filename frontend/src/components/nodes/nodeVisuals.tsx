import { Handle, Position } from '@xyflow/react';
import type { ChartNodeData } from '../../types/chart';

export function getHeatStyle(ratio: number): {
  bg: string;
  border: string;
  badgeBg: string;
} {
  if (ratio >= 0.75) {
    return {
      bg: 'var(--sem-error-bg)',
      border: 'var(--sem-error)',
      badgeBg: 'var(--sem-error)',
    };
  }
  if (ratio >= 0.4) {
    return {
      bg: 'var(--sem-warning-bg)',
      border: 'var(--sem-warning)',
      badgeBg: 'var(--sem-warning)',
    };
  }
  return {
    bg: 'var(--sem-info-bg)',
    border: 'var(--sem-info)',
    badgeBg: 'var(--sem-info)',
  };
}

export function getNodeBorderOverride(
  data: ChartNodeData,
  isSelected: boolean,
  defaultBorder: string
): { borderColor: string; outline?: string; borderStyle?: string; opacity?: number } {
  if (data.isActiveTrace) {
    return {
      borderColor: 'var(--sem-success)',
      outline: '2px solid var(--sem-success)',
    };
  }
  if (data.diffStatus === 'added') {
    return {
      borderColor: 'var(--sem-success)',
      outline: '1.5px solid var(--sem-success)',
    };
  }
  if (data.diffStatus === 'modified') {
    return {
      borderColor: 'var(--sem-warning)',
      outline: '1.5px solid var(--sem-warning)',
    };
  }
  if (data.diffStatus === 'removed') {
    return {
      borderColor: 'var(--sem-error)',
      borderStyle: 'dashed',
      opacity: 0.55,
    };
  }
  if (data.isInfiniteLoop) {
    return {
      borderColor: 'var(--sem-error)',
      outline: '1.5px solid var(--sem-error)',
    };
  }
  if (isSelected) {
    return {
      borderColor: 'var(--accent)',
      outline: '2px solid var(--accent)',
    };
  }
  if (data.isUnreachable) {
    return {
      borderColor: 'var(--sem-warning)',
      borderStyle: 'dashed',
      opacity: 0.62,
    };
  }
  return { borderColor: defaultBorder };
}

export function NodeBadges({ data }: { data: ChartNodeData }) {
  const showHeat = Boolean(data.heatmapEnabled && (data.hitCount ?? 0) > 0);
  const heat = showHeat ? getHeatStyle(data.heatRatio ?? 0) : null;

  return (
    <>
      {showHeat && heat && (
        <span
          title={`Executed ${data.hitCount} time${data.hitCount === 1 ? '' : 's'}`}
          className="absolute -top-2 -right-1.5 z-30 px-1.5 py-[1px] font-cmd text-[9.5px] font-semibold text-white tabular-nums"
          style={{ background: heat.badgeBg, borderRadius: 'var(--radius-1)' }}
        >
          x{data.hitCount}
        </span>
      )}
      {data.isInfiniteLoop && (
        <span
          title="Potential infinite loop: no reachable exit"
          className="absolute -top-2 left-1.5 z-30 px-1.5 py-[1px] font-cmd text-[9px] font-semibold text-white"
          style={{ background: 'var(--sem-error)', borderRadius: 'var(--radius-1)' }}
        >
          INF
        </span>
      )}
      {!data.isInfiniteLoop && data.isUnreachable && (
        <span
          title="Unreachable / dead code"
          className="absolute -top-2 left-1.5 z-30 px-1.5 py-[1px] font-cmd text-[9px] font-semibold text-white"
          style={{ background: 'var(--sem-warning)', borderRadius: 'var(--radius-1)' }}
        >
          DEAD
        </span>
      )}
      {data.diffStatus === 'added' && (
        <span
          className="absolute -bottom-2 right-1.5 z-30 px-1.5 py-[1px] font-cmd text-[8.5px] font-semibold text-white"
          style={{ background: 'var(--sem-success)', borderRadius: 'var(--radius-1)' }}
        >
          +ADD
        </span>
      )}
      {data.diffStatus === 'modified' && (
        <span
          className="absolute -bottom-2 right-1.5 z-30 px-1.5 py-[1px] font-cmd text-[8.5px] font-semibold text-white"
          style={{ background: 'var(--sem-warning)', borderRadius: 'var(--radius-1)' }}
        >
          ~MOD
        </span>
      )}
      {data.diffStatus === 'removed' && (
        <span
          className="absolute -bottom-2 right-1.5 z-30 px-1.5 py-[1px] font-cmd text-[8.5px] font-semibold text-white"
          style={{ background: 'var(--sem-error)', borderRadius: 'var(--radius-1)' }}
        >
          -REM
        </span>
      )}
    </>
  );
}

export function FlowHandles({
  direction = 'TB',
  color = 'var(--text-secondary)',
  showLoopDot = false,
}: {
  direction?: 'TB' | 'LR';
  color?: string;
  showLoopDot?: boolean;
}) {
  const isLR = direction === 'LR';
  return (
    <>
      <Handle
        type="target"
        position={isLR ? Position.Left : Position.Top}
        style={{ background: color, borderColor: 'var(--bg-canvas)' }}
        className="!w-1.5 !h-1.5 !opacity-0 group-hover:!opacity-100"
      />
      <Handle
        type="source"
        position={isLR ? Position.Right : Position.Bottom}
        style={{ background: color, borderColor: 'var(--bg-canvas)' }}
        className="!w-1.5 !h-1.5 !opacity-0 group-hover:!opacity-100"
      />
      <Handle
        id="loop-in"
        type="target"
        position={isLR ? Position.Top : Position.Right}
        style={{ background: 'var(--sem-info)', borderColor: 'var(--bg-canvas)' }}
        className={showLoopDot ? '!w-2 !h-2' : '!w-1.5 !h-1.5 !opacity-0'}
      />
      <Handle
        id="loop-out"
        type="source"
        position={isLR ? Position.Top : Position.Right}
        style={{ background: 'var(--sem-info)', borderColor: 'var(--bg-canvas)' }}
        className="!w-1.5 !h-1.5 !opacity-0"
      />
    </>
  );
}
