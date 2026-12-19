import { test, expect } from '@playwright/test';

test.describe('Collections — save + instantiate via template (Plan 4)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addStyleTag({
      content:
        '*, *::before, *::after { transition: none !important; animation: none !important; }',
    });
    await page.goto('/');
    await expect(page.getByTitle('Open Menu')).toBeVisible({ timeout: 15000 });
  });

  test('admin saves a Collection as template and instantiates it from the picker', async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.getByTitle('Open Menu').click();
    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();
    const modal = page.getByRole('dialog', { name: /boards/i });
    await expect(modal).toBeVisible({ timeout: 10000 });

    await modal.getByRole('button', { name: /new folder/i }).click();
    await modal.getByPlaceholder('New folder name').fill('Plan 4 Test');
    await modal.getByPlaceholder('New folder name').press('Enter');

    await modal.getByText('Plan 4 Test').first().click();
    for (const name of ['Welcome', 'Math']) {
      await modal.getByRole('button', { name: /new board/i }).click();
      const bPrompt = page.getByRole('dialog', { name: /new board/i });
      await bPrompt.getByRole('textbox').fill(name);
      await bPrompt.getByRole('button', { name: /^create$/i }).click();
      await expect(modal.getByText(name).first()).toBeVisible({
        timeout: 5000,
      });
    }

    await modal.getByText(/^all boards$/i).click();
    const collCard = modal
      .locator('.group')
      .filter({ hasText: 'Plan 4 Test' })
      .first();
    await expect(collCard).toBeVisible({ timeout: 5000 });

    await collCard.click({ button: 'right' });
    const ctxMenu = page.getByRole('menu');
    await expect(ctxMenu).toBeVisible({ timeout: 5000 });
    await ctxMenu.getByRole('menuitem', { name: /save as template/i }).click();

    const saveDialog = page.getByRole('dialog', {
      name: /save folder as template/i,
    });
    await expect(saveDialog).toBeVisible({ timeout: 5000 });

    await saveDialog
      .getByPlaceholder(/e\.g\. Morning Routine/i)
      .fill('Plan 4 Template');
    await saveDialog
      .getByRole('button', { name: /save new template/i })
      .click();

    await expect(
      saveDialog.getByText(/Plan 4 Template.*saved|saved.*Plan 4 Template/i)
    ).toBeVisible({ timeout: 5000 });

    await saveDialog.click({ position: { x: 10, y: 10 } });
    await expect(saveDialog).not.toBeVisible({ timeout: 5000 });

    await page.waitForSelector(
      '[role="dialog"][aria-labelledby="boards-modal-title"] button:has-text("from Template")',
      { timeout: 5000 }
    );
    await page.evaluate(() => {
      const dialog = document.querySelector(
        '[role="dialog"][aria-labelledby="boards-modal-title"]'
      );
      if (!dialog) return;
      const btn = Array.from(dialog.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('from Template')
      );
      if (btn) btn.click();
    });

    await expect(page.getByText(/create from template/i).first()).toBeVisible({
      timeout: 5000,
    });
    await expect(
      page.getByRole('button', { name: /plan 4 template/i })
    ).toBeVisible({ timeout: 5000 });

    await page.getByRole('button', { name: /plan 4 template/i }).click();

    await expect(
      page.getByText(/create from template/i).first()
    ).not.toBeVisible({ timeout: 10000 });
    const collectionCardTitles = modal
      .locator('.text-sm.font-bold')
      .filter({ hasText: 'Plan 4 Test' });
    await expect(collectionCardTitles).toHaveCount(2, { timeout: 10000 });
  });
});
