import type { Arrow, Block, Point } from '../types/idef0';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './geometry';

interface TextLayout extends Point {
  fontSize: number;
  lineHeight: number;
  lines: string[];
}

export function createExportTextLayout() {
  const context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const measure = (text: string, fontSize: number, bold: boolean) => {
    if (!context) return Array.from(text).length * fontSize;
    context.font = `${bold ? 'bold ' : ''}${fontSize}px Arial`;
    return context.measureText(text).width;
  };

  const fitText = (text: string, width: number, height: number, maxSize: number, bold = false) => {
    for (let fontSize = maxSize; ; fontSize = Math.max(1, fontSize - 1)) {
      const lineHeight = fontSize * 1.25;
      const lines = text.split('\n').flatMap(paragraph => {
        const wrapped: string[] = [];
        let line = '';
        for (const word of paragraph.trim().split(/\s+/u)) {
          const next = line ? `${line} ${word}` : word;
          if (measure(next, fontSize, bold) <= width) {
            line = next;
            continue;
          }
          if (line) wrapped.push(line);
          line = '';
          for (const char of word) {
            if (line && measure(line + char, fontSize, bold) > width) {
              wrapped.push(line);
              line = '';
            }
            line += char;
          }
        }
        wrapped.push(line);
        return wrapped;
      });
      if (lines.length * lineHeight <= height || fontSize === 1) {
        return { lines, fontSize, lineHeight, width: Math.max(...lines.map(line => measure(line, fontSize, bold))) };
      }
    }
  };

  return {
    blockTitle(block: Block): TextLayout {
      const availableHeight = Math.max(1, block.height - 24);
      const text = fitText(block.name, Math.max(1, block.width - 16), availableHeight, 15, true);
      return {
        ...text,
        x: block.x + block.width / 2,
        y: block.y + 5 + (availableHeight - text.lines.length * text.lineHeight) / 2 + text.fontSize,
      };
    },

    arrowLabel(arrow: Arrow, blocks: Block[]): TextLayout {
      const margin = 8;
      const text = fitText(arrow.label, 280, CANVAS_HEIGHT - 2 * margin, 12);
      const height = text.lines.length * text.lineHeight;
      const origin = arrow.labelPos ?? { x: arrow.points[0].x + 10, y: arrow.points[0].y - 10 };
      const clamp = ({ x, y }: Point): Point => ({
        x: Math.max(margin, Math.min(x, CANVAS_WIDTH - text.width - margin)),
        y: Math.max(text.fontSize + margin, Math.min(y, CANVAS_HEIGHT - height + text.fontSize - margin)),
      });
      const overlaps = ({ x, y }: Point, block: Block) => {
        const top = y - text.fontSize;
        return x < block.x + block.width && x + text.width > block.x
          && top < block.y + block.height && top + height > block.y;
      };
      const initial = clamp(origin);
      const candidates = blocks.filter(block => overlaps(initial, block)).flatMap(block => [
        { x: block.x - text.width - margin, y: initial.y },
        { x: block.x + block.width + margin, y: initial.y },
        { x: initial.x, y: block.y - height + text.fontSize - margin },
        { x: initial.x, y: block.y + block.height + text.fontSize + margin },
      ]).map(clamp);
      const distance = ({ x, y }: Point) => Math.hypot(x - origin.x, y - origin.y);
      const position = candidates
        .filter(point => !blocks.some(block => overlaps(point, block)))
        .sort((a, b) => distance(a) - distance(b))[0] ?? initial;
      return { ...text, ...position };
    },
  };
}
