import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlowProvider, type Node } from '@xyflow/react';
import { CodeEditor, type HighlightRange } from './components/CodeEditor';
import { CommandPalette } from './components/CommandPalette';
import { CoveragePanel } from './components/CoveragePanel';
import { FlowchartCanvas } from './components/FlowchartCanvas';
import { GitHubImportModal } from './components/GitHubImportModal';
import { StatusBar, type ThemeMode } from './components/StatusBar';
import { Toast, type ToastState } from './components/Toast';
import { TopBar, type ActionFeedback } from './components/TopBar';
import { TraceControls } from './components/TraceControls';
import { VariableInspector, type DrawerTab } from './components/VariableInspector';
import { EXAMPLES, STARTER_COVERAGE_CALLS, type ExampleKey } from './data/examples';
import { parseCode } from './services/api';
import { pyodideTracer, type PyodideStatus } from './services/pyodideTracer';
import {
  computeBranchCoverage,
  type CoverageSummary,
  type MissedBranch,
} from './utils/coverage';
import type {
  BackendFlowEdge,
  BackendFlowNode,
  ChartNodeData,
  Diagnostic,
  LayoutDirection,
  ParseMetrics,
  SnapshotState,
  SupportedLanguage,
  TraceResponse,
  ViewMode,
} from './types/chart';
import { computeFlowchartDiff } from './utils/diff';
import { exportFlowchartImage, generateMermaidSyntax } from './utils/export';
import { layoutFlowchart } from './utils/layout';
import { decodeShareHash, encodeShareHash } from './utils/permalink';

const DEBOUNCE_MS = 250;
const THEME_KEY = 'chartcode-theme';
const INITIAL_METRICS: ParseMetrics = {
  cyclomaticComplexity: 1,
  cognitiveComplexity: 0,
  maxNestingDepth: 0,
  maintainabilityGrade: 'A',
  nodeCount: 0,
  parseTimeMs: 0,
};

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem(THEME_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'dark';
}

function findNodeForLine(nodes: BackendFlowNode[], line: number): BackendFlowNode | null {
  const candidates = nodes.filter(
    (n) => line >= n.startLine && line <= n.endLine && n.type !== 'end'
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const spanDiff = a.endLine - a.startLine - (b.endLine - b.startLine);
    if (spanDiff !== 0) return spanDiff;
    if (a.type === 'start' && b.type !== 'start') return 1;
    if (b.type === 'start' && a.type !== 'start') return -1;
    return 0;
  });
  return candidates[0];
}

function getInitialCodeState(): { language: SupportedLanguage; code: string; restored: boolean } {
  if (typeof window !== 'undefined' && window.location.hash) {
    const decoded = decodeShareHash(window.location.hash);
    if (decoded) {
      return { language: decoded.language, code: decoded.code, restored: true };
    }
  }
  return { language: 'python', code: EXAMPLES.python.binarySearch, restored: false };
}

export function App() {
  const initial = useMemo(() => getInitialCodeState(), []);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [language, setLanguage] = useState<SupportedLanguage>(initial.language);
  const [code, setCode] = useState<string>(initial.code);
  const [viewMode, setViewMode] = useState<ViewMode>('cfg');
  const [direction, setDirection] = useState<LayoutDirection>('TB');
  const [functions, setFunctions] = useState<string[]>([]);
  const [selectedFunction, setSelectedFunction] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });

  const [rawNodes, setRawNodes] = useState<BackendFlowNode[]>([]);
  const [rawEdges, setRawEdges] = useState<BackendFlowEdge[]>([]);
  const [metrics, setMetrics] = useState<ParseMetrics>(INITIAL_METRICS);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [hasSyntaxError, setHasSyntaxError] = useState<boolean>(false);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [hasInitialParse, setHasInitialParse] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [highlightRange, setHighlightRange] = useState<HighlightRange | null>(null);
  const [fitVersion, setFitVersion] = useState<number>(0);
  const [focusNodeSignal, setFocusNodeSignal] = useState<{ nodeId: string; token: number } | null>(
    null
  );

  // Action feedback states (spinner / checkmark)
  const [pngState, setPngState] = useState<ActionFeedback>('idle');
  const [svgState, setSvgState] = useState<ActionFeedback>('idle');
  const [mermaidState, setMermaidState] = useState<ActionFeedback>('idle');
  const [shareState, setShareState] = useState<ActionFeedback>('idle');

  // Phase 1: Client-side Pyodide execution tracer
  const [pyodideStatus, setPyodideStatus] = useState<PyodideStatus>('idle');
  const [pyodideMessage, setPyodideMessage] = useState<string | undefined>(undefined);
  const [traceMode, setTraceMode] = useState<boolean>(false);
  const [coverageMode, setCoverageMode] = useState<boolean>(false);
  const [coverageCalls, setCoverageCalls] = useState<string[]>(
    STARTER_COVERAGE_CALLS.binarySearch
  );
  const [coverageCallErrors, setCoverageCallErrors] = useState<Record<number, string>>({});
  const [coverageSummary, setCoverageSummary] = useState<CoverageSummary | null>(null);
  const [isRunningCoverage, setIsRunningCoverage] = useState<boolean>(false);
  const [isAutoCovering, setIsAutoCovering] = useState<boolean>(false);
  const [autoCoverSummary, setAutoCoverSummary] = useState<string | null>(null);
  const [entryCall, setEntryCall] = useState<string>('binary_search([1, 3, 5, 7, 9], 7)');
  const [isTracing, setIsTracing] = useState<boolean>(false);
  const [traceResult, setTraceResult] = useState<TraceResponse | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [heatmapEnabled, setHeatmapEnabled] = useState<boolean>(false);

  // Bottom drawer
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('diagnostics');

  // Snapshot Diff
  const [snapshot, setSnapshot] = useState<SnapshotState | null>(null);
  const [diffMode, setDiffMode] = useState<boolean>(false);

  // Palette & GitHub Import
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [githubModalOpen, setGithubModalOpen] = useState<boolean>(false);

  const [splitPercent, setSplitPercent] = useState<number>(42);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const shouldFitNextRef = useRef<boolean>(true);
  const highlightTokenRef = useRef<number>(0);
  const focusTokenRef = useRef<number>(0);

  // Persist & apply theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const showToast = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    setToast({ message, kind });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const flashDone = useCallback((setter: (s: ActionFeedback) => void) => {
    setter('done');
    window.setTimeout(() => setter('idle'), 1400);
  }, []);

  useEffect(() => {
    return pyodideTracer.subscribeStatus((status, msg) => {
      setPyodideStatus(status);
      setPyodideMessage(msg);
    });
  }, []);

  useEffect(() => {
    if (initial.restored) {
      showToast('Restored shared snippet');
    }
  }, [initial.restored, showToast]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Debounced live parsing with AbortController cancellation
  useEffect(() => {
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsParsing(true);
      parseCode(code, language, {
        functionName: selectedFunction,
        viewMode,
        signal: controller.signal,
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          setIsOffline(false);
          setHasInitialParse(true);
          setHasSyntaxError(res.hasSyntaxError);
          setFunctions(res.functions ?? []);
          if (res.selectedFunction && res.selectedFunction !== selectedFunction) {
            setSelectedFunction(res.selectedFunction);
          }
          setDiagnostics(res.diagnostics ?? []);

          if (!code.trim()) {
            setRawNodes([]);
            setRawEdges([]);
            setMetrics(res.metrics);
            setSelectedNodeId(null);
            setHighlightRange(null);
          } else if (!res.hasSyntaxError && (res.nodes.length > 0 || viewMode === 'callgraph')) {
            setRawNodes(res.nodes);
            setRawEdges(res.edges);
            setMetrics(res.metrics);
            if (shouldFitNextRef.current) {
              shouldFitNextRef.current = false;
              setFitVersion((v) => v + 1);
            }
          } else {
            setMetrics((prev) => ({ ...prev, parseTimeMs: res.metrics.parseTimeMs }));
          }
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setHasInitialParse(true);
          setIsOffline(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsParsing(false);
        });
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [code, language, selectedFunction, viewMode]);

  // Trace playback timer
  useEffect(() => {
    if (!isPlaying || !traceResult || traceResult.steps.length === 0) return;
    const intervalMs = Math.max(120, Math.round(650 / speed));
    const timer = window.setInterval(() => {
      setCurrentStepIndex((idx) => {
        if (idx >= traceResult.steps.length - 1) {
          setIsPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, traceResult, speed]);

  const currentStep =
    traceMode && traceResult && traceResult.steps.length > 0
      ? traceResult.steps[Math.min(currentStepIndex, traceResult.steps.length - 1)]
      : null;
  const prevStep =
    traceMode && traceResult && currentStepIndex > 0
      ? traceResult.steps[currentStepIndex - 1]
      : null;

  const activeTraceNode = useMemo(
    () => (currentStep ? findNodeForLine(rawNodes, currentStep.line) : null),
    [currentStep, rawNodes]
  );
  const prevTraceNode = useMemo(
    () => (prevStep ? findNodeForLine(rawNodes, prevStep.line) : null),
    [prevStep, rawNodes]
  );

  useEffect(() => {
    if (!currentStep) return;
    highlightTokenRef.current += 1;
    setHighlightRange({
      startLine: currentStep.line,
      endLine: currentStep.line,
      token: highlightTokenRef.current,
      source: 'trace',
    });
  }, [currentStep]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Instant drag-to-resize split pane (zero transition lag)
  useEffect(() => {
    if (!isDragging) return;
    const handleMove = (e: MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.min(72, Math.max(24, pct)));
    };
    const handleUp = () => setIsDragging(false);

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isDragging]);

  const diffResult = useMemo(() => {
    if (!diffMode || !snapshot) return null;
    return computeFlowchartDiff(snapshot, rawNodes, rawEdges, metrics);
  }, [diffMode, snapshot, rawNodes, rawEdges, metrics]);

  const effectiveRawNodes = diffResult ? diffResult.nodes : rawNodes;
  const effectiveRawEdges = diffResult ? diffResult.edges : rawEdges;

  const coveredEdgeSet = useMemo(
    () => (coverageMode && coverageSummary ? new Set(coverageSummary.coveredEdgeIds) : null),
    [coverageMode, coverageSummary]
  );
  const uncoveredEdgeSet = useMemo(
    () =>
      coverageMode && coverageSummary
        ? new Set(coverageSummary.uncoveredBranchEdgeIds)
        : null,
    [coverageMode, coverageSummary]
  );

  const { nodes, edges } = useMemo(
    () =>
      layoutFlowchart(effectiveRawNodes, effectiveRawEdges, {
        direction,
        theme,
        selectedNodeId,
        activeTraceNodeId: activeTraceNode?.id ?? null,
        prevTraceNodeId: prevTraceNode?.id ?? null,
        hitCounts: traceResult?.hitCounts,
        heatmapEnabled: traceMode && heatmapEnabled,
        diffStatuses: diffResult?.nodeStatuses ?? null,
        coverageEnabled: coverageMode && Boolean(coverageSummary),
        coveredEdgeIds: coveredEdgeSet,
        uncoveredBranchEdgeIds: uncoveredEdgeSet,
      }),
    [
      effectiveRawNodes,
      effectiveRawEdges,
      direction,
      theme,
      selectedNodeId,
      activeTraceNode,
      prevTraceNode,
      traceResult,
      traceMode,
      heatmapEnabled,
      diffResult,
      coverageMode,
      coverageSummary,
      coveredEdgeSet,
      uncoveredEdgeSet,
    ]
  );

  // Handlers
  const handleToggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleLanguageChange = useCallback((nextLang: SupportedLanguage) => {
    setLanguage(nextLang);
    setCode(EXAMPLES[nextLang].binarySearch);
    setSelectedFunction(null);
    setSelectedNodeId(null);
    setHighlightRange(null);
    setTraceResult(null);
    setIsPlaying(false);
    if (nextLang !== 'python') {
      setTraceMode(false);
      setCoverageMode(false);
    } else {
      setEntryCall('binary_search([1, 3, 5, 7, 9], 7)');
      setCoverageCalls(STARTER_COVERAGE_CALLS.binarySearch);
      setCoverageSummary(null);
      setCoverageCallErrors({});
      setAutoCoverSummary(null);
    }
    shouldFitNextRef.current = true;
  }, []);

  const handleLoadExample = useCallback(
    (example: ExampleKey) => {
      setCode(EXAMPLES[language][example]);
      setSelectedFunction(null);
      setSelectedNodeId(null);
      setHighlightRange(null);
      setTraceResult(null);
      setIsPlaying(false);
      if (language === 'python') {
        if (example === 'binarySearch') setEntryCall('binary_search([1, 3, 5, 7, 9], 7)');
        else if (example === 'fizzBuzz') setEntryCall('fizz_buzz(15)');
        else if (example === 'factorial') setEntryCall('factorial(6)');
        setCoverageCalls(STARTER_COVERAGE_CALLS[example]);
        setCoverageSummary(null);
        setCoverageCallErrors({});
        setAutoCoverSummary(null);
      }
      shouldFitNextRef.current = true;
    },
    [language]
  );

  const handleRunTrace = useCallback(async () => {
    if (language !== 'python') {
      showToast('Tracing requires Python', 'error');
      return;
    }
    setTraceMode(true);
    setIsTracing(true);
    setIsPlaying(false);
    setDrawerOpen(true);
    setDrawerTab('trace');
    try {
      const res = await pyodideTracer.runTrace(code, entryCall);
      setTraceResult(res);
      setCurrentStepIndex(0);
      if (res.error) {
        showToast(res.error, 'error');
      } else if (res.steps.length > 0) {
        setIsPlaying(true);
        showToast(`Traced ${res.steps.length} steps (${res.executionTimeMs.toFixed(1)} ms)`);
      } else {
        showToast('Trace finished: 0 steps');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Trace failed', 'error');
    } finally {
      setIsTracing(false);
    }
  }, [code, entryCall, language, showToast]);

  const executeCoverageCalls = useCallback(
    async (callsToRun: string[]): Promise<CoverageSummary | null> => {
      setIsRunningCoverage(true);
      const traces: Array<typeof traceResult extends infer T ? (T extends { steps: infer S } ? S : never) : never> = [];
      const errors: Record<number, string> = {};
      try {
        for (let i = 0; i < callsToRun.length; i++) {
          const res = await pyodideTracer.runTrace(code, callsToRun[i]);
          if (res.error) {
            errors[i] = res.error;
          } else {
            traces.push(res.steps);
          }
        }
        const summary = computeBranchCoverage({
          nodes: rawNodes,
          edges: rawEdges,
          traces,
        });
        setCoverageCallErrors(errors);
        setCoverageSummary(summary);
        return summary;
      } finally {
        setIsRunningCoverage(false);
      }
    },
    [code, rawNodes, rawEdges]
  );

  const handleRunCoverage = useCallback(async () => {
    if (language !== 'python') {
      showToast('Branch coverage requires Python', 'error');
      return;
    }
    setAutoCoverSummary(null);
    const summary = await executeCoverageCalls(coverageCalls);
    if (summary) {
      showToast(
        `Coverage: ${summary.percentage}% (${summary.coveredBranches}/${summary.totalBranches} branches)`
      );
    }
  }, [language, executeCoverageCalls, coverageCalls, showToast]);

  const handleAutoCover = useCallback(async () => {
    if (language !== 'python') return;
    const fnName = selectedFunction || functions[0];
    if (!fnName) {
      showToast('Select a function to auto-cover', 'error');
      return;
    }
    setIsAutoCovering(true);
    setAutoCoverSummary(null);
    try {
      const beforeSummary =
        coverageSummary ?? (await executeCoverageCalls(coverageCalls));
      const beforePct = beforeSummary?.percentage ?? 0;

      const res = await pyodideTracer.runAutoCover(
        code,
        fnName,
        coverageCalls,
        rawNodes,
        rawEdges
      );
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      if (res.keptCalls.length === 0) {
        const msg = `No new branches covered (${res.candidatesTested} candidates checked)`;
        setAutoCoverSummary(msg);
        showToast(msg);
        return;
      }

      const mergedCalls = [...coverageCalls, ...res.keptCalls];
      setCoverageCalls(mergedCalls);
      const afterSummary = await executeCoverageCalls(mergedCalls);
      const afterPct = afterSummary?.percentage ?? beforePct;
      const summaryText = `Coverage: ${beforePct}% -> ${afterPct}% (+${res.keptCalls.length} input${res.keptCalls.length === 1 ? '' : 's'} covered new branches)`;
      setAutoCoverSummary(summaryText);
      showToast(summaryText);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Auto-cover failed', 'error');
    } finally {
      setIsAutoCovering(false);
    }
  }, [
    language,
    selectedFunction,
    functions,
    coverageSummary,
    executeCoverageCalls,
    coverageCalls,
    code,
    rawNodes,
    rawEdges,
    showToast,
  ]);

  const handleSelectMissedBranch = useCallback((mb: MissedBranch) => {
    setSelectedNodeId(mb.sourceId);
    focusTokenRef.current += 1;
    setFocusNodeSignal({ nodeId: mb.sourceId, token: focusTokenRef.current });
    highlightTokenRef.current += 1;
    setHighlightRange({
      startLine: mb.sourceLine,
      endLine: mb.sourceLine,
      token: highlightTokenRef.current,
      source: 'diag',
    });
  }, []);

  const handleNodeClick = useCallback((node: Node<ChartNodeData>) => {
    setSelectedNodeId(node.id);
    highlightTokenRef.current += 1;
    setHighlightRange({
      startLine: node.data.startLine,
      endLine: node.data.endLine,
      token: highlightTokenRef.current,
      source: 'node',
    });
  }, []);

  const handleCursorLineChange = useCallback(
    (line: number) => {
      const match = findNodeForLine(rawNodes, line);
      if (!match || match.id === selectedNodeId) return;
      setSelectedNodeId(match.id);
      focusTokenRef.current += 1;
      setFocusNodeSignal({ nodeId: match.id, token: focusTokenRef.current });
    },
    [rawNodes, selectedNodeId]
  );

  const handleJumpToDiagnostic = useCallback((diag: Diagnostic) => {
    if (diag.nodeId) {
      setSelectedNodeId(diag.nodeId);
      focusTokenRef.current += 1;
      setFocusNodeSignal({ nodeId: diag.nodeId, token: focusTokenRef.current });
    }
    highlightTokenRef.current += 1;
    setHighlightRange({
      startLine: diag.startLine,
      endLine: diag.endLine,
      token: highlightTokenRef.current,
      source: 'diag',
    });
  }, []);

  const handlePinSnapshot = useCallback(() => {
    setSnapshot({
      label: `${language} (${metrics.nodeCount} nodes)`,
      nodes: rawNodes,
      edges: rawEdges,
      metrics,
    });
    setDiffMode(false);
    showToast('Baseline snapshot pinned');
  }, [language, metrics, rawNodes, rawEdges, showToast]);

  const handleToggleDiffMode = useCallback(() => {
    if (!snapshot) {
      showToast('Pin a snapshot first', 'error');
      return;
    }
    setDiffMode((d) => !d);
    shouldFitNextRef.current = true;
  }, [snapshot, showToast]);

  const handleToggleDirection = useCallback(() => {
    setDirection((d) => (d === 'TB' ? 'LR' : 'TB'));
    shouldFitNextRef.current = true;
  }, []);

  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    shouldFitNextRef.current = true;
  }, []);

  const handleShare = useCallback(async () => {
    setShareState('loading');
    const hash = encodeShareHash({ language, code });
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, '', hash);
    try {
      await navigator.clipboard.writeText(fullUrl);
      flashDone(setShareState);
      showToast('Share link copied');
    } catch {
      flashDone(setShareState);
      showToast('URL hash updated');
    }
  }, [language, code, showToast, flashDone]);

  const handleImportGitHub = useCallback(
    (importedCode: string, detectedLang?: SupportedLanguage) => {
      if (detectedLang) setLanguage(detectedLang);
      setCode(importedCode);
      setSelectedFunction(null);
      shouldFitNextRef.current = true;
      showToast(`Imported${detectedLang ? ` (${detectedLang})` : ''}`);
    },
    [showToast]
  );

  const handleExportPng = useCallback(async () => {
    setPngState('loading');
    try {
      await exportFlowchartImage('png', nodes, `chartcode-${language}-${theme}`, theme);
      flashDone(setPngState);
      showToast(`Exported PNG (${theme})`);
    } catch {
      setPngState('idle');
      showToast('PNG export failed', 'error');
    }
  }, [nodes, language, theme, showToast, flashDone]);

  const handleExportSvg = useCallback(async () => {
    setSvgState('loading');
    try {
      await exportFlowchartImage('svg', nodes, `chartcode-${language}-${theme}`, theme);
      flashDone(setSvgState);
      showToast(`Exported SVG (${theme})`);
    } catch {
      setSvgState('idle');
      showToast('SVG export failed', 'error');
    }
  }, [nodes, language, theme, showToast, flashDone]);

  const handleCopyMermaid = useCallback(async () => {
    setMermaidState('loading');
    try {
      const mermaid = generateMermaidSyntax(rawNodes, rawEdges);
      await navigator.clipboard.writeText(mermaid);
      flashDone(setMermaidState);
      showToast('Mermaid.js copied');
    } catch {
      setMermaidState('idle');
      showToast('Clipboard unavailable', 'error');
    }
  }, [rawNodes, rawEdges, showToast, flashDone]);

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden ide-transition"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <TopBar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        metrics={metrics}
        hasGraph={rawNodes.length > 0}
        viewMode={viewMode}
        direction={direction}
        isPython={language === 'python'}
        traceMode={traceMode}
        coverageMode={coverageMode}
        hasSnapshot={Boolean(snapshot)}
        diffMode={diffMode}
        pngState={pngState}
        svgState={svgState}
        mermaidState={mermaidState}
        shareState={shareState}
        onViewModeChange={handleViewModeChange}
        onToggleDirection={handleToggleDirection}
        onToggleTraceMode={() => setTraceMode((m) => !m)}
        onToggleCoverageMode={() => setCoverageMode((m) => !m)}
        onPinSnapshot={handlePinSnapshot}
        onToggleDiffMode={handleToggleDiffMode}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenGitHubImport={() => setGithubModalOpen(true)}
        onShare={handleShare}
        onExportPng={handleExportPng}
        onExportSvg={handleExportSvg}
        onCopyMermaid={handleCopyMermaid}
      />

      {traceMode && language === 'python' && (
        <TraceControls
          entryCall={entryCall}
          onEntryCallChange={setEntryCall}
          onRunTrace={handleRunTrace}
          isTracing={isTracing}
          hasTrace={Boolean(traceResult && traceResult.steps.length > 0)}
          stepCount={traceResult?.steps.length ?? 0}
          currentStepIndex={currentStepIndex}
          isPlaying={isPlaying}
          speed={speed}
          heatmapEnabled={heatmapEnabled}
          onTogglePlay={() => {
            if (!traceResult) return;
            if (currentStepIndex >= traceResult.steps.length - 1) setCurrentStepIndex(0);
            setIsPlaying((p) => !p);
          }}
          onStepBack={() => {
            setIsPlaying(false);
            setCurrentStepIndex((i) => Math.max(0, i - 1));
          }}
          onStepForward={() => {
            setIsPlaying(false);
            setCurrentStepIndex((i) => Math.min((traceResult?.steps.length ?? 1) - 1, i + 1));
          }}
          onReset={() => {
            setIsPlaying(false);
            setCurrentStepIndex(0);
          }}
          onScrub={(idx) => {
            setIsPlaying(false);
            setCurrentStepIndex(idx);
          }}
          onSpeedChange={setSpeed}
          onToggleHeatmap={() => setHeatmapEnabled((h) => !h)}
          onClose={() => {
            setIsPlaying(false);
            setTraceMode(false);
          }}
        />
      )}

      {coverageMode && language === 'python' && (
        <CoveragePanel
          testCalls={coverageCalls}
          callErrors={coverageCallErrors}
          coverage={coverageSummary}
          isRunning={isRunningCoverage}
          isAutoCovering={isAutoCovering}
          autoCoverSummary={autoCoverSummary}
          onAddCall={(c) => {
            setCoverageCalls((prev) => [...prev, c]);
            setAutoCoverSummary(null);
          }}
          onRemoveCall={(idx) => {
            setCoverageCalls((prev) => prev.filter((_, i) => i !== idx));
            setAutoCoverSummary(null);
          }}
          onRunCoverage={handleRunCoverage}
          onAutoCover={handleAutoCover}
          onSelectMissedBranch={handleSelectMissedBranch}
          onClose={() => setCoverageMode(false)}
        />
      )}

      <main ref={containerRef} className="flex flex-1 min-h-0 w-full relative overflow-hidden">
        <section className="h-full min-w-0 shrink-0" style={{ width: `${splitPercent}%` }}>
          <CodeEditor
            theme={theme}
            code={code}
            language={language}
            functions={functions}
            selectedFunction={selectedFunction}
            diagnostics={diagnostics}
            highlightRange={highlightRange}
            onChange={setCode}
            onLanguageChange={handleLanguageChange}
            onFunctionChange={(fn) => {
              setSelectedFunction(fn);
              shouldFitNextRef.current = true;
            }}
            onLoadExample={handleLoadExample}
            onCursorLineChange={handleCursorLineChange}
            onCursorPositionChange={setCursorPos}
          />
        </section>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize editor and flowchart panes"
          onMouseDown={() => setIsDragging(true)}
          style={{
            background: isDragging ? 'var(--accent)' : 'var(--border-subtle)',
            width: '1px',
          }}
          className="h-full shrink-0 cursor-col-resize relative z-20"
        >
          {/* Invisible wider hit target for smooth instant resizing */}
          <span className="absolute inset-y-0 -left-1.5 -right-1.5" />
        </div>

        <section className="flex-1 h-full min-w-0">
          <ReactFlowProvider>
            <FlowchartCanvas
              theme={theme}
              nodes={nodes}
              edges={edges}
              fitVersion={fitVersion}
              focusNodeSignal={focusNodeSignal}
              hasSyntaxError={hasSyntaxError}
              isBusy={isParsing || isTracing || isRunningCoverage || isAutoCovering}
              hasInitialParse={hasInitialParse}
              viewMode={viewMode}
              diffDelta={diffResult?.delta ?? null}
              diffCounts={
                diffResult
                  ? {
                      added: diffResult.addedCount,
                      modified: diffResult.modifiedCount,
                      removed: diffResult.removedCount,
                    }
                  : null
              }
              onNodeClick={handleNodeClick}
            />
          </ReactFlowProvider>
        </section>
      </main>

      <VariableInspector
        isOpen={drawerOpen}
        activeTab={drawerTab}
        onToggleOpen={() => setDrawerOpen((o) => !o)}
        onTabChange={setDrawerTab}
        traceResult={traceResult}
        currentStep={currentStep}
        prevStep={prevStep}
        diagnostics={diagnostics}
        metrics={metrics}
        onJumpToDiagnostic={handleJumpToDiagnostic}
      />

      <StatusBar
        cursorPos={cursorPos}
        language={language}
        metrics={metrics}
        hasSyntaxError={hasSyntaxError}
        isOffline={isOffline}
        isParsing={isParsing}
        viewMode={viewMode}
        pyodideStatus={pyodideStatus}
        pyodideMessage={pyodideMessage}
      />

      <CommandPalette
        isOpen={paletteOpen}
        theme={theme}
        onClose={() => setPaletteOpen(false)}
        nodes={rawNodes}
        onSelectNode={(n) => {
          setSelectedNodeId(n.id);
          focusTokenRef.current += 1;
          setFocusNodeSignal({ nodeId: n.id, token: focusTokenRef.current });
          highlightTokenRef.current += 1;
          setHighlightRange({
            startLine: n.startLine,
            endLine: n.endLine,
            token: highlightTokenRef.current,
            source: 'node',
          });
        }}
        onSelectLanguage={handleLanguageChange}
        onLoadExample={handleLoadExample}
        onToggleHeatmap={() => setHeatmapEnabled((h) => !h)}
        onToggleDiff={handleToggleDiffMode}
        onToggleDirection={handleToggleDirection}
        onToggleCallGraph={() =>
          handleViewModeChange(viewMode === 'cfg' ? 'callgraph' : 'cfg')
        }
        onToggleTheme={handleToggleTheme}
        onRunTrace={handleRunTrace}
        onShare={handleShare}
        onExportPng={handleExportPng}
        onExportSvg={handleExportSvg}
        onCopyMermaid={handleCopyMermaid}
      />

      <GitHubImportModal
        isOpen={githubModalOpen}
        onClose={() => setGithubModalOpen(false)}
        onImport={handleImportGitHub}
      />

      <Toast toast={toast} />
    </div>
  );
}

export default App;
