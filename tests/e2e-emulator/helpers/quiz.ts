import { expect, type Locator, type Page } from '@playwright/test';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';

const OVERRIDES_KEY = 'authBypassFeatureOverrides';

export const QUESTION_PROMPT = 'What is 2 + 2?';

export const setFeatureOverrides = async (
  page: Page,
  overrides: Record<string, boolean>
): Promise<void> => {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    OVERRIDES_KEY,
    JSON.stringify(overrides),
  ] as const);
};

export const teacherFeatureOverrides = (): Record<string, boolean> =>
  Object.fromEntries(
    Object.entries(FEATURE_DEFAULTS)
      .filter(
        ([, feature]) =>
          feature.defaultAccessLevel !== 'public' || !feature.defaultEnabled
      )
      .map(([id]) => [id, false])
  );

export const openBoard = async (page: Page): Promise<void> => {
  await page.goto('/');
  await page.waitForSelector('#dashboard-root', { timeout: 90000 });
  await expect(page.getByTitle('Open Menu')).toBeVisible();
};

const dismissToasts = async (page: Page): Promise<void> => {
  const toasts = page.locator('[data-toast]');
  for (let i = await toasts.count(); i > 0; i--) {
    await toasts
      .first()
      .click({ force: true, timeout: 2000 })
      .catch(() => undefined);
  }
  await expect(toasts)
    .toHaveCount(0, { timeout: 5000 })
    .catch(() => undefined);
};

export const createClass = async (page: Page, name: string): Promise<void> => {
  await page.getByTitle('Open Menu').click();
  await page.getByRole('button', { name: /^My Classes/ }).click();
  await page.getByRole('button', { name: 'New Class', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New Class' });
  await dialog.getByRole('textbox', { name: 'Class Name' }).fill(name);
  await dismissToasts(page);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Close Menu' }).click();
};

export const addQuizWidget = async (page: Page): Promise<Locator> => {
  await page
    .locator('button[data-tool-id="quiz"]')
    .evaluate((el) => (el as HTMLElement).click());
  const library = page.getByRole('region', { name: 'Quiz library' });
  await expect(library).toBeVisible({ timeout: 30000 });
  return library;
};

export interface ChoiceQuestion {
  prompt: string;
  options: [string, string, string, string];
  correct: 'A' | 'B' | 'C' | 'D';
}

export const ADDITION_QUESTION: ChoiceQuestion = {
  prompt: QUESTION_PROMPT,
  options: ['3', '4', '5', '22'],
  correct: 'B',
};

const addChoiceQuestion = async (
  editor: Locator,
  { prompt, options, correct }: ChoiceQuestion
): Promise<void> => {
  await editor.getByRole('button', { name: 'Add', exact: true }).click();
  const promptField = editor.getByRole('textbox', { name: 'Question prompt' });
  await expect(promptField).toBeEmpty();
  await promptField.fill(prompt);
  for (const [index, letter] of ['A', 'B', 'C', 'D'].entries()) {
    await editor
      .getByRole('textbox', { name: `Option ${letter}`, exact: true })
      .fill(options[index]);
  }
  await editor
    .getByRole('radio', { name: `Option ${correct} is correct` })
    .check();
};

export const createQuiz = async (
  page: Page,
  title: string,
  questions: ChoiceQuestion[] = [ADDITION_QUESTION]
): Promise<void> => {
  const editor = page.getByRole('dialog');
  await expect(async () => {
    if (await editor.isVisible()) return;
    const item = page.getByRole('menuitem', { name: 'Create quiz' });
    if (!(await item.isVisible())) {
      await page.getByRole('button', { name: 'New', exact: true }).click();
    }
    await item.click({ timeout: 2000 });
    await expect(editor).toBeVisible({ timeout: 2000 });
  }).toPass();
  await editor.getByRole('textbox', { name: 'Title' }).fill(title);
  for (const question of questions) {
    await addChoiceQuestion(editor, question);
  }
  await expect(editor.getByText('Saved', { exact: true })).toBeVisible();
  await expect(editor.getByText(/Not ready to use yet/)).toHaveCount(0);
  await editor.getByRole('button', { name: 'Close' }).last().click();
  await expect(editor).toBeHidden();
};

export const expectToast = async (page: Page, text: string): Promise<void> => {
  await expect(
    page.locator('[data-toast]').filter({ hasText: text }).first()
  ).toBeVisible();
};

export const rowMenuItems = async (
  page: Page,
  library: Locator
): Promise<string[]> => {
  await library.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  return page.getByRole('menuitem').allInnerTexts();
};

export const rowChipItems = async (
  page: Page,
  library: Locator,
  chip: 'Status' | 'Scores'
): Promise<string[]> => {
  await library
    .getByRole('button', { name: new RegExp(`^${chip} (of|for) `) })
    .click();
  await expect(page.getByRole('menuitemradio').first()).toBeVisible();
  return page.getByRole('menuitemradio').allInnerTexts();
};

export const readJoinCode = async (widget: Locator): Promise<string> => {
  await widget.getByRole('button', { name: 'Join code' }).click();
  const code = widget.getByText(/^[A-Z0-9]{6}$/);
  await expect(code).toBeVisible();
  const text = (await code.innerText()).trim();
  await widget.getByRole('button', { name: 'Back' }).click();
  return text;
};

export const assignQuizToClass = async (
  page: Page,
  library: Locator,
  widget: Locator,
  { title, className }: { title: string; className: string }
): Promise<string> => {
  await library.getByRole('button', { name: 'Assign', exact: true }).click();
  const stepper = page.getByRole('dialog', { name: title });
  await stepper.getByRole('checkbox', { name: new RegExp(className) }).check();
  await stepper.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(stepper).toBeHidden();
  await library
    .getByRole('tabpanel')
    .getByRole('button', { name: 'Monitor', exact: true })
    .click();
  await expect(widget.getByText('Live', { exact: true })).toBeVisible();
  return readJoinCode(widget);
};
