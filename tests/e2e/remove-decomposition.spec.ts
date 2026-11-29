import { expect, test, type Page } from '@playwright/test';
import type { EditorState } from '../../src/core/store/types';

const editorState = (page: Page) => page.evaluate(() =>
  (window as Window & { store: { getState(): EditorState } }).store.getState()
);

test('removes only the selected decomposition branch and restores it with one undo', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('btn-example').click();
  const parentNode = page.getByTestId('tree-node-A2');
  await parentNode.click();
  const parent = await editorState(page);
  const parentBlockId = parent.selectedObjectId!;
  const parentDiagram = parent.project.diagrams.find(diagram => diagram.id === parent.activeDiagramId)!;

  await page.getByTestId('btn-decompose-block').click();
  await page.locator('[data-testid^="block-group-"]').first().click();
  await page.getByTestId('btn-decompose-block').click();
  await parentNode.click();

  const before = await editorState(page);
  expect(before.project.diagrams).toHaveLength(parent.project.diagrams.length + 2);
  await expect(page.getByTestId('btn-decompose-block')).toHaveText('Открыть декомпозицию');
  const remove = page.getByTestId('btn-remove-decomposition');

  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('Удалить декомпозицию блока A2');
    expect(dialog.message()).toContain('всего: 2');
    await dialog.dismiss();
  });
  await remove.click();
  expect((await editorState(page)).project.diagrams).toEqual(before.project.diagrams);

  page.once('dialog', dialog => dialog.accept());
  await remove.click();
  const after = await editorState(page);
  expect(after.project.diagrams).toEqual(parent.project.diagrams);
  expect(after.activeDiagramId).toBe(parentDiagram.id);
  expect(after.selectedObjectId).toBe(parentBlockId);
  expect(after.project.diagrams.find(diagram => diagram.id === parentDiagram.id)?.arrows).toEqual(parentDiagram.arrows);
  await expect(remove).toBeHidden();

  await page.getByTestId('btn-undo').click();
  expect((await editorState(page)).project.diagrams).toEqual(before.project.diagrams);
  await page.getByTestId('btn-redo').click();
  expect((await editorState(page)).project.diagrams).toEqual(parent.project.diagrams);
});
