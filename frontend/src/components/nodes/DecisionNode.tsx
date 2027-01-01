import type { Node, NodeProps } from '@xyflow/react';
import type { ChartNodeData } from '../../types/chart';
import { FlowHandles, getHeatStyle, NodeBadges } from './nodeVisuals';

export function DecisionNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
  const active = Boolean(selected || data.isSelected);
  const heat =
    data.heatmapEnabled && (data.hitCount ?? 0) > 0
      ? getHeatStyle(data.heatRatio ?? 0)
      : null;

  let strokeColor = active ? 'var(--accent)' : 'var(--sem-warning)';
  let fillColor = 'var(--decision-fill)';
  if (data.isActiveTrace) strokeColor = 'var(--sem-success)';
  else if (data.diffStatus === 'added') strokeColor = 'var(--sem-success)';
  else if (data.diffStatus === 'removed') {
    strokeColor = 'var(--sem-error)';
    fillColor = 'var(--sem-error-bg)';
  } else if (heat) {
    strokeColor = heat.border;
    fillColor = heat.bg;
  }

  return (
    <div
      title={`Lines ${data.startLine}-${data.endLine} (click to highlight)`}
      style={{
        opacity: data.isUnreachable || data.diffStatus === 'removed' ? 0.58 : 1,
      }}
      className="group relative flex items-center justify-center w-full h-full cursor-pointer select-none ide-transition"
    >
      <svg
        viewBox="0 0 200 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full overflow-visible"
      >
        <polygon
          points="100,2 198,50 100,98 2,50"
          style={{
            fill: fillColor,
            stroke: strokeColor,
            strokeWidth: active || data.isActiveTrace ? 2 : 1.3,
          }}
          strokeDasharray={
            data.isUnreachable || data.diffStatus === 'removed' ? '5 3' : undefined
          }
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <FlowHandles direction={data.direction} color="var(--sem-warning)" />
      <NodeBadges data={data} />

      <div className="relative z-10 flex flex-col items-center justify-center px-8 text-center max-w-[82%] overflow-hidden">
        <span
          style={{ color: 'var(--text-primary)' }}
          className={`font-code text-[10.5px] font-semibold leading-tight line-clamp-2 break-words ${
            data.diffStatus === 'removed' ? 'line-through' : ''
          }`}
        >
          {data.label}
        </span>
        <span
          style={{ color: 'var(--sem-warning)' }}
          className="font-cmd text-[9px] tabular-nums mt-0.5"
        >
          L{data.startLine}
        </span>
      </div>
    </div>
  );
}
