import type {
  PaperBatch,
  PaperRowGroup,
  QuizData,
  QuizQuestion,
} from '@/types';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import {
  groupAnswerText,
  groupRowBubbles,
  printedOptionsFor,
  sheetRowQuestionIds,
} from './paperImportPlan';
import { mcItemsOf } from './paperPageMap';
import { CHOICE_LETTERS } from './paperSheetLayout';
import { pageMapsForSeat } from './paperSheetVersions';

/** One printed bubble row of a question, as the import review shows it. */
export interface PaperBubbleRow {
  label: string;
  letters: string[];
  multi: boolean;
  part: number;
}

/** What a teacher needs to re-bubble one paper question in the grader. */
export interface PaperBubbleEdit {
  question: QuizQuestion;
  options: string[];
  rows: PaperBubbleRow[];
  group?: PaperRowGroup;
  across: boolean;
}

/** The bubble rows a seat's sheet printed for one question; null when it printed none. */
export function paperBubbleEdit(
  quiz: QuizData,
  batch: PaperBatch,
  seat: number,
  questionId: string
): PaperBubbleEdit | null {
  const question = quiz.questions.find((q) => q.id === questionId);
  if (!question) return null;
  const options = printedOptionsFor(batch, question, questionId);
  const sheetChoices = batch.choiceCount ?? 2;
  const maps = batch.versions ? pageMapsForSeat(batch, seat) : batch.pageMaps;
  if (batch.layoutVersion === 2 && maps) {
    const items = maps
      .flatMap(mcItemsOf)
      .filter((item) => item.questionId === questionId)
      .sort((a, b) => a.sheetRow - b.sheetRow);
    if (items.length === 0) return null;
    const group = items[0].group;
    const across = !!items[0].across;
    return {
      question,
      options,
      group,
      across,
      rows: items.map((item) => ({
        label:
          item.group && item.group !== 'all'
            ? `${item.label}.${(item.part ?? 0) + 1}`
            : item.label,
        letters: Array.from({ length: item.choices ?? sheetChoices }, (_, c) =>
          item.across && item.group === 'order'
            ? String(c + 1)
            : CHOICE_LETTERS[c]
        ),
        multi: item.group === 'all',
        part: item.part ?? 0,
      })),
    };
  }
  const row = sheetRowQuestionIds(quiz, batch).indexOf(questionId);
  if (row < 0) return null;
  return {
    question,
    options,
    across: false,
    rows: [
      {
        label: String(quiz.questions.indexOf(question) + 1),
        letters: CHOICE_LETTERS.slice(0, sheetChoices),
        multi: false,
        part: 0,
      },
    ],
  };
}

const indexOf = (options: readonly string[], text: string): number => {
  const i = options.indexOf(text);
  if (i >= 0) return i;
  const wanted = normalizeAnswer(text);
  return options.findIndex((o) => normalizeAnswer(o) === wanted);
};

/** The bubbles each row stands for in a stored answer. */
export function bubblesOfAnswer(
  edit: PaperBubbleEdit,
  answer: string
): number[][] {
  if (!edit.group) {
    const i = answer.trim() ? indexOf(edit.options, answer) : -1;
    return edit.rows.map(() => (i >= 0 ? [i] : []));
  }
  const group = edit.group;
  return edit.rows.map((row) => {
    const read = groupRowBubbles(
      edit.question,
      edit.options,
      group,
      row.part,
      edit.across,
      answer
    );
    return read === null ? [] : Array.isArray(read) ? read : [read];
  });
}

/** The answer text a set of bubbles spells, the way the import writes it. */
export function answerOfBubbles(
  edit: PaperBubbleEdit,
  bubbles: readonly (readonly number[])[]
): string {
  if (!edit.group) {
    const c = bubbles[0]?.[0];
    return c === undefined ? '' : (edit.options[c] ?? CHOICE_LETTERS[c] ?? '');
  }
  return groupAnswerText(
    edit.question,
    edit.options,
    edit.group,
    edit.rows.map((row, i) => ({
      part: row.part,
      choice: row.multi ? null : (bubbles[i]?.[0] ?? null),
      ...(row.multi ? { marked: [...(bubbles[i] ?? [])] } : {}),
    })),
    edit.across
  );
}
