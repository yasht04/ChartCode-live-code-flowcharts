import type { Node, NodeProps } from '@xyflow/react';
import { PhoneCall } from 'lucide-react';
import type { ChartNodeData } from '../../types/chart';
import {
  FlowHandles,
  getHeatStyle,
  getNodeBorderOverride,
  NodeBadges,
} from './nodeVisuals';

export function CallNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
  const active = Boolean(selected || data.isSelected);
  const heat =
    data.heatmapEnabled && (data.hitCount ?? 0) > 0
      ? getHeatStyle(data.heatRatio ?? 0)
      : null;

  const borderOverride = getNodeBorderOverride(
    data,
    active,
    heat?.border ?? 'var(--sem-purple-border)'
  );

  return (
    <div
      title={`Lines ${data.startLine}-${data.endLine} (click to highlight)`}
      style={{
        background: heat ? heat.bg : 'var(--sem-purple-bg)',
        borderColor: borderOverride.borderColor,
        borderStyle: borderOverride.borderStyle ?? 'solid',
        outline: borderOverride.outline,
        outlineOffset: borderOverride.outline ? '2px' : undefined,
        opacity: borderOverride.opacity,
        borderRadius: 'var(--radius-2)',
        color: 'var(--text-primary)',
      }}
      className="group relative flex items-center justify-center px-4 w-full h-full border cursor-pointer select-none ide-transition"
    >
      <span
        aria-hidden="true"
        className="absolute left-[5px] top-0 bottom-0 w-[1px]"
        style={{ background: 'var(--sem-purple-border)' }}
      />
      <span
        aria-hidden="true"
        className="absolute right-[5px] top-0 bottom-0 w-[1px]"
        style={{ background: 'var(--sem-purple-border)' }}
      />
      <FlowHandles direction={data.direction} color="var(--sem-purple)" />
      <NodeBadges data={data} />
      <div className="flex items-center gap-1.5 min-w-0 overflow-hidden px-1">
        <PhoneCall className="w-3 h-3 shrink-0" style={{ color: 'var(--sem-purple)' }} />
        <div className="flex flex-col items-start min-w-0 overflow-hidden">
          <span
            className={`font-code text-[11px] font-medium truncate max-w-full ${
              data.diffStatus === 'removed' ? 'line-through' : ''
            }`}
          >
            {data.label}
          </span>
          <span
            className="font-cmd text-[9px] tabular-nums leading-tight"
            style={{ color: 'var(--sem-purple)' }}
          >
            CALL L{data.startLine}
          </span>
        </div>
      </div>
    </div>
  );
}
