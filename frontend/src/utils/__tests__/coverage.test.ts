import { describe, expect, it } from 'vitest';
import type { BackendFlowEdge, BackendFlowNode, TraceStep } from '../../types/chart';
import { computeBranchCoverage } from '../coverage';

describe('Branch coverage engine', () => {
  it('handles if without else (False jumps to next statement)', () => {
    const nodes: BackendFlowNode[] = [
      { id: 'n1', type: 'start', label: 'Start: f(x)', startLine: 1, endLine: 1 },
      { id: 'n2', type: 'decision', label: 'if x > 0', startLine: 2, endLine: 2 },
      { id: 'n3', type: 'process', label: 'y = 1', startLine: 3, endLine: 3 },
      { id: 'n4', type: 'return', label: 'return y', startLine: 4, endLine: 4 },
      { id: 'n5', type: 'end', label: 'End', startLine: 4, endLine: 4 },
    ];
    const edges: BackendFlowEdge[] = [
      { id: 'e1', source: 'n1', target: 'n2' },
      { id: 'e2', source: 'n2', target: 'n3', label: 'True' },
      { id: 'e3', source: 'n2', target: 'n4', label: 'False' },
      { id: 'e4', source: 'n3', target: 'n4' },
      { id: 'e5', source: 'n4', target: 'n5' },
    ];

    const traceTrue: TraceStep[] = [
      { stepIndex: 0, line: 2, event: 'line', locals: {} },
      { stepIndex: 1, line: 3, event: 'line', locals: {} },
      { stepIndex: 2, line: 4, event: 'line', locals: {} },
      { stepIndex: 3, line: 4, event: 'return', locals: {} },
    ];
    const traceFalse: TraceStep[] = [
      { stepIndex: 0, line: 2, event: 'line', locals: {} },
      { stepIndex: 1, line: 4, event: 'line', locals: {} },
      { stepIndex: 2, line: 4, event: 'return', locals: {} },
    ];

    const half = computeBranchCoverage({ nodes, edges, traces: [traceTrue] });
    expect(half.totalBranches).toBe(2);
    expect(half.coveredBranches).toBe(1);
    expect(half.percentage).toBe(50);
    expect(half.coveredEdgeIds).toEqual(['e2']);
    expect(half.uncoveredBranchEdgeIds).toEqual(['e3']);
    expect(half.missedBranches[0].description).toBe(
      'Line 2: if x > 0 -> False branch never taken'
    );

    const full = computeBranchCoverage({ nodes, edges, traces: [traceTrue, traceFalse] });
    expect(full.coveredBranches).toBe(2);
    expect(full.percentage).toBe(100);
    expect(full.missedBranches).toHaveLength(0);
  });

  it('handles while/for loop body and exit edges', () => {
    const nodes: BackendFlowNode[] = [
      { id: 'n1', type: 'start', label: 'Start: count(n)', startLine: 1, endLine: 1 },
      { id: 'n2', type: 'loop', label: 'for i in range(n)', startLine: 2, endLine: 2 },
      { id: 'n3', type: 'process', label: 'total += i', startLine: 3, endLine: 3 },
      { id: 'n4', type: 'return', label: 'return total', startLine: 4, endLine: 4 },
      { id: 'n5', type: 'end', label: 'End', startLine: 4, endLine: 4 },
    ];
    const edges: BackendFlowEdge[] = [
      { id: 'e1', source: 'n1', target: 'n2' },
      { id: 'e2', source: 'n2', target: 'n3', label: 'True' },
      { id: 'e3', source: 'n3', target: 'n2', label: 'loop' },
      { id: 'e4', source: 'n2', target: 'n4', label: 'False' },
      { id: 'e5', source: 'n4', target: 'n5' },
    ];

    const traceZero: TraceStep[] = [
      { stepIndex: 0, line: 2, event: 'line', locals: {} },
      { stepIndex: 1, line: 4, event: 'line', locals: {} },
      { stepIndex: 2, line: 4, event: 'return', locals: {} },
    ];
    const traceLoop: TraceStep[] = [
      { stepIndex: 0, line: 2, event: 'line', locals: {} },
      { stepIndex: 1, line: 3, event: 'line', locals: {} },
      { stepIndex: 2, line: 2, event: 'line', locals: {} },
      { stepIndex: 3, line: 4, event: 'line', locals: {} },
      { stepIndex: 4, line: 4, event: 'return', locals: {} },
    ];

    const exitOnly = computeBranchCoverage({ nodes, edges, traces: [traceZero] });
    expect(exitOnly.coveredBranches).toBe(1);
    expect(exitOnly.coveredEdgeIds).toEqual(['e4']);
    expect(exitOnly.uncoveredBranchEdgeIds).toEqual(['e2']);

    const full = computeBranchCoverage({ nodes, edges, traces: [traceLoop] });
    expect(full.coveredBranches).toBe(2);
    expect(full.percentage).toBe(100);
  });

  it('handles one-line conditionals sharing source and return line', () => {
    const nodes: BackendFlowNode[] = [
      { id: 'n1', type: 'start', label: 'Start: f(x)', startLine: 1, endLine: 1 },
      { id: 'n2', type: 'decision', label: 'if x > 0', startLine: 2, endLine: 2 },
      { id: 'n3', type: 'return', label: 'return 1', startLine: 2, endLine: 2 },
      { id: 'n4', type: 'return', label: 'return 0', startLine: 3, endLine: 3 },
      { id: 'n5', type: 'end', label: 'End', startLine: 3, endLine: 3 },
    ];
    const edges: BackendFlowEdge[] = [
      { id: 'e1', source: 'n1', target: 'n2' },
      { id: 'e2', source: 'n2', target: 'n3', label: 'True' },
      { id: 'e3', source: 'n2', target: 'n4', label: 'False' },
      { id: 'e4', source: 'n3', target: 'n5' },
      { id: 'e5', source: 'n4', target: 'n5' },
    ];

    const traceTrue: TraceStep[] = [
      { stepIndex: 0, line: 2, event: 'line', locals: {} },
      { stepIndex: 1, line: 2, event: 'return', locals: {} },
    ];
    const traceFalse: TraceStep[] = [
      { stepIndex: 0, line: 2, event: 'line', locals: {} },
      { stepIndex: 1, line: 3, event: 'line', locals: {} },
      { stepIndex: 2, line: 3, event: 'return', locals: {} },
    ];

    const trueOnly = computeBranchCoverage({ nodes, edges, traces: [traceTrue] });
    expect(trueOnly.coveredEdgeIds).toEqual(['e2']);
    expect(trueOnly.uncoveredBranchEdgeIds).toEqual(['e3']);
    expect(trueOnly.percentage).toBe(50);

    const both = computeBranchCoverage({ nodes, edges, traces: [traceTrue, traceFalse] });
    expect(both.percentage).toBe(100);
    expect(both.missedBranches).toHaveLength(0);
  });
});
