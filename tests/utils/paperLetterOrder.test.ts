// A scan is only right when bubble N means the option the student read as letter N. Every print mode
// must agree on that across the client planner, the server planner and the import read-back.

import { describe, expect, expectTypeOf, it } from 'vitest';
import type { PaperBatch, QuizQuestion } from '@/types';
import { planPaperBatch as clientPlan } from '@/utils/paperSheetPlan';
import { planPaperBatch as serverPlan } from '@/functions/src/paperBatchPlan';
import { printedOptionsFor } from '@/utils/paperImportPlan';
import { rowsFromQuestion } from '@/utils/quizChoiceRows';

const mc = (
  id: string,
  correctAnswer: string,
  incorrectAnswers: string[],
  over: Partial<QuizQuestion> = {}
): QuizQuestion => ({
  id,
  timeLimit: 0,
  text: `Question ${id}`,
  type: 'MC',
  correctAnswer,
  incorrectAnswers,
  points: 1,
  ...over,
});

const QUESTIONS: QuizQuestion[] = [
  mc('plain', 'Paris', ['Lyon', 'Nice', 'Brest']),
  mc('arranged', 'hypotonic', ['isotonic', 'hypertonic'], {
    optionOrder: [1, 0, 2],
  }),
  mc('kept', 'Delta', ['Alpha', 'Beta', 'Gamma'], { keepOptionOrder: true }),
  mc('tf', 'False', ['True']),
  mc('letters', 'C', ['A', 'B', 'D']),
  mc('own', 'Rennin', ['Protease', 'Aribinose', 'mRNA'], {
    optionOrder: [1, 2, 0, 3],
    paperOwnTest: true,
  }),
  mc('choose-all', 'Red|Blue', ['Green', 'Yellow'], {
    type: 'MA',
    optionOrder: [2, 0, 3, 1],
  }),
];

const editorOrder = (q: QuizQuestion): string[] =>
  rowsFromQuestion(q).map((r) => r.text);

const base = {
  batchId: 'batch-1',
  quizId: 'quiz-1',
  selections: [],
  questionCount: QUESTIONS.length,
  choiceCount: 5,
  spareCount: 1,
  includeKeySheet: false,
  questions: QUESTIONS,
  createdAt: 0,
};

/**
 * Every way a stack can print, and the order the student reads each question's letters in.
 * Add a row for any new print mode: a mode whose sheet carries no options letters from the teacher's own copy.
 */
const MODES: {
  name: string;
  input: Partial<Parameters<typeof clientPlan>[0]>;
  studentReads: (q: QuizQuestion, batch: PaperBatch) => string[];
}[] = [
  {
    name: 'Questions & Responses (options print on SpartBoard paper)',
    input: {},
    studentReads: (q, batch) => batch.choiceOrder?.[q.id] ?? [],
  },
  {
    name: 'Questions on the sheet',
    input: { sheetLayout: 'questions' },
    studentReads: (q, batch) => batch.choiceOrder?.[q.id] ?? [],
  },
  {
    name: 'Teacher’s own printed paper (letters given at planning)',
    input: { choiceOrder: { plain: ['Nice', 'Paris', 'Brest', 'Lyon'] } },
    studentReads: (q, batch) => batch.choiceOrder?.[q.id] ?? [],
  },
  {
    name: 'Responses only (students read the teacher’s own copy)',
    input: { answersOnly: true },
    studentReads: (q) => editorOrder(q),
  },
];

type PlanInput = Parameters<typeof clientPlan>[0];

/** Plan inputs that change what students read their letters from; each needs a MODES row. */
type ChangesWhatStudentsRead = 'answersOnly' | 'sheetLayout' | 'choiceOrder';
/** Plan inputs that don't. A new input must be added to one of these two lists. */
type LettersUnaffected =
  | 'batchId'
  | 'quizId'
  | 'selections'
  | 'questionCount'
  | 'choiceCount'
  | 'spareCount'
  | 'includeKeySheet'
  | 'questions'
  | 'columnsPerPage'
  | 'blankChoices'
  | 'pageMaps'
  | 'stimulusMm'
  | 'versions'
  | 'dealBySheet'
  | 'createdAt';

const lettersAreBare = (q: QuizQuestion) => q.id === 'letters';

describe('paper letters match what the student read, in every print mode', () => {
  for (const mode of MODES) {
    describe(mode.name, () => {
      const { batch } = clientPlan({ ...base, ...mode.input });

      it('plans the same letters on the server', () => {
        const server = serverPlan({
          ...base,
          ...(mode.input.answersOnly ? { answersOnly: true as const } : {}),
        });
        // The server has no own-paper door; its letters match wherever both plan.
        if (mode.input.choiceOrder) return;
        expect(server.batch.choiceOrder).toEqual(batch.choiceOrder);
      });

      for (const q of QUESTIONS) {
        it(`reads "${q.id}" back in the order the student saw`, () => {
          const read = printedOptionsFor(batch, q, q.id);
          // A bare-letter question prints A, B, C in order whatever the mode.
          const seen = lettersAreBare(q)
            ? [...read].sort()
            : mode.studentReads(q, batch);
          expect(read).toEqual(seen);
        });
      }
    });
  }

  it('reads an older responses-only stack through the teacher’s copy too', () => {
    const { batch } = clientPlan(base);
    const older = { ...batch, answersOnly: true as const };
    for (const q of QUESTIONS.filter((x) => !lettersAreBare(x))) {
      expect(printedOptionsFor(older, q, q.id)).toEqual(editorOrder(q));
    }
  });

  it('classifies every plan input as changing the letters students read or not', () => {
    expectTypeOf<
      Exclude<keyof PlanInput, ChangesWhatStudentsRead | LettersUnaffected>
    >().toEqualTypeOf<never>();
    const covered = new Set(MODES.flatMap((m) => Object.keys(m.input)));
    for (const key of ['answersOnly', 'sheetLayout', 'choiceOrder'] as const)
      expect(covered.has(key)).toBe(true);
  });

  it('keeps a teacher’s own paper in its printed order in every mode', () => {
    const own = QUESTIONS.find((q) => q.paperOwnTest);
    if (!own) throw new Error('no own-paper question');
    for (const mode of MODES) {
      const { batch } = clientPlan({ ...base, ...mode.input });
      expect(printedOptionsFor(batch, own, own.id)).toEqual(editorOrder(own));
    }
  });
});
