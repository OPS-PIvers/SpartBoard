import { test, expect } from '@playwright/test';
import {
  addQuizWidget,
  createClass,
  createQuiz,
  openBoard,
  readJoinCode,
  setFeatureOverrides,
  teacherFeatureOverrides,
} from './helpers/quiz';

const QUIZ = 'Fractions check';
const PROMPT = 'What is 2 + 2?';

test.beforeEach(async ({ page }) => {
  await setFeatureOverrides(page, teacherFeatureOverrides());
  await openBoard(page);
});

test('a student joins a quiz by PIN and reaches the first question', async ({
  page,
  browser,
}) => {
  await createClass(page, 'Period 1');
  const library = await addQuizWidget(page);
  const widget = page.locator('.widget').first();
  let code = '';

  await test.step('the teacher assigns a quiz to a class', async () => {
    await createQuiz(page, QUIZ);
    await library.getByRole('button', { name: 'Assign', exact: true }).click();
    const stepper = page.getByRole('dialog', { name: QUIZ });
    await stepper.getByRole('checkbox', { name: /Period 1/ }).check();
    await stepper.getByRole('button', { name: 'Assign', exact: true }).click();
    await expect(stepper).toBeHidden();
    await library
      .getByRole('tabpanel')
      .getByRole('button', { name: 'Monitor', exact: true })
      .click();
    await expect(widget.getByText('Live', { exact: true })).toBeVisible();
    code = await readJoinCode(widget);
  });

  const studentContext = await browser.newContext();
  const student = await studentContext.newPage();
  await student.route('**/pinLoginV1', (route) =>
    route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
      },
      json: { result: { matched: false } },
    })
  );
  const codeField = student.getByRole('textbox', { name: /^Quiz Code/ });
  const join = student.getByRole('button', { name: 'Join', exact: true });

  await test.step('a wrong code shows an error', async () => {
    await student.goto('/quiz');
    await codeField.fill(code === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ');
    await student.getByRole('textbox', { name: 'Your PIN' }).fill('07');
    await join.click();
    await expect(
      student.getByText('No active quiz found with that code.')
    ).toBeVisible();
  });

  await test.step('the right code gets the student in', async () => {
    await codeField.fill(code);
    await join.click();
    await student.getByRole('button', { name: 'Period 1' }).click();
    await expect(codeField).toBeHidden();
  });

  await test.step('the first question reaches the student', async () => {
    await expect(student.getByText(PROMPT)).toBeVisible();
  });

  await studentContext.close();
});
