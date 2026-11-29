import { readFile } from 'node:fs/promises';
import { expect, test, type FileChooser, type Page } from '@playwright/test';
import type { Project } from '../../src/types/idef0';

async function openTestFile(page: Page, file: Parameters<FileChooser['setFiles']>[0]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('btn-open').click();
  await (await chooser).setFiles(file);
}

test('prevents new duplicate block numbers and diagnoses imported duplicates', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('btn-example').click();
  await page.getByTestId('tree-node-A2').click();
  const number = page.getByTestId('input-block-number');
  await expect(number.locator('option[value="1"]')).toBeDisabled();

  const project = JSON.parse(await readFile('src/assets/example-model.json', 'utf8')) as Project;
  const diagram = project.diagrams.find(diagram => diagram.blocks.length > 1)!;
  diagram.blocks[1].nodeNumber = diagram.blocks[0].nodeNumber;
  project.activeDiagramId = diagram.id;
  await openTestFile(page, {
    name: 'duplicate-number.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });

  await expect(page.getByTestId('status-error-badge')).toHaveText('2');
  await page.getByTestId('status-linter').click();
  await expect(page.getByTestId('diagnostics-panel').getByText('Номер блока A1 повторяется на диаграмме')).toHaveCount(2);
});

test('keeps Ramus export text inside the page and block title inside its rectangle', async ({ page, context }) => {
  await page.goto('/');
  await openTestFile(page, 'tests/fixtures/sample.rsf');
  await expect(page.getByTestId('idef0-svg-canvas')).toContainText('Распознавание рукописных решений задач');

  const exportFile = async (format: 'svg' | 'png') => {
    await page.getByTestId('btn-export').click();
    await page.getByTestId('export-format-' + format).click();
    await page.getByTestId('checkbox-diag-A0').uncheck();
    const download = page.waitForEvent('download');
    await page.getByTestId('btn-do-export').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`));
    return readFile(await file.path());
  };

  const svg = await exportFile('svg');
  const png = await exportFile('png');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3200, 1800]);

  const svgPage = await context.newPage();
  await svgPage.route('**/export.svg', route => route.fulfill({ body: svg, contentType: 'image/svg+xml' }));
  await svgPage.goto('/export.svg');
  const bounds = await svgPage.locator('svg').evaluate((root: SVGSVGElement) => {
    const title = root.querySelector<SVGTextElement>('.block-text')!;
    const block = title.parentElement!.querySelector<SVGRectElement>('rect')!.getBBox();
    const text = title.getBBox();
    const overflow = [...root.querySelectorAll('text')].filter(element => {
      const box = element.getBBox();
      return box.x < 0 || box.y < 0 || box.x + box.width > root.viewBox.baseVal.width
        || box.y + box.height > root.viewBox.baseVal.height;
    });
    return {
      overflowing: overflow.map(element => element.textContent),
      titleInsideBlock: text.x >= block.x && text.x + text.width <= block.x + block.width
        && text.y >= block.y && text.y + text.height <= block.y + block.height,
    };
  });
  expect(bounds).toEqual({ overflowing: [], titleInsideBlock: true });
});

test('keeps the canvas and toolbar available in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 720 });
  await page.goto('/');
  const toolbar = page.getByTestId('header-bar');
  const canvas = page.getByTestId('canvas-viewport');
  const left = page.getByTestId('btn-toggle-left');
  const right = page.getByTestId('btn-toggle-right');

  await expect(page.getByTestId('btn-floating-left-toggle')).toBeVisible();
  await expect(page.getByTestId('btn-floating-right-toggle')).toBeVisible();
  expect(await toolbar.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(760);
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(700);
  await expect(page.locator('[data-testid^="block-group-"]').first()).toBeInViewport();
  await left.click();
  await expect(page.getByTestId('diagram-tree-panel')).toBeVisible();
  await right.click();
  await expect(page.getByTestId('diagram-tree-panel')).toBeHidden();
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(700);
});
