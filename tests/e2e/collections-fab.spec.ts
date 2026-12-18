import { test, expect } from '@playwright/test';

test.describe('Collections — FAB + Breadcrumb + app-open', () => {
  test.beforeEach(async ({ page }) => {
    await page.addStyleTag({
      content:
        '*, *::before, *::after { transition: none !important; animation: none !important; }',
    });
    await page.goto('/');
    await expect(page.getByTitle('Open Menu')).toBeVisible({ timeout: 15000 });
  });

  test('breadcrumb chip shows the active Collection and Board name', async ({
    page,
  }) => {
    await page.getByTitle('Open Menu').click();
    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();
    const modal = page.getByRole('dialog', { name: /boards/i });
    await modal.getByRole('button', { name: /new board/i }).click();
    const prompt = page.getByRole('dialog', { name: /new board/i });
    await prompt.getByRole('textbox').fill('Breadcrumb E2E');
    await prompt.getByRole('button', { name: /^create$/i }).click();
    await page.keyboard.press('Escape');

    const chip = page
      .locator('button')
      .filter({ hasText: /No Folder/i })
      .filter({ hasText: /Breadcrumb E2E/i });
    await expect(chip.first()).toBeVisible({ timeout: 10000 });
  });

  test('FAB Collections button opens the Collection switcher', async ({
    page,
  }) => {
    await page.getByTitle('Open Menu').click();
    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();
    const modal = page.getByRole('dialog', { name: /boards/i });

    await modal.getByRole('button', { name: /new folder/i }).click();
    await modal.getByPlaceholder('New folder name').fill('Coll One');
    await modal.getByPlaceholder('New folder name').press('Enter');

    await modal.getByRole('button', { name: /new folder/i }).click();
    await modal.getByPlaceholder('New folder name').fill('Coll Two');
    await modal.getByPlaceholder('New folder name').press('Enter');

    await modal.getByText('Coll Two').first().click();
    for (const name of ['FAB-A', 'FAB-B']) {
      await modal.getByRole('button', { name: /new board/i }).click();
      const bPrompt = page.getByRole('dialog', { name: /new board/i });
      await bPrompt.getByRole('textbox').fill(name);
      await bPrompt.getByRole('button', { name: /^create$/i }).click();
    }

    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible({ timeout: 5000 });

    await page.getByLabel('Select folder').click();

    await expect(
      page.getByRole('menuitem', { name: /no folder/i })
    ).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole('menuitem', { name: 'Coll One' })
    ).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: 'Coll Two' })
    ).toBeVisible();
  });
});
