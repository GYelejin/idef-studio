import { expect, test } from '@playwright/test';

test('restores code and verification and warns when the model changes', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('idef0_llm_config_v1', JSON.stringify({ apiUrl: location.origin + '/v1' }));
  });

  let requests = 0;
  await page.route('**/v1/chat/completions', async route => {
    requests++;
    const prompt = route.request().postDataJSON().messages.at(-1).content as string;
    const name = /def ([^\s(]+)\(/u.exec(prompt)?.[1];
    const content = prompt.includes('Код на проверку')
      ? '{"verdict":"PASS","issues":[]}'
      : `def ${name}():\n    return 42`;
    await route.fulfill({ json: { choices: [{ message: { content } }] } });
  });

  await page.goto('/');
  const open = page.getByTestId('btn-llm-magic');
  const close = page.getByTitle('Закрыть', { exact: true });
  const start = page.getByTestId('btn-start-generation');
  const verified = page.getByTestId('llm-verified-badge');
  const blockPanel = page.getByTestId('llm-block-panel');
  const stale = page.getByText('Диаграмма изменилась после генерации.', { exact: false });

  await open.click();
  await start.click();
  await expect(verified).toBeVisible({ timeout: 35_000 });
  await close.click();
  await open.click();
  await expect(verified).toBeVisible();
  await expect(blockPanel).toContainText('return 42');

  await close.click();
  await page.reload();
  await open.click();
  await expect(verified).toBeVisible();
  await page.getByTestId('tab-mainpy').click();
  await expect(page.getByRole('status')).toHaveText('AST-проверка прошла');
  await expect(page.locator('pre')).toContainText('return 42');
  expect(requests).toBe(2);

  await close.click();
  await page.locator('[data-testid^="block-group-"]').first().click();
  const x = page.getByTestId('input-block-x');
  await x.fill('550');
  await open.click();
  await expect(stale).toBeHidden();

  await close.click();
  await page.getByTestId('input-block-name').fill('Новая постановка задачи');
  await open.click();
  await expect(stale).toBeVisible();
  await expect(blockPanel).toContainText('return 42');
  await start.click();
  await expect(verified).toBeVisible({ timeout: 35_000 });
  await expect(stale).toBeHidden();
  await expect(blockPanel).toContainText('Новая постановка задачи');
  expect(requests).toBe(4);
});
