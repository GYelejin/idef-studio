import { expect, test } from '@playwright/test';
import type { EditorStore } from '../../src/core/store';

test('rendered branches and merges meet their trunks, including rounded corners', async ({ page }) => {
  await page.goto('/');
  const menu = page.getByTestId('btn-examples-menu');
  await menu.click();
  const items = page.getByTestId(/^example-item-/);
  const ids = await items.evaluateAll(buttons => buttons.map(b => b.getAttribute('data-testid')!));
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) {
    await page.getByTestId(id).click();
    const diagrams = await page.evaluate(() => {
      const { project } = (window as Window & { store: EditorStore }).store.getState();
      return project.diagrams.filter(d => d.junctions.length > 0);
    });
    for (const diagram of diagrams) {
      await page.evaluate(diagramId => {
        (window as Window & { store: EditorStore }).store.switchDiagram(diagramId);
      }, diagram.id);
      await expect(page.getByTestId(`block-group-${diagram.blocks[0].id}`)).toBeAttached();
      const gaps = await page.evaluate(junctions => {
        const gaps: string[] = [];
        for (const junction of junctions) {
          const trunk = document.querySelector<SVGPathElement>(`#path-${CSS.escape(junction.parentArrowId)}`)!;
          for (const id of junction.childArrowIds) {
            const child = document.querySelector<SVGPathElement>(`#path-${CSS.escape(id)}`)!;
            const end = junction.type === 'branch' ? 0 : child.getTotalLength();
            if (!trunk.isPointInStroke(child.getPointAtLength(end))) gaps.push(id);
          }
        }
        return gaps;
      }, diagram.junctions);
      expect(gaps, `${id} / ${diagram.code}`).toEqual([]);
    }
    await menu.click();
  }
});
