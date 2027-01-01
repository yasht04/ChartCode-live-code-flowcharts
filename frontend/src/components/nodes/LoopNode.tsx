import type { Node, NodeProps } from '@xyflow/react';
import { Repeat } from 'lucide-react';
import type { ChartNodeData } from '../../types/chart';
import {
  FlowHandles,
  getHeatStyle,
  getNodeBorderOverride,
  NodeBadges,
} from './nodeVisuals';

export function LoopNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
  const active = Boolean(selected || data.isSelected);
  const heat =
    data.heatmapEnabled && (data.hitCount ?? 0) > 0
      ? getHeatStyle(data.heatRatio ?? 0)
      : null;

  const borderOverride = getNodeBorderOverride(
    data,
    active,
    heat?.border ?? 'var(--sem-info-border)'
  );

  return (
    <div
      title={`Lines ${data.startLine}-${data.endLine} (click to highlight)`}
      style={{
        background: heat ? heat.bg : 'var(--sem-info-bg)',
        borderColor: borderOverride.borderColor,
        borderStyle: borderOverride.borderStyle ?? 'solid',
        outline: borderOverride.outline,
        outlineOffset: borderOverride.outline ? '2px' : undefined,
        opacity: borderOverride.opacity,
        borderRadius: 'var(--radius-2)',
        color: 'var(--text-primary)',
      }}
      className="group relative flex items-center justify-center gap-2 px-3 w-full h-full border cursor-pointer select-none ide-transition"
    >
      <FlowHandles direction={data.direction} color="var(--sem-info)" showLoopDot />
      <NodeBadges data={data} />
      <div
        className="w-5 h-5 flex items-center justify-center shrink-0"
        style={{ background: 'var(--sem-info-bg)', borderRadius: 'var(--radius-1)', color: 'var(--sem-info)' }}
      >
        <Repeat className="w-3 h-3" />
      </div>
      <div className="flex flex-col items-start justify-center min-w-0 overflow-hidden">
        <span
          className={`font-code text-[11px] font-semibold truncate max-w-full ${
            data.diffStatus === 'removed' ? 'line-through' : ''
          }`}
        >
          {data.label}
        </span>
        <span
          className="font-cmd text-[9px] tabular-nums leading-tight"
          style={{ color: 'var(--sem-info)' }}
        >
          LOOP L{data.startLine}
        </span>
      </div>
    </div>
  );
}
