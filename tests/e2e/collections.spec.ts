import { test, expect } from '@playwright/test';

test.describe('Collections feature', () => {
  test.beforeEach(async ({ page }) => {
    await page.addStyleTag({
      content:
        '*, *::before, *::after { transition: none !important; animation: none !important; }',
    });

    await page.goto('/');

    await expect(page.getByTitle('Open Menu')).toBeVisible({ timeout: 15000 });
  });

  test('create Collection, add Board, verify modal interaction', async ({
    page,
  }) => {
    await page.getByTitle('Open Menu').click();

    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();

    const modal = page.getByRole('dialog', { name: /boards/i });
    await expect(modal).toBeVisible({ timeout: 10000 });

    await modal.getByRole('button', { name: /new folder/i }).click();
    const nameInput = modal.getByPlaceholder('New folder name');
    await nameInput.fill('Math E2E');
    await nameInput.press('Enter');

    await expect(modal.getByText('Math E2E').first()).toBeVisible({
      timeout: 5000,
    });

    await modal.getByText('Math E2E').first().click();

    await modal.getByRole('button', { name: /new board/i }).click();

    const boardPromptDialog = page.getByRole('dialog', { name: /new board/i });
    await expect(boardPromptDialog).toBeVisible({ timeout: 5000 });

    await boardPromptDialog.getByRole('textbox').fill('Warm-up E2E');
    await boardPromptDialog.getByRole('button', { name: /^create$/i }).click();

    await expect(modal.getByText('Warm-up E2E')).toBeVisible({ timeout: 5000 });
  });
});
