import type { Node, NodeProps } from '@xyflow/react';
import { Braces, RotateCcw } from 'lucide-react';
import type { ChartNodeData } from '../../types/chart';
import { FlowHandles, getNodeBorderOverride, NodeBadges } from './nodeVisuals';

export function FunctionNode({ data, selected }: NodeProps<Node<ChartNodeData>>) {
  const active = Boolean(selected || data.isSelected);
  const borderOverride = getNodeBorderOverride(
    data,
    active,
    data.isRecursive ? 'var(--sem-purple-border)' : 'var(--sem-info-border)'
  );

  return (
    <div
      title={`Function defined at lines ${data.startLine}-${data.endLine}`}
      style={{
        background: 'var(--bg-elevated)',
        borderColor: borderOverride.borderColor,
        borderStyle: borderOverride.borderStyle ?? 'solid',
        outline: borderOverride.outline,
        outlineOffset: borderOverride.outline ? '2px' : undefined,
        opacity: borderOverride.opacity,
        borderRadius: 'var(--radius-2)',
        color: 'var(--text-primary)',
      }}
      className="group relative flex items-center justify-center gap-2 px-3.5 w-full h-full border cursor-pointer select-none ide-transition"
    >
      <FlowHandles
        direction={data.direction}
        color="var(--sem-info)"
        showLoopDot={data.isRecursive}
      />
      <NodeBadges data={data} />
      {data.isRecursive && (
        <span
          title="Recursive function"
          className="absolute -top-2 left-1.5 z-30 inline-flex items-center gap-0.5 px-1.5 py-[1px] font-cmd text-[9px] font-semibold text-white"
          style={{ background: 'var(--sem-purple)', borderRadius: 'var(--radius-1)' }}
        >
          <RotateCcw className="w-2.5 h-2.5" />
          REC
        </span>
      )}
      <div
        className="w-5 h-5 flex items-center justify-center shrink-0"
        style={{ background: 'var(--sem-info-bg)', borderRadius: 'var(--radius-1)', color: 'var(--sem-info)' }}
      >
        <Braces className="w-3 h-3" />
      </div>
      <div className="flex flex-col items-start min-w-0 overflow-hidden">
        <span className="font-code text-[11.5px] font-semibold truncate max-w-full">
          {data.label}
        </span>
        <span
          className="font-cmd text-[9px] tabular-nums leading-tight"
          style={{ color: 'var(--text-secondary)' }}
        >
          FN L{data.startLine}-{data.endLine}
        </span>
      </div>
    </div>
  );
}
