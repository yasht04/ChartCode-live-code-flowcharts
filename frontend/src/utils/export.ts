import { getNodesBounds, getViewportForBounds, type Node } from '@xyflow/react';
import { toPng, toSvg } from 'html-to-image';
import type { BackendFlowEdge, BackendFlowNode, ChartNodeData } from '../types/chart';

function escapeMermaid(label: string): string {
  return label
    .replace(/"/g, '#quot;')
    .replace(/\[/g, '#91;')
    .replace(/\]/g, '#93;')
    .replace(/\{/g, '#123;')
    .replace(/\}/g, '#125;')
    .replace(/</g, '#lt;')
    .replace(/>/g, '#gt;');
}

export function generateMermaidSyntax(
  nodes: BackendFlowNode[],
  edges: BackendFlowEdge[]
): string {
  if (nodes.length === 0) {
    return 'flowchart TD\n';
  }

  const lines: string[] = ['flowchart TD'];

  for (const n of nodes) {
    const text = escapeMermaid(n.label);
    switch (n.type) {
      case 'start':
      case 'end':
        lines.push(`    ${n.id}(["${text}"])`);
        break;
      case 'decision':
        lines.push(`    ${n.id}{"${text}"}`);
        break;
      case 'loop':
        lines.push(`    ${n.id}{{"${text}"}}`);
        break;
      case 'call':
        lines.push(`    ${n.id}[["${text}"]]`);
        break;
      case 'return':
        lines.push(`    ${n.id}[/"${text}"/]`);
        break;
      case 'process':
      default:
        lines.push(`    ${n.id}["${text}"]`);
        break;
    }
  }

  lines.push('');

  for (const e of edges) {
    if (e.label) {
      const lbl = escapeMermaid(e.label);
      lines.push(`    ${e.source} -->|"${lbl}"| ${e.target}`);
    } else {
      lines.push(`    ${e.source} --> ${e.target}`);
    }
  }

  return lines.join('\n') + '\n';
}

function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function exportFlowchartImage(
  format: 'png' | 'svg',
  nodes: Node<ChartNodeData>[],
  filename = 'chartcode-flowchart',
  theme: 'dark' | 'light' = 'dark'
): Promise<void> {
  const viewportEl = document.querySelector('.react-flow__viewport') as HTMLElement | null;
  if (!viewportEl || nodes.length === 0) {
    throw new Error('No flowchart available to export.');
  }

  const bounds = getNodesBounds(nodes);
  const padding = 48;
  const imageWidth = Math.max(800, Math.ceil(bounds.width + padding * 2));
  const imageHeight = Math.max(500, Math.ceil(bounds.height + padding * 2));

  const viewport = getViewportForBounds(
    bounds,
    imageWidth,
    imageHeight,
    0.25,
    2,
    padding / Math.max(imageWidth, imageHeight)
  );

  const options = {
    backgroundColor: theme === 'light' ? '#fafafc' : '#18181a',
    width: imageWidth,
    height: imageHeight,
    pixelRatio: format === 'png' ? 2 : 1,
    skipFonts: true,
    style: {
      width: `${imageWidth}px`,
      height: `${imageHeight}px`,
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    },
  };

  if (format === 'png') {
    const dataUrl = await toPng(viewportEl, options);
    downloadDataUrl(dataUrl, `${filename}.png`);
  } else {
    const dataUrl = await toSvg(viewportEl, options);
    downloadDataUrl(dataUrl, `${filename}.svg`);
  }
}
