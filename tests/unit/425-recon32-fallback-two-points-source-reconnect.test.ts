import { describe, it, expect, spyOn } from 'bun:test';
import { EditorStore } from '../../src/core/store';
import { ArrowEndpointOps } from '../../src/core/store/arrowEndpointOps';
import * as geom from '../../src/core/geometry';

describe('ТЕСТ №425: Защитный fallback источника RECON-32', () => {
  it('сохраняет ортогональность и порт блока при сбое роутера для источника', () => {
    const store = new EditorStore();
    const diag = store.createDiagram('A1', 'Тест');
    store.switchDiagram(diag.id);
    const b = store.createBlock(600, 200, 'A1')!;
    const a = store.createArrow({
      label: 'Вход',
      source: { type: 'border', side: 'left', point: { x: 30, y: 250 } },
      target: { type: 'block', id: b.id, side: 'left', point: { x: 600, y: 250 } },
      role: 'input', points: [{ x: 30, y: 250 }, { x: 600, y: 250 }], pinned: false,
    })!;

    const spy = spyOn(geom, 'buildOrthogonalRoute').mockReturnValue([]);
    ArrowEndpointOps.reconnectArrowEndpoint(store.state, a.id, 'source', null, { x: 200, y: 500 });
    spy.mockRestore();

    const updated = store.getActiveDiagram()!.arrows.find(ar => ar.id === a.id)!;
    expect(updated.points.length).toBeGreaterThan(2);
    expect(updated.points[0]).toEqual(updated.source.point);
    expect(updated.points.at(-1)).toEqual(updated.target.point);
    expect(updated.points.every((point, i, points) => i === 0 ||
      point.x === points[i - 1].x || point.y === points[i - 1].y)).toBe(true);
    expect(updated.points[0].x).toBe(200);
    expect(updated.points.at(-1)?.x).toBe(600);
  });
});
