import { test, expect } from '@playwright/test';
import { clipboardWriteTextInitScript } from '@/tests/testHelpers/e2eMocks';

test.describe('Board Sharing', () => {
  test.beforeEach(async ({ page }) => {
    // eslint-disable-next-line no-console
    page.on('console', (msg) => console.log('PAGE LOG:', msg.text()));
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addStyleTag({
      content:
        '*, *::before, *::after { transition: none !important; animation: none !important; }',
    });
    await page.goto('/');

    await expect(page.locator('.animate-spin').first()).not.toBeVisible({
      timeout: 15000,
    });

    const dashboardVisible = await page.getByTitle('Open Menu').isVisible();
    if (!dashboardVisible) {
      const signInButton = page.getByRole('button', { name: /sign in/i });
      if (await signInButton.isVisible()) {
        await signInButton.click();
      }
    }
    await expect(page.getByTitle('Open Menu')).toBeVisible({ timeout: 15000 });
  });

  test('can share and import a board', async ({ page }) => {
    await page.getByTitle('Open Menu').click();
    await expect(page.getByText('SpartBoard', { exact: true })).toBeVisible();
    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();

    const modal = page.getByRole('dialog', { name: /boards/i });
    await expect(modal).toBeVisible({ timeout: 10000 });

    const firstBoardCard = modal.locator('.group').first();
    await expect(firstBoardCard).toBeVisible({ timeout: 10000 });

    let clipboardText = '';
    await page.exposeFunction('mockWriteText', (text: string) => {
      clipboardText = text;
    });
    await page.addInitScript(clipboardWriteTextInitScript);

    await firstBoardCard.click({ button: 'right' });

    const contextMenu = page.getByRole('menu');
    await expect(contextMenu).toBeVisible({ timeout: 5000 });
    await contextMenu
      .getByRole('menuitem', { name: 'Share', exact: true })
      .click();

    await expect(
      page.getByRole('heading', { name: 'Share board' })
    ).toBeVisible({
      timeout: 15000,
    });
    await page.getByRole('button', { name: /create link/i }).click();

    const shareUrlInput = page.getByLabel('Share link URL');
    await expect(shareUrlInput).toBeVisible({ timeout: 15000 });
    await expect(shareUrlInput).toHaveValue(/\/share\//, { timeout: 15000 });

    if (!clipboardText) {
      clipboardText = await shareUrlInput.inputValue();
    }
    expect(clipboardText).toContain('/share/');

    const shareUrl = clipboardText;
    // eslint-disable-next-line no-console
    console.log('Share URL:', shareUrl);

    await page.goto(shareUrl);

    const importHeading = page.getByRole('heading', {
      name: 'Import shared board',
    });
    await expect(importHeading).toBeVisible({ timeout: 15000 });

    await page.getByRole('button', { name: /import synced board/i }).click();

    await expect(importHeading).not.toBeVisible();

    await page.getByTitle('Open Menu').click();
    await page
      .locator('nav button')
      .filter({ hasText: /Boards/i })
      .click();

    await expect(page.getByText(/\(Synced\)/).first()).toBeVisible({
      timeout: 15000,
    });
  });
});
