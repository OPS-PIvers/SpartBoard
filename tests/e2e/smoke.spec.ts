import { APP_NAME } from '@/config/constants';
import { test, expect } from '@playwright/test';

test('has title', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(new RegExp(APP_NAME));
});

test('dashboard loads and shows sidebar button', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByTitle('Open Menu')).toBeVisible();
});
