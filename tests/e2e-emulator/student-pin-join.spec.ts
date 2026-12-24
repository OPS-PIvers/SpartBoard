import { test, expect } from '@playwright/test';
import {
  addQuizWidget,
  assignQuizToClass,
  createClass,
  createQuiz,
  openBoard,
  QUESTION_PROMPT,
  setFeatureOverrides,
  teacherFeatureOverrides,
} from './helpers/quiz';
import { stubCallable } from './helpers/callables';

const QUIZ = 'Fractions check';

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
    code = await assignQuizToClass(page, library, widget, {
      title: QUIZ,
      className: 'Period 1',
    });
  });

  const studentContext = await browser.newContext();
  try {
    const student = await studentContext.newPage();
    await stubCallable(student, 'pinLoginV1', { matched: false });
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
    });

    await test.step('the first question reaches the student', async () => {
      await expect(student.getByText(QUESTION_PROMPT)).toBeVisible();
    });
  } finally {
    await studentContext.close();
  }
});
