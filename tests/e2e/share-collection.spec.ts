import { test, expect } from '@playwright/test';

test.describe('Collections — share + import (Copy mode)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addStyleTag({
      content:
        '*, *::before, *::after { transition: none !important; animation: none !important; }',
    });
    await page.goto('/');
    await expect(page.getByTitle('Open Menu')).toBeVisible({ timeout: 15000 });
  });

  test('host shares a Collection in Copy mode + recipient imports it', async ({
    page,
  }) => {
    await page.getByTitle('Open Menu').click();
    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();
    const modal = page.getByRole('dialog', { name: /boards/i });

    await modal.getByRole('button', { name: /new folder/i }).click();
    await modal.getByPlaceholder('New folder name').fill('Share Test Coll');
    await modal.getByPlaceholder('New folder name').press('Enter');
    await modal.getByText('Share Test Coll').first().click();

    for (const name of ['Share-A', 'Share-B']) {
      await modal.getByRole('button', { name: /new board/i }).click();
      const bPrompt = page.getByRole('dialog', { name: /new board/i });
      await bPrompt.getByRole('textbox').fill(name);
      await bPrompt.getByRole('button', { name: /^create$/i }).click();
    }

    await modal.getByText(/^all boards$/i).click();

    const collCard = modal
      .locator('.group')
      .filter({ hasText: 'Share Test Coll' })
      .first();
    await expect(collCard).toBeVisible({ timeout: 5000 });
    await collCard.click({ button: 'right' });
    const ctxMenu = page.getByRole('menu');
    await expect(ctxMenu).toBeVisible({ timeout: 5000 });
    await ctxMenu.getByRole('menuitem', { name: /share folder/i }).click();

    const shareDialog = page.getByRole('dialog', { name: /share folder/i });
    await expect(shareDialog).toBeVisible({ timeout: 5000 });
    await shareDialog.getByRole('button', { name: /^make a copy/i }).click();
    await shareDialog.getByRole('button', { name: /create link/i }).click();

    const urlInput = shareDialog.getByLabel('Share folder URL');
    await expect(urlInput).toBeVisible({ timeout: 10000 });
    await expect(urlInput).toHaveValue(/\/share-collection\//);
    const shareUrl = await urlInput.inputValue();
    await page.keyboard.press('Escape');

    await page.goto(shareUrl);
    const importDialog = page.getByRole('dialog', {
      name: /import shared folder/i,
    });
    await expect(importDialog).toBeVisible({ timeout: 10000 });
    await expect(importDialog.getByText('Share Test Coll')).toBeVisible();

    await importDialog
      .getByRole('button', { name: /^import folder$/i })
      .click();

    await expect(importDialog).not.toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Share-A \(Imported\)/i).first()).toBeVisible({
      timeout: 10000,
    });
  });
});
