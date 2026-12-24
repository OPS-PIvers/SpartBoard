import { test, expect, type Page } from '@playwright/test';
import {
  addQuizWidget,
  ADDITION_QUESTION,
  assignQuizToClass,
  createClass,
  createQuiz,
  openBoard,
  setFeatureOverrides,
  teacherFeatureOverrides,
  type ChoiceQuestion,
} from './helpers/quiz';
import { stubCallable } from './helpers/callables';

const QUIZ = 'Fractions check';
const QUESTIONS: ChoiceQuestion[] = [
  ADDITION_QUESTION,
  { prompt: 'What is 3 + 3?', options: ['5', '6', '7', '33'], correct: 'B' },
];

const answer = async (
  student: Page,
  question: ChoiceQuestion,
  button: RegExp
): Promise<void> => {
  await expect(student.getByText(question.prompt)).toBeVisible();
  const choice = question.options['ABCD'.indexOf(question.correct)];
  await student.getByRole('button', { name: choice, exact: true }).click();
  await student.getByRole('button', { name: button }).click();
};

test.beforeEach(async ({ page }) => {
  await setFeatureOverrides(page, teacherFeatureOverrides());
  await openBoard(page);
});

test('a student answers and submits a quiz and the teacher sees the score', async ({
  page,
  browser,
}) => {
  await createClass(page, 'Period 1');
  const library = await addQuizWidget(page);
  const widget = page.locator('.widget').first();
  let code = '';

  await test.step('the teacher assigns a quiz to a class', async () => {
    await createQuiz(page, QUIZ, QUESTIONS);
    code = await assignQuizToClass(page, library, widget, {
      title: QUIZ,
      className: 'Period 1',
    });
  });

  const studentContext = await browser.newContext();
  try {
    const student = await studentContext.newPage();
    await stubCallable(student, 'pinLoginV1', { matched: false });

    await test.step('the student joins by PIN', async () => {
      await student.goto('/quiz');
      await student.getByRole('textbox', { name: /^Quiz Code/ }).fill(code);
      await student.getByRole('textbox', { name: 'Your PIN' }).fill('07');
      await student.getByRole('button', { name: 'Join', exact: true }).click();
      await student.getByRole('button', { name: 'Period 1' }).click();
    });

    await test.step('the student answers every question and submits', async () => {
      await answer(student, QUESTIONS[0], /^next$/i);
      await answer(student, QUESTIONS[1], /^review$/i);
      const submit = student.getByRole('button', { name: /^submit quiz$/i });
      await submit.click();
      await expect(submit).toBeHidden();
    });

    await test.step('the teacher monitor shows the submission and score', async () => {
      const status = widget.getByRole('group', { name: 'Student status' });
      await status.getByRole('button', { name: '1 Done' }).click();
      await widget.getByRole('button', { name: 'Scores', exact: true }).click();
      await expect(
        widget.getByText('2/2 · 100%', { exact: true })
      ).toBeVisible();
    });
  } finally {
    await studentContext.close();
  }
});
