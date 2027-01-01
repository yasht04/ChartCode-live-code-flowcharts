import type { Node, NodeProps } from '@xyflow/react';
import type { ChartNodeData } from '../../types/chart';
import {
  FlowHandles,
  getHeatStyle,
  getNodeBorderOverride,
  NodeBadges,
} from './nodeVisuals';

export function ProcessNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
  const active = Boolean(selected || data.isSelected);
  const heat =
    data.heatmapEnabled && (data.hitCount ?? 0) > 0
      ? getHeatStyle(data.heatRatio ?? 0)
      : null;

  const borderOverride = getNodeBorderOverride(
    data,
    active,
    heat?.border ?? 'var(--border-strong)'
  );

  return (
    <div
      title={`Lines ${data.startLine}-${data.endLine} (click to highlight)`}
      style={{
        background: heat ? heat.bg : 'var(--process-bg)',
        borderColor: borderOverride.borderColor,
        borderStyle: borderOverride.borderStyle ?? 'solid',
        outline: borderOverride.outline,
        outlineOffset: borderOverride.outline ? '2px' : undefined,
        opacity: borderOverride.opacity,
        borderRadius: 'var(--radius-2)',
        color: 'var(--text-primary)',
      }}
      className="group relative flex items-center justify-center px-3.5 w-full h-full border cursor-pointer select-none ide-transition"
    >
      <span
        aria-hidden="true"
        className="absolute left-0 top-1.5 bottom-1.5 w-[2px]"
        style={{ background: 'var(--accent)', borderRadius: '0 2px 2px 0' }}
      />
      <FlowHandles direction={data.direction} color="var(--accent)" />
      <NodeBadges data={data} />
      <div className="flex flex-col items-center justify-center w-full overflow-hidden">
        <span
          className={`font-code text-[11.5px] font-medium truncate max-w-full ${
            data.diffStatus === 'removed' ? 'line-through' : ''
          }`}
        >
          {data.label}
        </span>
        <span
          className="font-cmd text-[9.5px] tabular-nums leading-tight"
          style={{ color: 'var(--text-muted)' }}
        >
          L{data.startLine}
          {data.endLine > data.startLine ? `-${data.endLine}` : ''}
        </span>
      </div>
    </div>
  );
}
