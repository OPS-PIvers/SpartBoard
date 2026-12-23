import type { Page } from '@playwright/test';

export const dismissWelcomeToast = async (page: Page): Promise<void> => {
  const toast = page
    .locator('[data-toast]')
    .filter({ hasText: 'Welcome! Board created' });
  await toast
    .first()
    .click({ force: true, timeout: 2000 })
    .catch(() => undefined);
  await toast
    .first()
    .waitFor({ state: 'hidden', timeout: 5000 })
    .catch(() => undefined);
};
