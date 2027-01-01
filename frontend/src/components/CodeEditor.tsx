import { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import { Code2, FunctionSquare, Sparkles } from 'lucide-react';
import { EXAMPLE_PRESETS, LANGUAGE_META, type ExampleKey } from '../data/examples';
import type { Diagnostic, SupportedLanguage } from '../types/chart';
import type { ThemeMode } from './StatusBar';

export interface HighlightRange {
  startLine: number;
  endLine: number;
  token: number;
  source?: 'node' | 'trace' | 'diag';
}

interface CodeEditorProps {
  theme: ThemeMode;
  code: string;
  language: SupportedLanguage;
  functions: string[];
  selectedFunction: string | null;
  diagnostics: Diagnostic[];
  highlightRange: HighlightRange | null;
  onChange: (value: string) => void;
  onLanguageChange: (lang: SupportedLanguage) => void;
  onFunctionChange: (fnName: string) => void;
  onLoadExample: (example: ExampleKey) => void;
  onCursorLineChange: (line: number) => void;
  onCursorPositionChange: (pos: { line: number; col: number }) => void;
}

function EditorSkeleton() {
  return (
    <div
      className="h-full w-full p-4 flex flex-col gap-2.5"
      style={{ background: 'var(--bg-canvas)' }}
    >
      <div className="ide-skeleton h-3.5 w-48" />
      <div className="ide-skeleton h-3.5 w-36 ml-6" />
      <div className="ide-skeleton h-3.5 w-60 ml-6" />
      <div className="ide-skeleton h-3.5 w-44 ml-6" />
      <div className="ide-skeleton h-3.5 w-52 ml-12" />
      <div className="ide-skeleton h-3.5 w-40 ml-12" />
      <div className="ide-skeleton h-3.5 w-28 ml-6" />
    </div>
  );
}

export function CodeEditor({
  theme,
  code,
  language,
  functions,
  selectedFunction,
  diagnostics,
  highlightRange,
  onChange,
  onLanguageChange,
  onFunctionChange,
  onLoadExample,
  onCursorLineChange,
  onCursorPositionChange,
}: CodeEditorProps) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const decorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const suppressCursorSyncRef = useRef<boolean>(false);
  const onCursorLineRef = useRef(onCursorLineChange);
  const onCursorPosRef = useRef(onCursorPositionChange);
  onCursorLineRef.current = onCursorLineChange;
  onCursorPosRef.current = onCursorPositionChange;

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    monaco.editor.defineTheme('chartcode-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#18181a',
        'editor.foreground': '#f5f5f7',
        'editor.lineHighlightBackground': '#222225',
        'editorLineNumber.foreground': '#6e6e73',
        'editorLineNumber.activeForeground': '#f5f5f7',
        'editorGutter.background': '#18181a',
        'editorIndentGuide.background': '#2a2a2e',
        'editorIndentGuide.activeBackground': '#424245',
        'editorCursor.foreground': '#2997ff',
        'editor.selectionBackground': '#2997ff38',
      },
    });

    monaco.editor.defineTheme('chartcode-light', {
      base: 'vs',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#fafafc',
        'editor.foreground': '#1d1d1f',
        'editor.lineHighlightBackground': '#f0f0f4',
        'editorLineNumber.foreground': '#86868b',
        'editorLineNumber.activeForeground': '#1d1d1f',
        'editorGutter.background': '#fafafc',
        'editorIndentGuide.background': '#e5e5ea',
        'editorIndentGuide.activeBackground': '#d2d2d7',
        'editorCursor.foreground': '#0071e3',
        'editor.selectionBackground': '#0071e326',
      },
    });

    monaco.editor.setTheme(theme === 'light' ? 'chartcode-light' : 'chartcode-dark');
    decorationsRef.current = editor.createDecorationsCollection();

    editor.onDidChangeCursorPosition((e) => {
      onCursorPosRef.current({ line: e.position.lineNumber, col: e.position.column });
      if (suppressCursorSyncRef.current) return;
      if (e.reason === monaco.editor.CursorChangeReason.Explicit) {
        onCursorLineRef.current(e.position.lineNumber);
      }
    });
  };

  // Sync Monaco theme when global theme changes
  useEffect(() => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    monaco.editor.setTheme(theme === 'light' ? 'chartcode-light' : 'chartcode-dark');
  }, [theme]);

  // Apply line highlight from node click, trace step, or diagnostic jump
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const collection = decorationsRef.current;
    if (!editor || !monaco || !collection) return;

    if (!highlightRange) {
      collection.clear();
      return;
    }

    const model = editor.getModel();
    const maxLines = model ? model.getLineCount() : highlightRange.endLine;
    const start = Math.max(1, Math.min(highlightRange.startLine, maxLines));
    const end = Math.max(start, Math.min(highlightRange.endLine, maxLines));

    const isTrace = highlightRange.source === 'trace';
    collection.set([
      {
        range: new monaco.Range(start, 1, end, 1),
        options: {
          isWholeLine: true,
          className: isTrace ? 'chartcode-trace-highlight' : 'chartcode-line-highlight',
          linesDecorationsClassName: isTrace ? 'chartcode-trace-glyph' : 'chartcode-line-glyph',
        },
      },
    ]);

    suppressCursorSyncRef.current = true;
    editor.revealLineInCenter(start);
    if (!isTrace) {
      editor.setPosition({ lineNumber: start, column: 1 });
    }
    window.setTimeout(() => {
      suppressCursorSyncRef.current = false;
    }, 60);
  }, [highlightRange]);

  // Apply Monaco static analysis diagnostic squiggles
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const model = editor.getModel();
    if (!model) return;

    const maxLines = model.getLineCount();
    const markers: Monaco.editor.IMarkerData[] = diagnostics.map((d) => {
      const startLine = Math.max(1, Math.min(d.startLine, maxLines));
      const endLine = Math.max(startLine, Math.min(d.endLine, maxLines));
      const maxCol = model.getLineMaxColumn(endLine);

      let severity = monaco.MarkerSeverity.Info;
      if (d.severity === 'error') severity = monaco.MarkerSeverity.Error;
      else if (d.severity === 'warning') severity = monaco.MarkerSeverity.Warning;

      return {
        severity,
        message: `[${d.code}] ${d.message}`,
        startLineNumber: startLine,
        startColumn: 1,
        endLineNumber: endLine,
        endColumn: Math.max(2, maxCol),
      };
    });

    monaco.editor.setModelMarkers(model, 'chartcode-analyzer', markers);
  }, [diagnostics, code]);

  const langMeta = LANGUAGE_META[language];

  return (
    <div
      className="flex flex-col h-full w-full min-w-0 ide-transition"
      style={{ background: 'var(--bg-canvas)' }}
    >
      {/* Editor Toolbar */}
      <div
        className="h-[36px] shrink-0 px-2.5 border-b flex items-center justify-between gap-2 overflow-x-auto ide-transition"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0 shrink-0">
          <Code2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          <label htmlFor="lang-select" className="sr-only">
            Language
          </label>
          <select
            id="lang-select"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as SupportedLanguage)}
            className="ide-select font-medium cursor-pointer"
          >
            {(Object.keys(LANGUAGE_META) as SupportedLanguage[]).map((lang) => (
              <option key={lang} value={lang}>
                {LANGUAGE_META[lang].label}
              </option>
            ))}
          </select>

          {functions.length > 1 && (
            <div className="flex items-center gap-1 shrink-0">
              <FunctionSquare className="w-3.5 h-3.5" style={{ color: 'var(--sem-purple)' }} />
              <label htmlFor="fn-select" className="sr-only">
                Function
              </label>
              <select
                id="fn-select"
                value={selectedFunction ?? functions[0]}
                onChange={(e) => onFunctionChange(e.target.value)}
                className="ide-select font-code cursor-pointer"
              >
                {functions.map((fn) => (
                  <option key={fn} value={fn}>
                    {fn}()
                  </option>
                ))}
              </select>
            </div>
          )}

          <span
            className="text-[11px] font-cmd hidden xl:inline truncate ml-1"
            style={{ color: 'var(--text-muted)' }}
          >
            main.{langMeta.fileExt}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Sparkles className="w-3 h-3 hidden sm:block" style={{ color: 'var(--sem-warning)' }} />
          <label htmlFor="example-select" className="sr-only">
            Load Example
          </label>
          <select
            id="example-select"
            defaultValue=""
            onChange={(e) => {
              const val = e.target.value as ExampleKey | '';
              if (val) {
                onLoadExample(val);
                e.target.value = '';
              }
            }}
            className="ide-select font-medium cursor-pointer"
          >
            <option value="" disabled>
              Examples...
            </option>
            {EXAMPLE_PRESETS.map((preset) => (
              <option key={preset.key} value={preset.key}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Monaco Editor */}
      <div className="flex-1 min-h-0">
        <Editor
          height="100%"
          language={langMeta.monacoId}
          value={code}
          theme={theme === 'light' ? 'chartcode-light' : 'chartcode-dark'}
          loading={<EditorSkeleton />}
          onMount={handleMount}
          onChange={(val) => onChange(val ?? '')}
          options={{
            fontSize: 13,
            lineHeight: 21,
            fontFamily:
              "'Cascadia Code', Consolas, Menlo, Monaco, 'Droid Sans Mono', 'Courier New', monospace",
            fontLigatures: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            padding: { top: 12, bottom: 12 },
            tabSize: language === 'python' ? 4 : 2,
            renderLineHighlight: 'line',
            smoothScrolling: true,
            cursorBlinking: 'smooth',
            bracketPairColorization: { enabled: true },
            glyphMargin: false,
          }}
        />
      </div>
    </div>
  );
}
