import { APP_NAME } from '@/config/constants';
import { test, expect } from '@playwright/test';

test.describe(APP_NAME, () => {
  test.beforeEach(async ({ page }) => {
    await page.addStyleTag({
      content:
        '*, *::before, *::after { transition: none !important; animation: none !important; }',
    });
    await page.goto('/');
  });

  test('has title', async ({ page }) => {
    await expect(page).toHaveTitle(new RegExp(APP_NAME, 'i'));
  });

  test('can open sidebar and view widgets', async ({ page }) => {
    const menuButton = page.getByTitle('Open Menu');
    await expect(menuButton).toBeVisible();
    await menuButton.click();

    await expect(page.getByText(APP_NAME, { exact: true })).toBeVisible();

    await expect(page.getByText('Workspace')).toBeVisible();
  });

  test('can add a Clock widget', async ({ page }) => {
    const openToolsButton = page.getByTitle('Open Tools');
    await expect(openToolsButton).toBeVisible();
    await openToolsButton.click();

    await page.waitForTimeout(500);

    const clockButton = page.getByRole('button', { name: /Clock/i }).first();
    await expect(clockButton).toBeVisible();
    await clockButton.click({ force: true });

    const widget = page.locator('.widget').first();
    await expect(widget).toBeVisible({ timeout: 10000 });

    await expect(widget.getByText(':').first()).toBeVisible();
  });
});
