import { expect, test } from '@playwright/test';

test('restores a draft after reload and asks before replacing it with an example', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-testid^="block-group-"]').first().click();
  await page.getByTestId('input-block-name').fill('Черновик проверки');
  await expect(page.getByTestId('status-autosave')).toHaveText('Черновик сохранён');

  await page.reload();
  await expect(page.getByTestId('idef0-svg-canvas')).toContainText('Черновик проверки');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByTestId('btn-example').click();
  await expect(page.getByTestId('idef0-svg-canvas')).toContainText('Черновик проверки');

  page.once('dialog', dialog => dialog.accept());
  await page.getByTestId('btn-example').click();
  await expect(page.getByTestId('idef0-svg-canvas')).not.toContainText('Черновик проверки');
  await page.getByTestId('btn-undo').click();
  await expect(page.getByTestId('idef0-svg-canvas')).toContainText('Черновик проверки');
});

test('reports malformed project data and leaves the current diagram open', async ({ page }) => {
  await page.goto('/');
  const canvas = page.getByTestId('idef0-svg-canvas');
  const block = page.locator('[data-testid^="block-group-"]').first();
  const previous = (await block.textContent()) ?? '';
  const projects = [
    [{ id: 'bad', name: 'Пустой', diagrams: [] }, 'Проект не содержит диаграмм'],
    [{ id: 'bad', name: 'Повреждённый', diagrams: [
      { id: 'd1', code: 'A0', blocks: [{ id: 'missing-name', nodeNumber: 0, x: 300, y: 400, width: 300, height: 180 }], arrows: [] },
    ] }, 'Блок missing-name'],
  ] as const;

  for (const [project, error] of projects) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('btn-open').click();
    const dialogComplete = page.waitForEvent('dialog').then(async dialog => {
      expect(dialog.message()).toContain(error);
      await dialog.accept();
    });
    await (await chooser).setFiles({
      name: 'invalid.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await dialogComplete;
    await expect(canvas).toBeVisible();
    await expect(block).toHaveText(previous);
  }
});
