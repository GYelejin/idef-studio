import { expect, test } from '@playwright/test';

test('checks Python AST before audit and after assembling main.py', async ({ page }) => {
  const requests: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('idef0_llm_config_v1', JSON.stringify({
      apiUrl: window.location.origin + '/v1',
    }));
  });

  let name: string | undefined;
  await page.route('**/v1/chat/completions', async (route) => {
    const { messages } = route.request().postDataJSON();
    const prompt = messages.at(-1).content as string;
    requests.push(prompt);
    if (requests.length === 1) {
      name = /def ([^\s(]+)\(/u.exec(prompt)?.[1];
    }
    const responses = [
      `def ${name}()\n    return 1`,
      `def ${name}():\n    # return\n    pass`,
      `def ${name}():\n    import package_that_does_not_exist\n    return 1`,
      '{"verdict":"PASS","issues":[]}',
    ];

    await route.fulfill({
      json: { choices: [{ message: { content: responses[requests.length - 1] } }] },
      headers: { 'access-control-allow-origin': '*' },
    });
  });

  await page.setViewportSize({ width: 950, height: 900 });
  await page.goto('/');
  await page.evaluate(() => {
    const editor = (window as unknown as { store: import('../../src/core/store').EditorStore }).store;
    const block = editor.getActiveDiagram()!.blocks[0];
    editor.updateBlock(block.id, { name: 'Заполнение случайным образом матрицы последовательными без повторений числами Фибоначчи' });
  });
  await page.getByTestId('btn-llm-magic').click();
  await page.getByTestId('btn-start-generation').click();
  const verified = page.getByTestId('llm-verified-badge');
  await expect(verified).toBeVisible({ timeout: 35_000 });
  const copy = page.getByRole('button', { name: 'Копировать', exact: true });
  await expect(copy).toBeVisible();
  const badgeBox = (await verified.boundingBox())!;
  const copyBox = (await copy.boundingBox())!;
  expect(copyBox.x - (badgeBox.x + badgeBox.width)).toBeGreaterThanOrEqual(8);
  expect(Math.abs(badgeBox.y + badgeBox.height / 2 - copyBox.y - copyBox.height / 2)).toBeLessThan(1);
  expect(requests).toHaveLength(4);
  expect(requests[1]).toContain('Строка 1, столбец');
  expect(requests[2]).toContain('отсутствует оператор return');
  expect(requests[3]).toContain('Код на проверку');

  await page.getByTestId('tab-mainpy').click();
  await expect(page.getByRole('status')).toHaveText('AST-проверка прошла');
});

test('shows AST diagnostics on hover over the warning badge', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('idef0_llm_config_v1', JSON.stringify({
      apiUrl: window.location.origin + '/v1',
    }));
  });
  await page.route('**/v1/chat/completions', async (route) => {
    await route.fulfill({
      json: { choices: [{ message: { content: 'def broken()\n    return 1' } }] },
    });
  });

  await page.goto('/');
  await page.getByTestId('btn-llm-magic').click();
  await page.getByTestId('btn-start-generation').click();
  const badge = page.getByTestId('llm-warning-badge');
  await expect(badge).toBeVisible({ timeout: 35_000 });
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toBeHidden();
  await badge.hover();
  await expect(tooltip).toContainText('AST-проверка');
  await expect(tooltip).toContainText('Строка 1, столбец');
  await expect(tooltip).toBeVisible();
});
