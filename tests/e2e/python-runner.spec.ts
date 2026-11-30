import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const block = { x: 650, y: 350, width: 300, height: 180 };
    localStorage.setItem('idef0_project_v18', JSON.stringify({
      id: 'python-runner', name: 'Расчёт', description: '', activeDiagramId: 'root',
      diagrams: [
        { id: 'root', code: 'A0', title: 'Расчёт', parentBlockId: null, arrows: [], junctions: [],
          blocks: [{ ...block, id: 'parent', nodeNumber: 0, name: 'Расчёт', decompDiagramId: 'children' }] },
        { id: 'children', code: 'A0', title: 'Декомпозиция', parentBlockId: 'parent', arrows: [], junctions: [],
          blocks: [{ ...block, id: 'child', nodeNumber: 1, name: 'Удвоить' }] },
      ],
    }));
    localStorage.setItem('idef0_llm_config_v1', JSON.stringify({
      apiUrl: window.location.origin + '/v1',
    }));
  });

  let childName: string | undefined;
  let requests = 0;
  await page.route('**/v1/chat/completions', async (route) => {
    const { messages } = route.request().postDataJSON();
    const prompt = messages.at(-1).content as string;
    const name = /def ([^\s(]+)\(/u.exec(prompt)?.[1];
    requests++;
    const content = prompt.includes('Код на проверку')
      ? '{"verdict":"PASS","issues":[]}'
      : childName
        ? `def ${name}(value, extra=""):\n    return ${childName}(value + extra if extra else value)`
        : `def ${name}(value):
    if value == "large":
        return list(range(120))
    if value == "missing":
        import package_that_does_not_exist
    if value == "loop":
        while True:
            pass
    if value == "network":
        from js import XMLHttpRequest
        request = XMLHttpRequest.new()
        request.open("GET", "${route.request().url().replace('/v1/chat/completions', '/')}", False)
        request.send()
    print("received", value)
    return value * 2`;
    if (name && !childName) childName = name;
    await route.fulfill({ json: { choices: [{ message: { content } }] } });
  });

  await page.goto('/');
  await page.getByTestId('btn-llm-magic').click();
  await page.getByTestId('btn-start-generation').click();
  await expect(page.getByTestId('llm-verified-badge')).toBeVisible({ timeout: 35_000 });
  expect(requests).toBe(4);
});

test('runs a generated function in the browser', async ({ page }) => {
  await page.getByText('Пробный запуск', { exact: true }).click();
  const args = page.getByLabel('Аргументы (JSON)');
  const run = page.getByRole('button', { name: 'Запустить', exact: true });
  const alert = page.getByRole('alert');

  await args.fill('{"value": 21}');
  await run.click();
  await expect(page.getByText('42', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('received 21', { exact: true })).toBeVisible();

  await args.fill('["missing"]');
  await run.click();
  await expect(alert).toContainText("ModuleNotFoundError: No module named 'package_that_does_not_exist'");

  await args.fill('["network"]');
  await run.click();
  await expect(alert).toContainText('NetworkError');

  await args.fill('["loop"]');
  await run.click();
  await expect(page.getByText('Выполняется…', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Остановить', exact: true }).click();
  await expect(alert).toHaveText('Запуск остановлен.');

  await args.fill('[15]');
  await run.click();
  await expect(page.getByText('30', { exact: true })).toBeVisible({ timeout: 15_000 });
  await args.fill('["large"]');
  await run.click();
  const panel = page.getByTestId('llm-block-panel');
  const result = panel.locator('.python-run-output pre');
  const code = panel.locator('pre').filter({ hasText: /def .+\(value, extra=/u });
  await expect(result).toContainText('119', { timeout: 15_000 });
  expect(await result.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  expect(await code.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  await code.scrollIntoViewIfNeeded();
  expect(await panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(code).toBeInViewport();
});

test('runs main.py with interactive input', async ({ page }) => {
  const run = page.getByRole('button', { name: 'Запустить', exact: true });
  const alert = page.getByRole('alert');
  await page.getByTestId('tab-mainpy').click();
  await page.getByText('Запуск main.py', { exact: true }).click();
  await page.clock.install();
  await run.click();
  const first = page.getByRole('textbox', { name: /Введите значение для value/ });
  const second = page.getByRole('textbox', { name: /Введите значение для extra/ });
  await expect(first).toBeVisible({ timeout: 15_000 });
  await expect(second).toBeHidden();
  await page.clock.fastForward(25_000);
  await expect(first).toBeVisible();
  await first.fill('ab');
  await first.press('Enter');
  await second.fill('cd');
  await second.press('Enter');
  await expect(page.locator('.python-run-output pre')).toContainText('abcdabcd', { timeout: 15_000 });

  await run.click();
  await first.fill('ab');
  await first.press('Enter');
  await expect(second).toBeVisible();
  await second.press('Enter');
  await expect(page.locator('.python-run-output pre')).toContainText('abab', { timeout: 15_000 });

  await run.click();
  await expect(first).toBeVisible();
  await page.getByRole('button', { name: 'Остановить', exact: true }).click();
  await expect(alert).toHaveText('Запуск остановлен.');
  await expect(first).toBeHidden();

  await run.click();
  await first.fill('lo');
  await first.press('Enter');
  await second.fill('op');
  await second.press('Enter');
  const terminal = page.locator('.python-run-output pre').filter({ hasText: 'op' });
  await expect(terminal).toContainText(/Введите значение для extra: op/);
  await page.clock.fastForward(21_000);
  await expect(alert).toContainText('После получения ввода программа не завершилась');
  await expect(terminal).toContainText(/Введите значение для extra: op/);
  await expect(second).toBeHidden();
});

test('runs main.py with pre-entered input when interactive input is unavailable', async ({ page }) => {
  await page.evaluate(() => Reflect.deleteProperty(WebAssembly, 'Suspending'));
  await page.getByTestId('tab-mainpy').click();
  await page.getByText('Запуск main.py', { exact: true }).click();
  await page.getByLabel('Ввод программы').fill('ab\ncd');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();
  await expect(page.locator('.python-run-output pre')).toContainText('abcdabcd', { timeout: 15_000 });
});
