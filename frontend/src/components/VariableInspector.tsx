import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
  Terminal,
  Variable,
} from 'lucide-react';
import type {
  Diagnostic,
  MaintainabilityGrade,
  ParseMetrics,
  TraceResponse,
  TraceStep,
} from '../types/chart';

export type DrawerTab = 'trace' | 'diagnostics';

interface VariableInspectorProps {
  isOpen: boolean;
  activeTab: DrawerTab;
  onToggleOpen: () => void;
  onTabChange: (tab: DrawerTab) => void;
  traceResult: TraceResponse | null;
  currentStep: TraceStep | null;
  prevStep: TraceStep | null;
  diagnostics: Diagnostic[];
  metrics: ParseMetrics;
  onJumpToDiagnostic: (diag: Diagnostic) => void;
}

function getGradeColor(grade: MaintainabilityGrade): string {
  switch (grade) {
    case 'A':
      return 'var(--sem-success)';
    case 'B':
      return 'var(--sem-info)';
    case 'C':
    case 'D':
      return 'var(--sem-warning)';
    case 'F':
      return 'var(--sem-error)';
  }
}

export function VariableInspector({
  isOpen,
  activeTab,
  onToggleOpen,
  onTabChange,
  traceResult,
  currentStep,
  prevStep,
  diagnostics,
  metrics,
  onJumpToDiagnostic,
}: VariableInspectorProps) {
  const errCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const localsEntries = currentStep ? Object.entries(currentStep.locals) : [];
  const prevLocals = prevStep?.locals ?? {};
  const gradeColor = getGradeColor(metrics.maintainabilityGrade);

  return (
    <div
      className="shrink-0 border-t flex flex-col z-20 ide-transition"
      style={{
        background: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Drawer Tab Bar */}
      <div
        className="h-[32px] px-2.5 flex items-center justify-between gap-2 border-b"
        style={{
          background: 'var(--bg-chrome)',
          borderColor: isOpen ? 'var(--border-subtle)' : 'transparent',
        }}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onTabChange('diagnostics');
              if (!isOpen) onToggleOpen();
            }}
            style={{
              color:
                activeTab === 'diagnostics' && isOpen
                  ? 'var(--text-primary)'
                  : 'var(--text-secondary)',
              borderBottomColor:
                activeTab === 'diagnostics' && isOpen ? 'var(--accent)' : 'transparent',
            }}
            className="h-[32px] px-2.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium border-b-2 cursor-pointer ide-transition"
          >
            <ShieldAlert className="w-3.5 h-3.5" style={{ color: 'var(--sem-warning)' }} />
            <span>Diagnostics</span>
            <span
              className="px-1.5 font-cmd text-[10px] font-semibold border tabular-nums"
              style={{
                borderRadius: 'var(--radius-1)',
                borderColor: gradeColor,
                color: gradeColor,
              }}
            >
              {metrics.maintainabilityGrade}
            </span>
            {errCount > 0 && (
              <span
                className="px-1 font-cmd text-[10px] tabular-nums"
                style={{
                  borderRadius: 'var(--radius-1)',
                  background: 'var(--sem-error-bg)',
                  color: 'var(--sem-error)',
                }}
              >
                {errCount}E
              </span>
            )}
            {warnCount > 0 && (
              <span
                className="px-1 font-cmd text-[10px] tabular-nums"
                style={{
                  borderRadius: 'var(--radius-1)',
                  background: 'var(--sem-warning-bg)',
                  color: 'var(--sem-warning)',
                }}
              >
                {warnCount}W
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onTabChange('trace');
              if (!isOpen) onToggleOpen();
            }}
            style={{
              color:
                activeTab === 'trace' && isOpen
                  ? 'var(--text-primary)'
                  : 'var(--text-secondary)',
              borderBottomColor:
                activeTab === 'trace' && isOpen ? 'var(--accent)' : 'transparent',
            }}
            className="h-[32px] px-2.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium border-b-2 cursor-pointer ide-transition"
          >
            <Variable className="w-3.5 h-3.5" style={{ color: 'var(--sem-success)' }} />
            <span>Console & Locals</span>
            {traceResult && traceResult.steps.length > 0 && (
              <span
                className="px-1.5 font-cmd text-[10px] tabular-nums"
                style={{
                  borderRadius: 'var(--radius-1)',
                  background: 'var(--sem-success-bg)',
                  color: 'var(--sem-success)',
                }}
              >
                {traceResult.steps.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          className="p-1 cursor-pointer ide-transition"
          style={{ color: 'var(--text-secondary)' }}
          aria-label={isOpen ? 'Collapse bottom panel' : 'Expand bottom panel'}
        >
          {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Smooth expandable drawer body */}
      <div
        className="overflow-hidden ide-transition"
        style={{
          height: isOpen ? '176px' : '0px',
          transitionProperty: 'height',
        }}
      >
        <div className="h-[176px] overflow-auto p-2.5 font-cmd">
          {activeTab === 'diagnostics' ? (
            <div className="flex flex-col md:flex-row gap-2.5 h-full">
              {/* Maintainability summary */}
              <div
                className="shrink-0 w-full md:w-52 p-2.5 border flex flex-col gap-2"
                style={{
                  background: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  borderRadius: 'var(--radius-2)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-[10px] uppercase tracking-wider font-semibold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Grade
                  </span>
                  <span
                    className="px-2 py-0.5 text-[12px] font-semibold border tabular-nums"
                    style={{
                      borderRadius: 'var(--radius-1)',
                      borderColor: gradeColor,
                      color: gradeColor,
                    }}
                  >
                    {metrics.maintainabilityGrade}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                  <div
                    className="px-2 py-1 border"
                    style={{
                      background: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      borderRadius: 'var(--radius-1)',
                    }}
                  >
                    <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                      Cyclomatic
                    </div>
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {metrics.cyclomaticComplexity}
                    </div>
                  </div>
                  <div
                    className="px-2 py-1 border"
                    style={{
                      background: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      borderRadius: 'var(--radius-1)',
                    }}
                  >
                    <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                      Cognitive
                    </div>
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {metrics.cognitiveComplexity}
                    </div>
                  </div>
                  <div
                    className="px-2 py-1 border"
                    style={{
                      background: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      borderRadius: 'var(--radius-1)',
                    }}
                  >
                    <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                      Nesting
                    </div>
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {metrics.maxNestingDepth}
                    </div>
                  </div>
                  <div
                    className="px-2 py-1 border"
                    style={{
                      background: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      borderRadius: 'var(--radius-1)',
                    }}
                  >
                    <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                      Nodes
                    </div>
                    <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {metrics.nodeCount}
                    </div>
                  </div>
                </div>
              </div>

              {/* Diagnostics list */}
              <div className="flex-1 min-w-0 flex flex-col gap-1.5 overflow-auto">
                {diagnostics.length === 0 ? (
                  <div
                    className="h-full flex items-center justify-center text-[11.5px] border px-4"
                    style={{
                      background: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      borderRadius: 'var(--radius-2)',
                      color: 'var(--sem-success)',
                    }}
                  >
                    0 diagnostics reported.
                  </div>
                ) : (
                  diagnostics.map((d, i) => (
                    <button
                      key={`${d.code}-${d.startLine}-${i}`}
                      type="button"
                      onClick={() => onJumpToDiagnostic(d)}
                      style={{
                        background: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        borderRadius: 'var(--radius-1)',
                        color: 'var(--text-primary)',
                      }}
                      className="w-full text-left flex items-start gap-2 px-2.5 py-1.5 border cursor-pointer ide-transition hover:opacity-90"
                    >
                      {d.severity === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--sem-error)' }} />
                      ) : d.severity === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--sem-warning)' }} />
                      ) : (
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--sem-info)' }} />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-[10.5px]">
                          <span className="font-semibold">{d.code}</span>
                          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            Ln {d.startLine}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {d.message}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 h-full">
              {/* Locals */}
              <div
                className="p-2 border flex flex-col min-h-0 overflow-hidden"
                style={{
                  background: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  borderRadius: 'var(--radius-2)',
                }}
              >
                <div className="flex items-center justify-between mb-1.5 text-[10.5px]">
                  <span className="uppercase tracking-wider font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Locals {currentStep ? `(Ln ${currentStep.line}, ${currentStep.event})` : ''}
                  </span>
                  {traceResult?.returnValue !== undefined && traceResult?.returnValue !== null && (
                    <span style={{ color: 'var(--sem-purple)' }}>
                      return: {traceResult.returnValue}
                    </span>
                  )}
                </div>
                <div className="flex-1 overflow-auto">
                  {!currentStep ? (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Run Trace to inspect step-by-step variables.
                    </p>
                  ) : localsEntries.length === 0 ? (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      No locals in scope.
                    </p>
                  ) : (
                    <table className="w-full text-[11px] border-collapse tabular-nums">
                      <tbody>
                        {localsEntries.map(([name, val]) => {
                          const changed = prevLocals[name] !== val;
                          return (
                            <tr
                              key={name}
                              style={{
                                background: changed ? 'var(--sem-success-bg)' : 'transparent',
                              }}
                            >
                              <td
                                className="py-0.5 px-2 font-semibold border-b w-1/3"
                                style={{
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--accent)',
                                }}
                              >
                                {name}
                              </td>
                              <td
                                className="py-0.5 px-2 border-b break-all"
                                style={{
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                {val}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Console stdout */}
              <div
                className="p-2 border flex flex-col min-h-0 overflow-hidden"
                style={{
                  background: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  borderRadius: 'var(--radius-2)',
                }}
              >
                <div className="flex items-center gap-1.5 mb-1.5 text-[10.5px]">
                  <Terminal className="w-3 h-3" style={{ color: 'var(--text-secondary)' }} />
                  <span className="uppercase tracking-wider font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Stdout
                  </span>
                  {traceResult && (
                    <span className="ml-auto tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {traceResult.executionTimeMs.toFixed(1)} ms
                    </span>
                  )}
                </div>
                <div
                  className="flex-1 overflow-auto text-[11px] whitespace-pre-wrap p-2 border"
                  style={{
                    background: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    borderRadius: 'var(--radius-1)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {traceResult?.error && (
                    <div
                      className="border px-2 py-1 mb-1.5"
                      style={{
                        borderRadius: 'var(--radius-1)',
                        background: 'var(--sem-error-bg)',
                        borderColor: 'var(--sem-error-border)',
                        color: 'var(--sem-error)',
                      }}
                    >
                      {traceResult.error}
                    </div>
                  )}
                  {traceResult?.stdout ? (
                    traceResult.stdout
                  ) : !traceResult?.error ? (
                    <span style={{ color: 'var(--text-muted)' }}>No output.</span>
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
