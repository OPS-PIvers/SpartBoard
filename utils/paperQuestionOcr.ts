import type { QuizData, QuizQuestion } from '@/types';
import { matchQuestionOpening } from '@/utils/questionNumbering';
import {
  fillSavedQuizKey,
  type SavedKeyFill,
} from './quizDocumentImport/savedQuizKey';
import type { KeyItem } from './quizDocumentImport/types';
import { CHOICE_LETTERS } from './paperSheetLayout';
import { isPlaceholderLetterChoices } from './paperSheetPlan';
import { questionFromRows } from './quizChoiceRows';

const OPTION = /^\s*\(?[A-Ea-e][.)]\s|^\s*\([A-Ea-e]\)\s*/;
const PLACEHOLDER = /^Question \d+$/;

export interface OcrQuestionParse {
  byNumber: Record<number, string>;
  missing: number[];
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

export function parseNumberedQuestions(
  text: string,
  expectedCount: number
): OcrQuestionParse {
  const byNumber: Record<number, string> = {};
  let current: number | null = null;
  let inOptions = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const opening = matchQuestionOpening(line);
    if (opening) {
      const n = opening.number;
      const last = current ?? 0;
      if (n > last && n <= expectedCount) {
        current = n;
        inOptions = false;
        byNumber[n] = tidy(opening.text);
        continue;
      }
    }
    if (current === null) continue;
    if (OPTION.test(line)) {
      inOptions = true;
      continue;
    }
    if (inOptions) continue;
    byNumber[current] = tidy(`${byNumber[current]} ${line}`);
  }
  const missing: number[] = [];
  for (let n = 1; n <= expectedCount; n += 1) {
    if (!byNumber[n]) missing.push(n);
  }
  return { byNumber, missing };
}

export const isPlaceholderQuestion = (text: string): boolean =>
  PLACEHOLDER.test(text.trim());

export function applyQuestionText(
  quiz: QuizData,
  textByRow: Readonly<Record<number, string>>,
  now: number
): QuizData {
  let changed = false;
  const questions = quiz.questions.map((q, i) => {
    const next = textByRow[i + 1];
    if (next === undefined || !next.trim() || next === q.text) return q;
    changed = true;
    return { ...q, text: next.trim() };
  });
  return changed ? { ...quiz, questions, updatedAt: now } : quiz;
}

export interface QuestionFill {
  text: string;
  options?: string[];
  correctAnswer?: string;
}

export function applyQuestionFill(
  quiz: QuizData,
  fillByRow: Readonly<Record<number, QuestionFill>>,
  now: number
): QuizData {
  let changed = false;
  const questions = quiz.questions.map((q, i) => {
    const fill = fillByRow[i + 1];
    if (!fill || !fill.text.trim()) return q;

    const next = { ...q, text: fill.text.trim() };
    const options = fill.options?.filter((o) => o.trim());
    if (options && options.length > 0) {
      const wanted = fill.correctAnswer?.trim().toLowerCase() ?? '';
      const answerAt = wanted
        ? options.findIndex((o) => o.trim().toLowerCase() === wanted)
        : -1;
      const answer = answerAt === -1 ? '' : options[answerAt];
      const stored = questionFromRows(
        options.map((text, at) => ({ text, correct: at === answerAt })),
        false
      );
      next.type = 'MC';
      next.correctAnswer = answer;
      next.incorrectAnswers = options.filter((_o, at) => at !== answerAt);
      next.paperOwnTest = true;
      if (stored.optionOrder) {
        next.optionOrder = stored.optionOrder;
      } else {
        delete next.optionOrder;
      }
      if (answer) delete next.needsKey;
      else next.needsKey = true;
    }

    if (
      next.text === q.text &&
      next.type === q.type &&
      next.correctAnswer === q.correctAnswer &&
      next.incorrectAnswers.join('\u0000') ===
        q.incorrectAnswers.join('\u0000') &&
      (next.optionOrder ?? []).join() === (q.optionOrder ?? []).join() &&
      next.paperOwnTest === q.paperOwnTest &&
      next.needsKey === q.needsKey
    ) {
      return q;
    }
    changed = true;
    return next;
  });
  return changed ? { ...quiz, questions, updatedAt: now } : quiz;
}

export function fillStubKey(
  questions: readonly QuizQuestion[],
  items: readonly KeyItem[]
): SavedKeyFill {
  const open = questions.map((q) => {
    const choices = [q.correctAnswer, ...q.incorrectAnswers];
    if (q.type !== 'MC' || !isPlaceholderLetterChoices(choices)) return q;
    return {
      ...q,
      correctAnswer: '',
      incorrectAnswers: CHOICE_LETTERS.slice(0, choices.length),
      needsKey: true,
    };
  });
  const result = fillSavedQuizKey(open, items);
  const filled = new Set(result.filled);
  return {
    ...result,
    questions: result.questions.map((q, i) =>
      filled.has(q.id) ? q : questions[i]
    ),
  };
}
