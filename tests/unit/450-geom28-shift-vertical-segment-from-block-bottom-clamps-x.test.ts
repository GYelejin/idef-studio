import { describe, it, expect } from 'bun:test';
import { EditorStore } from '../../src/core/store';
import { Arrow } from '../../src/types/idef0';

describe('ТЕСТ №450: Исправление выхода с нижней грани GEOM-28', () => {
  it('переносит выход старой стрелки на правую грань', () => {
    const store = new EditorStore();
    const diag = store.createDiagram('A1', 'Тест');
    store.switchDiagram(diag.id);
    const b = store.createBlock(300, 300, 'A1')!;

    const a: Arrow = {
      id: 'arr-bottom-1',
      label: 'Механизм',
      source: { type: 'block', id: b.id, side: 'bottom', point: { x: 400, y: 400 } },
      target: { type: 'border', side: 'bottom', point: { x: 400, y: 865 } },
      role: 'output',
      points: [{ x: 400, y: 400 }, { x: 400, y: 865 }],
      pinned: true,
    };
    diag.arrows.push(a);

    store.shiftArrowSegment(a.id, 0, 900);
    const updated = store.getActiveDiagram()!.arrows.find(ar => ar.id === a.id)!;
    expect(updated.source.side).toBe('right');
    expect(updated.points[0].x).toBe(b.x + b.width);
    expect(updated.points[1].x).toBeGreaterThan(updated.points[0].x);
  });
});
