import type { Node, NodeProps } from '@xyflow/react';
import { CornerDownLeft } from 'lucide-react';
import type { ChartNodeData } from '../../types/chart';
import {
  FlowHandles,
  getHeatStyle,
  getNodeBorderOverride,
  NodeBadges,
} from './nodeVisuals';

export function ReturnNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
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
      className="group relative flex items-center justify-center gap-2 px-3 w-full h-full border cursor-pointer select-none ide-transition"
    >
      <FlowHandles direction={data.direction} color="var(--sem-purple)" />
      <NodeBadges data={data} />
      <CornerDownLeft className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--sem-purple)' }} />
      <div className="flex flex-col items-start min-w-0 overflow-hidden">
        <span
          className={`font-code text-[11px] font-semibold truncate max-w-full ${
            data.diffStatus === 'removed' ? 'line-through' : ''
          }`}
        >
          {data.label}
        </span>
        <span
          className="font-cmd text-[9px] tabular-nums leading-tight"
          style={{ color: 'var(--sem-purple)' }}
        >
          L{data.startLine}
        </span>
      </div>
    </div>
  );
}
