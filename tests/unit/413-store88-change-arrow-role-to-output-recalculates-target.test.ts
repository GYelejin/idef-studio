import { describe, it, expect } from 'bun:test';
import { EditorStore } from '../../src/core/store';

describe('ТЕСТ №413: Смена роли на Выход STORE-88', () => {
  it('сохраняет вход на левой грани при попытке сделать его выходом', () => {
    const store = new EditorStore();
    const diag = store.createDiagram('A1', 'Тест');
    store.switchDiagram(diag.id);
    const b1 = store.createBlock(100, 100, 'A1')!;
    const b2 = store.createBlock(500, 100, 'A1')!;

    const a = store.createArrow({
      label: 'Поток',
      source: { type: 'block', id: b1.id, side: 'right', point: { x: 310, y: 150 } },
      target: { type: 'block', id: b2.id, side: 'left', point: { x: 500, y: 150 } },
      role: 'input', points: [{ x: 310, y: 150 }, { x: 500, y: 150 }], pinned: false,
    })!;

    expect(store.setArrowRole(a.id, 'output')).toBe(false);
    const updated = store.getActiveDiagram()!.arrows.find(ar => ar.id === a.id)!;
    expect(updated.role).toBe('input');
    expect(updated.target.side).toBe('left');
    expect(updated.target.point.x).toBe(b2.x);
  });
});
