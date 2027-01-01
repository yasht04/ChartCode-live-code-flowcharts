import { describe, expect, it } from 'vitest';
import type { BackendFlowEdge, BackendFlowNode, ParseMetrics } from '../../types/chart';
import { computeFlowchartDiff } from '../diff';
import { layoutFlowchart } from '../layout';
import {
  decodeShareHash,
  detectLanguageFromUrl,
  encodeShareHash,
  toGitHubRawUrl,
} from '../permalink';

const SAMPLE_NODES: BackendFlowNode[] = [
  { id: 'n1', type: 'start', label: 'Start: fn()', startLine: 1, endLine: 1 },
  { id: 'n2', type: 'decision', label: 'if x > 0', startLine: 2, endLine: 2 },
  { id: 'n3', type: 'return', label: 'return 1', startLine: 3, endLine: 3 },
  { id: 'n4', type: 'end', label: 'End', startLine: 4, endLine: 4 },
];

const SAMPLE_EDGES: BackendFlowEdge[] = [
  { id: 'e1', source: 'n1', target: 'n2' },
  { id: 'e2', source: 'n2', target: 'n3', label: 'True' },
  { id: 'e3', source: 'n2', target: 'n4', label: 'False' },
  { id: 'e4', source: 'n3', target: 'n4' },
];

describe('Dagre layout engine', () => {
  it('lays out nodes top-to-bottom in TB direction', () => {
    const { nodes, edges } = layoutFlowchart(SAMPLE_NODES, SAMPLE_EDGES, { direction: 'TB' });
    expect(nodes).toHaveLength(4);
    expect(edges).toHaveLength(4);
    const start = nodes.find((n) => n.id === 'n1')!;
    const end = nodes.find((n) => n.id === 'n4')!;
    expect(end.position.y).toBeGreaterThan(start.position.y);
    expect(start.data.direction).toBe('TB');
  });

  it('lays out nodes left-to-right in LR direction', () => {
    const { nodes } = layoutFlowchart(SAMPLE_NODES, SAMPLE_EDGES, { direction: 'LR' });
    const start = nodes.find((n) => n.id === 'n1')!;
    const end = nodes.find((n) => n.id === 'n4')!;
    expect(end.position.x).toBeGreaterThan(start.position.x);
    expect(start.data.direction).toBe('LR');
  });

  it('attaches heatmap hit counts and heat ratio', () => {
    const { nodes } = layoutFlowchart(SAMPLE_NODES, SAMPLE_EDGES, {
      hitCounts: { 2: 10, 3: 5 },
      heatmapEnabled: true,
    });
    const dec = nodes.find((n) => n.id === 'n2')!;
    const ret = nodes.find((n) => n.id === 'n3')!;
    expect(dec.data.hitCount).toBe(10);
    expect(dec.data.heatRatio).toBe(1);
    expect(ret.data.heatRatio).toBe(0.5);
  });
});

describe('Snapshot diff engine', () => {
  const baseMetrics: ParseMetrics = {
    cyclomaticComplexity: 4,
    cognitiveComplexity: 6,
    maxNestingDepth: 2,
    maintainabilityGrade: 'B',
    nodeCount: 4,
    parseTimeMs: 1.0,
  };

  it('detects added, modified, and removed nodes with metrics delta', () => {
    const nextNodes: BackendFlowNode[] = [
      { id: 'c1', type: 'start', label: 'Start: fn()', startLine: 1, endLine: 1 },
      { id: 'c2', type: 'decision', label: 'if x >= 0', startLine: 2, endLine: 2 }, // modified
      { id: 'c3', type: 'process', label: 'log(x)', startLine: 5, endLine: 5 }, // added
      { id: 'c4', type: 'end', label: 'End', startLine: 6, endLine: 6 },
    ];
    const nextMetrics: ParseMetrics = {
      ...baseMetrics,
      cyclomaticComplexity: 2,
      maintainabilityGrade: 'A',
      nodeCount: 4,
    };

    const diff = computeFlowchartDiff(
      { label: 'base', nodes: SAMPLE_NODES, edges: SAMPLE_EDGES, metrics: baseMetrics },
      nextNodes,
      [],
      nextMetrics
    );

    expect(diff.nodeStatuses['c1']).toBe('unchanged');
    expect(diff.nodeStatuses['c2']).toBe('modified');
    expect(diff.nodeStatuses['c3']).toBe('added');
    expect(diff.nodeStatuses['removed_n3']).toBe('removed');
    expect(diff.addedCount).toBe(1);
    expect(diff.modifiedCount).toBe(1);
    expect(diff.removedCount).toBe(1);
    expect(diff.delta.complexityPct).toBe(-50);
    expect(diff.delta.gradeBefore).toBe('B');
    expect(diff.delta.gradeAfter).toBe('A');
  });
});

describe('Permalinks & GitHub URL helpers', () => {
  it('round-trips compressed share hashes accurately', () => {
    const payload = {
      language: 'python' as const,
      code: 'def greet(name):\n    print("Hello", name)\n',
    };
    const hash = encodeShareHash(payload);
    expect(hash.startsWith('#share=')).toBe(true);
    const decoded = decodeShareHash(hash);
    expect(decoded).toEqual(payload);
  });

  it('rejects invalid or corrupted share hashes', () => {
    expect(decodeShareHash('')).toBeNull();
    expect(decodeShareHash('#other=abc')).toBeNull();
    expect(decodeShareHash('#share=!!!invalid!!!')).toBeNull();
  });

  it('converts github.com blob URLs to raw URLs and detects language', () => {
    const raw = toGitHubRawUrl('https://github.com/octocat/hello/blob/main/src/sort.py');
    expect(raw).toBe('https://raw.githubusercontent.com/octocat/hello/main/src/sort.py');
    expect(detectLanguageFromUrl(raw!)).toBe('python');
    expect(detectLanguageFromUrl('https://example.com/app.tsx')).toBe('javascript');
    expect(detectLanguageFromUrl('https://example.com/Main.java')).toBe('java');
    expect(detectLanguageFromUrl('https://example.com/algo.cpp')).toBe('cpp');
    expect(toGitHubRawUrl('https://example.com/not-github.py')).toBeNull();
  });
});
