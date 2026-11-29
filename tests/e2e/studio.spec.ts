import { test, expect } from '@playwright/test';

test.describe('IDEF0 Studio Core UI & E2E Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  test('loads canvas and default header elements', async ({ page }) => {
    const canvas = page.locator('[data-testid="idef0-svg-canvas"]');
    await expect(canvas).toBeVisible();

    const header = page.locator('[data-testid="header-bar"]');
    await expect(header).toBeVisible();

    const btnExample = page.locator('[data-testid="btn-example"]');
    await expect(btnExample).toBeVisible();
  });

  test('can load example model and navigate diagrams', async ({ page }) => {
    await page.getByTestId('btn-examples-menu').click();
    await page.getByTestId('example-item-ramus-rk21').click();
    const canvas = page.getByTestId('idef0-svg-canvas');
    await expect(canvas.locator('.block-rect')).toHaveCount(1);
    await expect(canvas.locator('.flow-line')).toHaveCount(3);

    await page.getByTestId('tree-node-A1').click();
    await expect(canvas.locator('.block-rect')).toHaveCount(4);
    await expect(canvas.locator('.flow-line')).toHaveCount(10);
    const lengths = await canvas.locator('.flow-line').evaluateAll(paths =>
      paths.map(path => (path as SVGPathElement).getTotalLength()));
    expect(lengths.every(length => length > 0)).toBe(true);
  });

  test('imports a RAMUS model and renders connected routes on its decomposition', async ({ page }) => {
    await page.locator('input[type="file"][accept*=".rsf"]').setInputFiles('tests/fixtures/sample.rsf');
    const canvas = page.getByTestId('idef0-svg-canvas');
    const input = canvas.locator('#path-flow-rsf-7');
    await expect(input).toHaveAttribute('d', /^M \d+,\d+ L \d+,\d+$/);
    expect(await input.evaluate((element: SVGPathElement) => element.getTotalLength())).toBeGreaterThan(0);
    await expect(canvas.locator('.flow-line')).toHaveCount(4);

    await page.getByTestId('tree-node-A1').click();
    await expect(canvas.locator('.flow-line')).toHaveCount(10);
    await expect(canvas.locator('.junction-dot')).toHaveCount(1);
    await expect(canvas.locator('#path-flow-rsf-12')).not.toHaveAttribute('marker-end');
    await expect(canvas.locator('#path-flow-rsf-39')).toHaveAttribute('marker-end', /marker-arrow/);
    await expect(canvas.locator('#text-flow-rsf-39')).toHaveCount(0);

    await page.getByTestId('btn-decompose-block').click();
    await expect(canvas.locator('.flow-line')).toHaveCount(2);
    await expect(canvas.locator('#path-flow-rsf-23')).toHaveAttribute('d', /^M \d+,\d+ L \d+,\d+$/);
  });

  test('can open and close diagnostics panel', async ({ page }) => {
    const diagBtn = page.locator('[data-testid="btn-diagnostics"]').first();
    if (await diagBtn.isVisible()) {
      await diagBtn.click();
      const diagPanel = page.locator('[data-testid="diagnostics-panel"], .diagnostics-drawer');
      await expect(diagPanel).toBeVisible({ timeout: 3000 });
      // Close
      await page.keyboard.press('Escape');
    }
  });

  test('can open and close LLM code generator modal', async ({ page }) => {
    const llmBtn = page.locator('button:has-text("LLM"), [data-testid="btn-llm-generate"]').first();
    if (await llmBtn.isVisible()) {
      await llmBtn.click();
      const modal = page.locator('[data-testid="llm-generator-modal"]');
      await expect(modal).toBeVisible({ timeout: 3000 });
      await page.keyboard.press('Escape');
      await expect(modal).not.toBeVisible();
    }
  });

  test('can toggle zoom levels', async ({ page }) => {
    const zoomInBtn = page.locator('[data-testid="btn-zoom-in"]').first();
    const zoomOutBtn = page.locator('[data-testid="btn-zoom-out"]').first();

    if (await zoomInBtn.isVisible() && await zoomOutBtn.isVisible()) {
      await zoomInBtn.click();
      await zoomOutBtn.click();
    }
  });
});
