import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Command,
  Download,
  Flame,
  GitCompare,
  LayoutGrid,
  Moon,
  Play,
  Search,
  Share2,
  Sparkles,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import type { BackendFlowNode, SupportedLanguage } from '../types/chart';
import type { ExampleKey } from '../data/examples';
import type { ThemeMode } from './StatusBar';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  action: () => void;
  icon: 'node' | 'lang' | 'example' | 'action' | 'export';
}

interface CommandPaletteProps {
  isOpen: boolean;
  theme: ThemeMode;
  onClose: () => void;
  nodes: BackendFlowNode[];
  onSelectNode: (node: BackendFlowNode) => void;
  onSelectLanguage: (lang: SupportedLanguage) => void;
  onLoadExample: (example: ExampleKey) => void;
  onToggleHeatmap: () => void;
  onToggleDiff: () => void;
  onToggleDirection: () => void;
  onToggleCallGraph: () => void;
  onToggleTheme: () => void;
  onRunTrace: () => void;
  onShare: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onCopyMermaid: () => void;
}

export function CommandPalette({
  isOpen,
  theme,
  onClose,
  nodes,
  onSelectNode,
  onSelectLanguage,
  onLoadExample,
  onToggleHeatmap,
  onToggleDiff,
  onToggleDirection,
  onToggleCallGraph,
  onToggleTheme,
  onRunTrace,
  onShare,
  onExportPng,
  onExportSvg,
  onCopyMermaid,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: 'act-trace', group: 'Actions', label: 'Run Python trace', icon: 'action', action: onRunTrace },
      { id: 'act-theme', group: 'Actions', label: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} theme`, icon: 'action', action: onToggleTheme },
      { id: 'act-callgraph', group: 'Actions', label: 'Toggle CFG / Call Graph', icon: 'action', action: onToggleCallGraph },
      { id: 'act-dir', group: 'Actions', label: 'Switch layout (TB / LR)', icon: 'action', action: onToggleDirection },
      { id: 'act-heat', group: 'Actions', label: 'Toggle execution heatmap', icon: 'action', action: onToggleHeatmap },
      { id: 'act-diff', group: 'Actions', label: 'Toggle snapshot diff', icon: 'action', action: onToggleDiff },
      { id: 'act-share', group: 'Actions', label: 'Copy shareable link', icon: 'action', action: onShare },
      { id: 'exp-png', group: 'Export', label: 'Export PNG', icon: 'export', action: onExportPng },
      { id: 'exp-svg', group: 'Export', label: 'Export SVG', icon: 'export', action: onExportSvg },
      { id: 'exp-mmd', group: 'Export', label: 'Copy Mermaid.js', icon: 'export', action: onCopyMermaid },
      { id: 'lang-py', group: 'Language', label: 'Python', icon: 'lang', action: () => onSelectLanguage('python') },
      { id: 'lang-js', group: 'Language', label: 'JavaScript', icon: 'lang', action: () => onSelectLanguage('javascript') },
      { id: 'lang-java', group: 'Language', label: 'Java', icon: 'lang', action: () => onSelectLanguage('java') },
      { id: 'lang-cpp', group: 'Language', label: 'C++', icon: 'lang', action: () => onSelectLanguage('cpp') },
      { id: 'ex-bs', group: 'Example', label: 'Binary Search', icon: 'example', action: () => onLoadExample('binarySearch') },
      { id: 'ex-fb', group: 'Example', label: 'FizzBuzz', icon: 'example', action: () => onLoadExample('fizzBuzz') },
      { id: 'ex-fact', group: 'Example', label: 'Factorial', icon: 'example', action: () => onLoadExample('factorial') },
    ];

    const nodeItems: CommandItem[] = nodes.map((n) => ({
      id: `node-${n.id}`,
      group: 'Nodes',
      label: n.label,
      hint: `${n.type} | L${n.startLine}`,
      icon: 'node',
      action: () => onSelectNode(n),
    }));

    return [...base, ...nodeItems];
  }, [
    nodes,
    onCopyMermaid,
    onExportPng,
    onExportSvg,
    onLoadExample,
    onRunTrace,
    onSelectLanguage,
    onSelectNode,
    onShare,
    onToggleCallGraph,
    onToggleDiff,
    onToggleDirection,
    onToggleHeatmap,
    onToggleTheme,
    theme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q) ||
        (it.hint?.toLowerCase().includes(q) ?? false)
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const renderIcon = (item: CommandItem) => {
    if (item.id === 'act-trace') return <Play className="w-3.5 h-3.5" style={{ color: 'var(--sem-success)' }} />;
    if (item.id === 'act-theme')
      return theme === 'dark' ? (
        <Sun className="w-3.5 h-3.5" style={{ color: 'var(--sem-warning)' }} />
      ) : (
        <Moon className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
      );
    if (item.id === 'act-heat') return <Flame className="w-3.5 h-3.5" style={{ color: 'var(--sem-warning)' }} />;
    if (item.id === 'act-diff') return <GitCompare className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />;
    if (item.id === 'act-dir') return <LayoutGrid className="w-3.5 h-3.5" style={{ color: 'var(--sem-info)' }} />;
    if (item.id === 'act-share') return <Share2 className="w-3.5 h-3.5" style={{ color: 'var(--sem-purple)' }} />;
    if (item.icon === 'export') return <Download className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />;
    if (item.icon === 'example') return <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--sem-warning)' }} />;
    if (item.icon === 'node') return <Workflow className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />;
    return <Command className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ background: 'var(--bg-backdrop)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg border overflow-hidden ide-popover"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          borderRadius: 'var(--radius-3)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-2 px-3 py-2.5 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[activeIndex]) {
                filtered[activeIndex].action();
                onClose();
              }
            }}
            placeholder="Search nodes, languages, actions..."
            style={{ color: 'var(--text-primary)' }}
            className="flex-1 bg-transparent text-[12.5px] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-0.5 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
              No matching commands or nodes.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  item.action();
                  onClose();
                }}
                style={{
                  background: idx === activeIndex ? 'var(--accent-soft)' : 'transparent',
                  color: idx === activeIndex ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
                className="w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left text-[12px] cursor-pointer ide-transition"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {renderIcon(item)}
                  <span className={`truncate ${item.icon === 'node' ? 'font-code' : ''}`}>
                    {item.label}
                  </span>
                </span>
                <span
                  className="text-[10px] font-cmd shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.hint ?? item.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
