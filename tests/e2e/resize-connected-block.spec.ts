import { expect, test, type Page } from '@playwright/test';
import type { EditorState } from '../../src/core/store/types';

const diagramState = (page: Page) => page.evaluate(() => {
  const { project, activeDiagramId } = (window as Window & { store: { getState(): EditorState } }).store.getState();
  const diagram = project.diagrams.find(diagram => diagram.id === activeDiagramId)!;
  const block = diagram.blocks.find(block => block.id === 'block-order')!;
  const diagonal = diagram.arrows.filter(arrow => arrow.points.slice(1).some((point, index) =>
    Math.abs(point.x - arrow.points[index].x) > 0.001 && Math.abs(point.y - arrow.points[index].y) > 0.001
  )).map(arrow => arrow.id);
  return { block, diagonal, arrows: diagram.arrows };
});

test('keeps connected arrows orthogonal after resizing block A2', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('btn-example').click();
  await page.getByTestId('tree-node-A2').click();
  const before = await diagramState(page);
  expect(before.diagonal).toEqual([]);

  await page.getByTestId('input-block-width').fill('255');
  await page.getByTestId('input-block-height').fill('235');
  const after = await diagramState(page);
  expect(after.block).toMatchObject({ width: 255, height: 235 });
  expect(after.diagonal).toEqual([]);
  expect(after.arrows.map(({ id, source, target }) => [id, source.id, target.id])).toEqual(
    before.arrows.map(({ id, source, target }) => [id, source.id, target.id])
  );
  const loop = after.arrows.find(arrow => arrow.id === 'flow-delivery-schedule')!;
  expect(loop.points[0]).toEqual(loop.source.point);
  expect(loop.points.at(-1)).toEqual(loop.target.point);
  expect(loop.points[1].x).toBeGreaterThan(loop.points[0].x);

  const handle = await page.getByTestId('resize-handle-block-order-nw').boundingBox();
  expect(handle).not.toBeNull();
  const x = handle!.x + handle!.width / 2;
  const y = handle!.y + handle!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 35, y - 45, { steps: 10 });
  await page.mouse.up();
  const dragged = await diagramState(page);
  expect(dragged.block.width).toBeGreaterThan(after.block.width);
  expect(dragged.block.height).toBeGreaterThan(after.block.height);
  expect(dragged.diagonal).toEqual([]);
});

test('keeps IDEF0 connections on their designated faces after moving A1', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('btn-example').click();
  await page.getByTestId('tree-node-A1').click();
  await page.getByTestId('input-block-x').fill('410');
  await page.getByTestId('input-block-y').fill('120');

  const invalid = await page.evaluate(() => {
    const { project, activeDiagramId } = (window as Window & { store: { getState(): EditorState } }).store.getState();
    const { arrows, blocks } = project.diagrams.find(diagram => diagram.id === activeDiagramId)!;
    const moved = blocks.find(block => block.id === 'block-choice')!;
    if (moved.x !== 410 || moved.y !== 120) return ['A1 was not moved'];
    const roles = { input: 'left', control: 'top', mechanism: 'bottom', output: 'right' };
    const errors: string[] = [];
    for (const arrow of arrows) {
      for (const end of ['source', 'target'] as const) {
        const endpoint = arrow[end];
        if (endpoint.type !== 'block') continue;
        const block = blocks.find(block => block.id === endpoint.id)!;
        const points = end === 'source' ? arrow.points : [...arrow.points].reverse();
        const [port, next] = points;
        const side = end === 'source' ? 'right' : roles[arrow.role];
        const correct = side === 'right' ? end === 'source' && port.x === block.x + block.width && next.x > port.x && next.y === port.y
          : side === 'left' ? port.x === block.x && next.x < port.x && next.y === port.y
          : side === 'top' ? port.y === block.y && next.y < port.y && next.x === port.x
          : port.y === block.y + block.height && next.y > port.y && next.x === port.x;
        const crossesBlock = points.slice(1).some((point, i) => {
          const previous = points[i];
          if (point.x === previous.x) {
            return point.x > block.x && point.x < block.x + block.width
              && Math.max(point.y, previous.y) > block.y && Math.min(point.y, previous.y) < block.y + block.height;
          }
          return point.y > block.y && point.y < block.y + block.height
            && Math.max(point.x, previous.x) > block.x && Math.min(point.x, previous.x) < block.x + block.width;
        });
        if (!correct || endpoint.side !== side || crossesBlock) errors.push(`${arrow.id}/${end}`);
      }
    }
    return errors;
  });
  expect(invalid).toEqual([]);
});

test('previews a snapped endpoint and shows only a cursor marker inside a block', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('btn-examples-menu').click();
  await page.getByTestId('example-item-fibonacci').click();
  await page.getByTestId('tree-node-A2').click();
  await page.getByText('Последовательность', { exact: true }).click();
  const id = 'flow-a1-fib-seq';
  const path = page.locator('#path-' + id);
  const handle = (await page.getByTestId('endpoint-handle-source-' + id).boundingBox())!;
  const canvas = (await page.getByTestId('idef0-svg-canvas').boundingBox())!;
  const original = await path.getAttribute('d');
  const moveTo = (x: number, y: number) =>
    page.mouse.move(canvas.x + x * canvas.width / 1600, canvas.y + y * canvas.height / 900);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();

  const overlay = page.locator('#draft-endpoint-layer');
  const preview = overlay.locator('path');
  await moveTo(468, 304);
  await expect(overlay.locator('circle')).toBeVisible();
  await expect(preview).toHaveCount(0);
  await expect(path).toHaveAttribute('d', original!);

  await moveTo(530, 304);
  await expect(preview).toBeVisible();
  const points = (await preview.getAttribute('d'))!.match(/-?[\d.]+,-?[\d.]+/g)!;
  expect(new Set(points).size).toBe(points.length);
  await page.mouse.up();
  await expect(overlay).toHaveCount(0);
});
