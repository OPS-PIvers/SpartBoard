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
  printedPartChoices,
  sheetRowQuestionIds,
} from './paperImportPlan';
import { mcItemsOf } from './paperPageMap';
import { CHOICE_LETTERS } from './paperSheetLayout';
import { pageMapsForSeat } from './paperSheetVersions';

export interface PaperBubbleRow {
  label: string;
  letters: string[];
  multi: boolean;
  part: number;
}

export interface PaperBubbleEdit {
  question: QuizQuestion;
  options: string[];
  rows: PaperBubbleRow[];
  group?: PaperRowGroup;
  across: boolean;
  partChoices?: readonly number[];
}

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
    const partChoices = printedPartChoices(
      items,
      questionId,
      options,
      batch.versions ? question : undefined
    );
    if (partChoices?.length === 0) return null;
    return {
      question,
      options,
      group,
      across,
      partChoices,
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
      answer,
      edit.partChoices
    );
    return read === null ? [] : Array.isArray(read) ? read : [read];
  });
}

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
    edit.across,
    edit.partChoices
  );
}
