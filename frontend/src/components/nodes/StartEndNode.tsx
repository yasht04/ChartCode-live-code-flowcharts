import type { Node, NodeProps } from '@xyflow/react';
import { Flag, Play } from 'lucide-react';
import type { ChartNodeData } from '../../types/chart';
import {
  FlowHandles,
  getHeatStyle,
  getNodeBorderOverride,
  NodeBadges,
} from './nodeVisuals';

export function StartEndNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
  const isStart = data.nodeType === 'start';
  const active = Boolean(selected || data.isSelected);
  const heat =
    data.heatmapEnabled && (data.hitCount ?? 0) > 0
      ? getHeatStyle(data.heatRatio ?? 0)
      : null;

  const baseColor = isStart ? 'var(--sem-success)' : 'var(--sem-error)';
  const baseBg = isStart ? 'var(--sem-success-bg)' : 'var(--sem-error-bg)';
  const baseBorder = isStart ? 'var(--sem-success-border)' : 'var(--sem-error-border)';
  const borderOverride = getNodeBorderOverride(data, active, heat?.border ?? baseBorder);

  return (
    <div
      title={`Lines ${data.startLine}-${data.endLine} (click to highlight)`}
      style={{
        background: heat ? heat.bg : baseBg,
        borderColor: borderOverride.borderColor,
        borderStyle: borderOverride.borderStyle ?? 'solid',
        outline: borderOverride.outline,
        outlineOffset: borderOverride.outline ? '2px' : undefined,
        opacity: borderOverride.opacity,
        borderRadius: 'var(--radius-pill)',
        color: 'var(--text-primary)',
      }}
      className="group relative flex items-center justify-center gap-1.5 px-4 w-full h-full border cursor-pointer select-none ide-transition"
    >
      <FlowHandles direction={data.direction} color={baseColor} />
      <NodeBadges data={data} />
      {isStart ? (
        <Play className="w-3 h-3 shrink-0" style={{ color: baseColor, fill: baseColor }} />
      ) : (
        <Flag className="w-3 h-3 shrink-0" style={{ color: baseColor }} />
      )}
      <span
        className={`font-code text-[11.5px] font-semibold truncate ${
          data.diffStatus === 'removed' ? 'line-through' : ''
        }`}
      >
        {data.label}
      </span>
    </div>
  );
}
