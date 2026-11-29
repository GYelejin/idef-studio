import { describe, expect, it } from 'bun:test';
import { EXAMPLE_PROJECTS } from '../../src/core/examplesCatalog';
import { distanceToSegment, getSegmentsFromPoints, isOrthogonal, validateArrowConnection } from '../../src/core/geometry';
import { runIDEF0Linter } from '../../src/core/linter';

for (const { id, project } of EXAMPLE_PROJECTS) {
  describe(id, () => {
    for (const diagram of project.diagrams) {
      it(`${diagram.id} has continuous flows and passes all diagram checks`, () => {
        expect(runIDEF0Linter(project, diagram.id)).toEqual([]);
        expect(diagram.arrows.length).toBeGreaterThan(0);

        for (const arrow of diagram.arrows) {
          expect(validateArrowConnection(arrow.source, arrow.target).valid).toBe(true);
          expect(arrow.points.length).toBeGreaterThanOrEqual(2);
          expect(arrow.points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
          expect(arrow.points[0]).toEqual(arrow.source.point);
          expect(arrow.points.at(-1)).toEqual(arrow.target.point);
          for (const segment of getSegmentsFromPoints(arrow.points)) {
            expect(segment.start).not.toEqual(segment.end);
            expect(isOrthogonal(segment.start, segment.end)).toBe(true);
          }
          for (const end of [arrow.source, arrow.target]) {
            if (end.type === 'block') {
              const block = diagram.blocks.find(b => b.id === end.id)!;
              const { x, y } = end.point;
              if (end.side === 'left') expect(x).toBe(block.x);
              if (end.side === 'right') expect(x).toBe(block.x + block.width);
              if (end.side === 'top') expect(y).toBe(block.y);
              if (end.side === 'bottom') expect(y).toBe(block.y + block.height);
            }
            if (end.type === 'junction') {
              const junction = diagram.junctions.find(j => j.id === end.id)!;
              expect(end.point).toEqual(junction.point);
              expect(junction.childArrowIds).toContain(arrow.id);
              const trunk = diagram.arrows.find(a => a.id === junction.parentArrowId)!;
              const segments = getSegmentsFromPoints(trunk.points);
              expect(segments.some(s => distanceToSegment(end.point, s).dist === 0)).toBe(true);
            }
          }
        }
      });
    }
  });
}
