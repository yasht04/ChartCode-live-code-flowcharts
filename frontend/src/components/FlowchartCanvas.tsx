import { useEffect, useRef } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { Maximize2, MousePointerClick, Workflow } from 'lucide-react';
import type { ChartNodeData, FlowNodeType, ViewMode } from '../types/chart';
import type { MetricsDelta } from '../utils/diff';
import { flowchartNodeTypes } from './nodes';
import type { ThemeMode } from './StatusBar';

interface FlowchartCanvasProps {
  theme: ThemeMode;
  nodes: Node<ChartNodeData>[];
  edges: Edge[];
  fitVersion: number;
  focusNodeSignal: { nodeId: string; token: number } | null;
  hasSyntaxError: boolean;
  isBusy: boolean;
  hasInitialParse: boolean;
  viewMode: ViewMode;
  diffDelta: MetricsDelta | null;
  diffCounts?: { added: number; modified: number; removed: number } | null;
  onNodeClick: (node: Node<ChartNodeData>) => void;
}

function getMiniMapColor(type: FlowNodeType, theme: ThemeMode): string {
  const light = theme === 'light';
  switch (type) {
    case 'start':
      return light ? '#008009' : '#00d959';
    case 'end':
      return light ? '#e30000' : '#ff3333';
    case 'decision':
      return light ? '#f56300' : '#ff9500';
    case 'loop':
      return light ? '#0071e3' : '#2997ff';
    case 'return':
    case 'call':
      return '#ac39ff';
    case 'function':
      return light ? '#0071e3' : '#2997ff';
    case 'process':
    default:
      return light ? '#86868b' : '#6e6e73';
  }
}

function CanvasSkeleton() {
  return (
    <div className="flex flex-col items-center justify-center h-full w-full gap-4">
      <div className="ide-skeleton w-40 h-9" style={{ borderRadius: '999px' }} />
      <div className="ide-skeleton w-[1px] h-6" />
      <div className="ide-skeleton w-52 h-11" style={{ borderRadius: '6px' }} />
      <div className="ide-skeleton w-[1px] h-6" />
      <div className="ide-skeleton w-44 h-12" style={{ borderRadius: '6px' }} />
      <div className="ide-skeleton w-[1px] h-6" />
      <div className="ide-skeleton w-28 h-9" style={{ borderRadius: '999px' }} />
    </div>
  );
}

function FlowInner({
  theme,
  nodes,
  edges,
  fitVersion,
  focusNodeSignal,
  hasSyntaxError,
  isBusy,
  hasInitialParse,
  viewMode,
  diffDelta,
  diffCounts,
  onNodeClick,
}: FlowchartCanvasProps) {
  const { fitView, setCenter } = useReactFlow();
  const prevFitVersion = useRef<number>(-1);
  const prevFocusToken = useRef<number>(-1);

  useEffect(() => {
    if (nodes.length === 0) return;
    if (fitVersion !== prevFitVersion.current) {
      prevFitVersion.current = fitVersion;
      const timer = window.setTimeout(() => {
        fitView({ padding: 0.28, duration: 240 });
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [fitVersion, nodes.length, fitView]);

  useEffect(() => {
    if (!focusNodeSignal || focusNodeSignal.token === prevFocusToken.current) return;
    prevFocusToken.current = focusNodeSignal.token;
    const target = nodes.find((n) => n.id === focusNodeSignal.nodeId);
    if (!target) return;
    const w = target.width ?? 180;
    const h = target.height ?? 48;
    setCenter(target.position.x + w / 2, target.position.y + h / 2, {
      zoom: 1.0,
      duration: 240,
    });
  }, [focusNodeSignal, nodes, setCenter]);

  return (
    <div
      className="relative h-full w-full overflow-hidden ide-transition"
      style={{ background: 'var(--bg-canvas)' }}
    >
      {/* 2px indeterminate live-sync loading hairline */}
      {isBusy && (
        <div className="ide-progress-bar" aria-hidden="true">
          <div className="ide-progress-bar-fill" />
        </div>
      )}

      {/* Floating Header Bar */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <div
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 h-[26px] border text-[11px] ide-floating ide-transition"
          style={{
            background: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            borderRadius: 'var(--radius-2)',
            color: 'var(--text-secondary)',
          }}
        >
          <MousePointerClick className="w-3 h-3" style={{ color: 'var(--accent)' }} />
          <span>
            {viewMode === 'callgraph'
              ? 'Call Graph: click function to jump'
              : 'Two-way sync: click node or move cursor'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => fitView({ padding: 0.28, duration: 240 })}
          disabled={nodes.length === 0}
          className="pointer-events-auto ide-btn ide-floating"
          title="Fit flowchart to view"
        >
          <Maximize2 className="w-3 h-3" style={{ color: 'var(--accent)' }} />
          <span>Fit</span>
        </button>
      </div>

      {/* Metrics Delta Banner in Diff Mode */}
      {diffDelta && (
        <div
          className="absolute top-11 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2.5 px-3 h-[28px] border text-[11px] font-cmd tabular-nums ide-floating pointer-events-none whitespace-nowrap"
          style={{
            background: 'var(--bg-elevated)',
            borderColor: 'var(--sem-warning)',
            borderRadius: 'var(--radius-2)',
            color: 'var(--text-primary)',
          }}
        >
          <span className="font-semibold" style={{ color: 'var(--sem-warning)' }}>
            DIFF
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>
            CC: <strong style={{ color: 'var(--text-primary)' }}>{diffDelta.complexityBefore} to {diffDelta.complexityAfter}</strong>{' '}
            <span
              style={{
                color:
                  diffDelta.complexityPct < 0
                    ? 'var(--sem-success)'
                    : diffDelta.complexityPct > 0
                    ? 'var(--sem-error)'
                    : 'var(--text-muted)',
              }}
            >
              ({diffDelta.complexityPct > 0 ? '+' : ''}
              {diffDelta.complexityPct}%)
            </span>
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>
            Nodes: <strong style={{ color: 'var(--text-primary)' }}>{diffDelta.nodesBefore} to {diffDelta.nodesAfter}</strong>
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>
            Grade: <strong style={{ color: 'var(--accent)' }}>{diffDelta.gradeBefore} to {diffDelta.gradeAfter}</strong>
          </span>
          {diffCounts && (
            <span className="hidden sm:inline">
              <span style={{ color: 'var(--sem-success)' }}>+{diffCounts.added}</span>{' '}
              <span style={{ color: 'var(--sem-warning)' }}>~{diffCounts.modified}</span>{' '}
              <span style={{ color: 'var(--sem-error)' }}>-{diffCounts.removed}</span>
            </span>
          )}
        </div>
      )}

      {/* Compact Legend */}
      <div
        className="absolute bottom-2.5 left-2.5 z-10 hidden sm:flex items-center gap-2.5 px-2.5 h-[26px] border text-[10px] ide-floating pointer-events-none ide-transition"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
          borderRadius: 'var(--radius-2)',
          color: 'var(--text-secondary)',
        }}
      >
        {viewMode === 'callgraph' ? (
          <>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px]" style={{ background: 'var(--sem-info)' }} />
              Function
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px]" style={{ background: 'var(--sem-purple)' }} />
              Recursive
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--sem-success)' }} />
              Start
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px]" style={{ background: 'var(--accent)' }} />
              Process
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rotate-45" style={{ background: 'var(--sem-warning)' }} />
              Decision
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px]" style={{ background: 'var(--sem-info)' }} />
              Loop
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px]" style={{ background: 'var(--sem-purple)' }} />
              Call/Ret
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--sem-error)' }} />
              End
            </span>
          </>
        )}
      </div>

      {hasSyntaxError && nodes.length > 0 && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 z-10 px-3 h-[24px] inline-flex items-center border text-[11px] font-medium ide-floating pointer-events-none ${
            diffDelta ? 'top-20' : 'top-11'
          }`}
          style={{
            background: 'var(--bg-elevated)',
            borderColor: 'var(--sem-warning)',
            borderRadius: 'var(--radius-1)',
            color: 'var(--sem-warning)',
          }}
        >
          Syntax incomplete: showing last valid graph
        </div>
      )}

      {!hasInitialParse && nodes.length === 0 ? (
        <CanvasSkeleton />
      ) : nodes.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-full text-center px-6">
          <div
            className="w-10 h-10 flex items-center justify-center mb-2.5 border"
            style={{
              background: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              borderRadius: 'var(--radius-2)',
              color: 'var(--text-muted)',
            }}
          >
            <Workflow className="w-5 h-5" />
          </div>
          <p className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {viewMode === 'callgraph'
              ? 'No functions found in current file'
              : 'Enter code to generate graph'}
          </p>
          <p className="text-[11.5px] mt-1" style={{ color: 'var(--text-secondary)' }}>
            Languages: Python, JavaScript, Java, C++
          </p>
        </div>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={flowchartNodeTypes}
          onNodeClick={(_, node) => onNodeClick(node as Node<ChartNodeData>)}
          fitView
          fitViewOptions={{ padding: 0.28 }}
          minZoom={0.15}
          maxZoom={2.5}
          nodesDraggable={true}
          nodesConnectable={false}
          elementsSelectable={true}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={18}
            size={1.1}
            color={theme === 'light' ? '#dcdce2' : '#2b2b2e'}
          />
          <Controls showInteractive={false} position="bottom-left" className="!mb-10 !ml-2.5" />
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeStrokeWidth={1.5}
            style={{ marginBottom: 42, marginRight: 10 }}
            className="hidden md:block"
            maskColor={theme === 'light' ? 'rgba(250, 250, 252, 0.78)' : 'rgba(24, 24, 26, 0.78)'}
            nodeColor={(n) => {
              const type = (n.data as ChartNodeData)?.nodeType ?? 'process';
              return getMiniMapColor(type, theme);
            }}
          />
        </ReactFlow>
      )}
    </div>
  );
}

export function FlowchartCanvas(props: FlowchartCanvasProps) {
  return <FlowInner {...props} />;
}
