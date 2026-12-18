import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

test('Text Widget scaling verification', async ({ page }) => {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  await page.goto('/');

  await page.getByTitle('Open Tools').click();
  await page.waitForTimeout(500);
  const noteButton = page.getByRole('button', { name: /Note/i }).first();
  await expect(noteButton).toBeVisible();
  await noteButton.click({ force: true });
  await page.mouse.click(0, 0);

  const textWidget = page
    .locator('.widget')
    .filter({ has: page.locator('[contenteditable]') })
    .first();
  await expect(textWidget).toBeVisible({ timeout: 10000 });

  const contentArea = textWidget.locator('[contenteditable]');
  await contentArea.fill('Scaling Test Content');
  await contentArea.blur();

  const style = await contentArea.evaluate((el) => el.getAttribute('style'));
  expect(style).toMatch(
    /font-size: (calc\()?(7\.2cqmin|min\(.*,.*cqmin\))( \* var\(--widget-text-scale, 1\)\))?/
  );

  const vDir = path.join(process.cwd(), 'verification');
  if (!fs.existsSync(vDir)) {
    fs.mkdirSync(vDir);
  }

  const resizeHandle = textWidget
    .locator('.resize-handle')
    .filter({ has: page.locator('svg') })
    .first();

  const box = await textWidget.boundingBox();
  if (box) {
    await page.screenshot({ path: 'verification/text-scaling-base.png' });

    await resizeHandle.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + 600, box.y + 400);
    await page.mouse.up();

    await expect
      .poll(async () => await textWidget.boundingBox())
      .not.toEqual(box);

    await page.screenshot({ path: 'verification/text-scaling-large.png' });
  }

  const finalStyle = await contentArea.evaluate((el) =>
    el.getAttribute('style')
  );
  expect(finalStyle).toMatch(
    /font-size: (calc\()?(7\.2cqmin|min\(.*,.*cqmin\))( \* var\(--widget-text-scale, 1\)\))?/
  );
});
