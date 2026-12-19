import { expect, test } from '@playwright/test';
import { mkdirSync } from 'fs';

test('Dice Widget 10x Enhancement Verification', async ({ page }) => {
  mkdirSync('verification', { recursive: true });
  await page.goto('/');

  const menuButton = page.getByTitle('Open Menu');
  await expect(menuButton).toBeVisible({ timeout: 15000 });

  if (await page.getByText("Let's get started").isVisible()) {
    while (
      await page.getByRole('button', { name: /Next|Get Started/i }).isVisible()
    ) {
      await page.getByRole('button', { name: /Next|Get Started/i }).click();
      await page.waitForTimeout(500);
    }
  }

  const openToolsButton = page.getByTitle('Open Tools');
  if (await openToolsButton.isVisible()) {
    await openToolsButton.click();
  }

  const diceButton = page.getByRole('button', { name: /Dice/i }).first();
  await expect(diceButton).toBeVisible({ timeout: 10000 });

  await diceButton.click({ force: true });

  const diceFaces = page.locator('[data-testid="dice-face"]');
  await expect(diceFaces.first()).toBeVisible({ timeout: 15000 });
  await expect(diceFaces).toHaveCount(1);

  await page.screenshot({ path: 'verification/dice_10x.png' });
});
