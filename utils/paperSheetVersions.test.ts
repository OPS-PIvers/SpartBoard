import { describe, expect, it } from 'vitest';
import type { ClassRoster, PaperBatch, QuizData, QuizQuestion } from '@/types';
import {
  isValidDraw,
  resolveQuizAssignment,
  type BankContent,
} from './questionBanks';
import { analyzePaperQuiz, planPaperBatch } from './paperSheetPlan';
import { ownPageLines, planPaperPages } from './paperPageMap';
import {
  needsPromptPage,
  pageMapsForSeat,
  planPaperVersions,
  printVersionsFor,
  promptAnalysis,
  promptRowsFor,
  seatQuestionId,
  versionSheetQuestions,
} from './paperSheetVersions';
import { joinBlanks } from './quizFibBlanks';
import { buildPaperSheetsHtml } from './paperSheetPrint';

type PaperVersionPlanLike = NonNullable<
  ReturnType<typeof planPaperVersions>
>['versions'][number];
import { buildImportPayload, printedPartChoices } from './paperImportPlan';
import type { AssembledSheet } from './paperImportAssemble';
import { buildPaperTestHtml } from './paperTestPrint';

const mc = (id: string, correct = 'Paris'): QuizQuestion => ({
  id,
  timeLimit: 0,
  text: `Question ${id}`,
  type: 'MC',
  correctAnswer: correct,
  incorrectAnswers: ['Lyon', 'Nice', 'Lille'],
  points: 1,
});

const frq = (
  id: string,
  text: string,
  stimulusIds?: string[]
): QuizQuestion => ({
  id,
  timeLimit: 0,
  text,
  type: 'free-response',
  correctAnswer: '',
  incorrectAnswers: [],
  points: 10,
  ...(stimulusIds ? { stimulusIds } : {}),
});

const bank: BankContent = {
  id: 'bank-1',
  title: 'Unit 3 FRQ',
  questions: [
    frq('vA', 'Version A intro\nA. Define\nB. Explain', ['map']),
    frq('vB', 'Version B intro\nA. Identify\nB. Compare', ['map']),
  ],
  stimuli: [
    {
      id: 'map',
      type: 'image',
      url: 'https://example.test/map.png',
      label: 'Map',
    },
  ],
};

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Unit 3',
  questions: [mc('q1')],
  bankSlots: [
    {
      id: 'slot-1',
      bankId: 'bank-1',
      bankTitle: 'Unit 3 FRQ',
      mode: 'random',
      count: 1,
      points: 10,
      dealing: 'balanced',
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

const banks = new Map([['bank-1', bank]]);
const slot = quiz.bankSlots?.[0] ?? null;
if (!slot) throw new Error('fixture');
const mustPlan = (q: QuizData, b: Map<string, BankContent>) => {
  const plan = planPaperVersions(q, resolveQuizAssignment(q, b), {
    written: true,
  });
  if (!plan) throw new Error('no plan');
  return plan;
};
const resolved = () => resolveQuizAssignment(quiz, banks);

describe('planPaperVersions', () => {
  it('deals one version per turn and lays every version out like the first', () => {
    const plan = planPaperVersions(quiz, resolved(), { written: true });
    expect(plan).not.toBeNull();
    if (!plan) return;
    expect(plan.records.map((r) => r.label)).toEqual([
      'Version A',
      'Version B',
    ]);
    expect(plan.records.map((r) => r.servedQuestionIds)).toEqual([
      ['q1', 'vA'],
      ['q1', 'vB'],
    ]);
    expect(plan.records[1].swaps).toEqual({ vA: 'vB' });
    expect(plan.template.exclusions).toEqual([]);
    expect(plan.template.entries).toEqual([
      { kind: 'mc', questionId: 'q1', label: '1' },
      { kind: 'written', questionId: 'vA', label: '2', size: 'full' },
    ]);
    expect([...plan.promptIds]).toEqual(['vA']);
    expect(versionSheetQuestions(plan).map((q) => q.id)).toEqual(['q1']);
  });

  it('stays off paper for a random slot, a mixed-type pool or no slot at all', () => {
    const random: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, dealing: 'random' }],
    };
    expect(
      planPaperVersions(random, resolveQuizAssignment(random, banks))
    ).toBeNull();
    const mixedBank: BankContent = {
      ...bank,
      questions: [bank.questions[0], mc('vM')],
    };
    const mixed = new Map([['bank-1', mixedBank]]);
    expect(
      planPaperVersions(quiz, resolveQuizAssignment(quiz, mixed), {
        written: true,
      })
    ).toBeNull();
    const plain = { ...quiz, bankSlots: undefined };
    expect(
      planPaperVersions(plain, resolveQuizAssignment(plain, banks))
    ).toBeNull();
  });

  it('draws one valid random form per sheet, steady for a seed', () => {
    const pool: BankContent = {
      ...bank,
      questions: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((id) => mc(id, id)),
    };
    const random: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, dealing: 'random', count: 2 }],
    };
    const r = resolveQuizAssignment(random, new Map([['bank-1', pool]]));
    const plan = planPaperVersions(random, r, {}, { count: 4, seed: 's' });
    expect(plan?.records).toHaveLength(4);
    expect(plan?.records.map((v) => v.label)).toEqual([
      'Version 1',
      'Version 2',
      'Version 3',
      'Version 4',
    ]);
    for (const v of plan?.records ?? []) {
      expect(
        isValidDraw(
          r.questions.map((q) => q.id),
          r.sessionSlots,
          v.servedQuestionIds
        )
      ).toBe(true);
      expect(v.servedQuestionIds[0]).toBe('q1');
    }
    expect(plan?.template.exclusions).toEqual([]);
    const more = planPaperVersions(random, r, {}, { count: 6, seed: 's' });
    expect(more?.records.slice(0, 4)).toEqual(plan?.records);
    expect(
      planPaperVersions(random, r, {}, { count: 1, seed: 's' })?.records[0]
        .label
    ).toBe('');
    expect(
      planPaperVersions(random, r, {}, { count: 90, seed: 's' })?.records
    ).toHaveLength(26);
  });

  it('keeps every random form on one layout and prefers questions that print', () => {
    const matching: QuizQuestion = {
      ...mc('x1'),
      type: 'Matching',
    };
    const pool: BankContent = {
      ...bank,
      questions: [
        mc('m1'),
        mc('m2'),
        mc('m3'),
        frq('f1', 'Explain one.'),
        frq('f2', 'Explain two.'),
        matching,
      ],
    };
    const random: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, dealing: 'random', count: 3 }],
    };
    const r = resolveQuizAssignment(random, new Map([['bank-1', pool]]));
    for (const seed of ['a', 'b', 'c', 'd']) {
      const plan = planPaperVersions(
        random,
        r,
        { written: true },
        { count: 8, seed }
      );
      expect(plan).not.toBeNull();
      if (!plan) return;
      expect(plan.template.exclusions).toEqual([]);
      const kinds = (ids: readonly string[]) =>
        ids.map((id) => (id.startsWith('f') ? 'w' : 'm')).join('');
      const first = kinds(plan.records[0].servedQuestionIds);
      for (const v of plan.records) {
        expect(v.servedQuestionIds).not.toContain('x1');
        expect(kinds(v.servedQuestionIds)).toBe(first);
      }
    }
  });

  it("gives each version's key its own fill in the blank answers", () => {
    const fib = (id: string, answer: string): QuizQuestion => ({
      ...mc(id),
      type: 'FIB',
      text: `${id} is ___`,
      correctAnswer: answer,
      incorrectAnswers: [],
    });
    const pool: BankContent = {
      ...bank,
      questions: [fib('f1', 'one'), fib('f2', 'two')],
    };
    const random: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, dealing: 'random', count: 1 }],
    };
    const r = resolveQuizAssignment(random, new Map([['bank-1', pool]]));
    const plan = planPaperVersions(
      random,
      r,
      { written: true, fib: true },
      { count: 2, seed: 'k' }
    );
    if (!plan) throw new Error('no plan');
    const at = plan.template.entries[1].questionId;
    const answers = printVersionsFor(plan, {}, false).map(
      (v) => v.blankAnswers?.[at]
    );
    const served = plan.records.map((v) => v.servedQuestionIds[1]);
    expect(answers).toEqual(served.map((id) => [id === 'f1' ? 'one' : 'two']));
  });

  it('deals random forms one per sheet across classes and keys only the forms that printed', () => {
    const pool: BankContent = {
      ...bank,
      questions: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((id) => mc(id, id)),
    };
    const random: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, dealing: 'random', count: 2 }],
    };
    const r = resolveQuizAssignment(random, new Map([['bank-1', pool]]));
    const plan = planPaperVersions(random, r, {}, { count: 5, seed: 's' });
    if (!plan) throw new Error('no plan');
    expect(plan.dealBySheet).toBe(true);
    const r1 = roster('1', 2);
    const r2 = roster('2', 2);
    const { batch, sheets } = planPaperBatch({
      batchId: 'b',
      quizId: random.id,
      selections: [
        { roster: r1, students: r1.students },
        { roster: r2, students: r2.students },
      ],
      questionCount: plan.template.rows.length,
      choiceCount: 4,
      spareCount: 0,
      includeKeySheet: true,
      versions: plan.records,
      dealBySheet: true,
      createdAt: 1,
    });
    expect(sheets.map((x) => x.versionIndex)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(batch.keySheetSeats).toEqual([5, 6, 7, 8]);
  });

  it('never puts a different kind of written box in the same place across forms', () => {
    const fib = (id: string, answer: string): QuizQuestion => ({
      ...mc(id),
      type: 'FIB',
      text: `${id} is ___`,
      correctAnswer: answer,
      incorrectAnswers: [],
    });
    const pool: BankContent = {
      ...bank,
      questions: [
        fib('a1', 'one'),
        fib('a2', joinBlanks(['x', 'y'])),
        fib('a3', 'two'),
        frq('f1', 'Explain one.'),
        frq('f2', 'Explain two.'),
      ],
    };
    const random: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, dealing: 'random', count: 2 }],
    };
    const r = resolveQuizAssignment(random, new Map([['bank-1', pool]]));
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const plan = planPaperVersions(
        random,
        r,
        { written: true, fib: true },
        { count: 6, seed }
      );
      expect(plan).not.toBeNull();
      const shape = (v: PaperVersionPlanLike) =>
        v.analysis.entries
          .map((e) =>
            e.kind === 'written' ? `${e.blanks ?? 0}${e.style ?? ''}` : e.kind
          )
          .join(',');
      const first = plan && shape(plan.versions[0]);
      for (const v of plan?.versions ?? []) expect(shape(v)).toBe(first);
    }
  });

  it('counts versions to the rotation period of every slot', () => {
    const three: BankContent = {
      ...bank,
      questions: [mc('m1', 'A1'), mc('m2', 'A2'), mc('m3', 'A3')],
    };
    const two: QuizData = {
      ...quiz,
      bankSlots: [{ ...slot, count: 2 }],
    };
    const plan = planPaperVersions(
      two,
      resolveQuizAssignment(two, new Map([['bank-1', three]]))
    );
    expect(plan?.records.map((r) => r.servedQuestionIds)).toEqual([
      ['q1', 'm1', 'm2'],
      ['q1', 'm3', 'm1'],
      ['q1', 'm2', 'm3'],
    ]);
    expect(plan?.records.map((r) => r.label)).toEqual([
      'Version A, Version B',
      'Version A, Version C',
      'Version B, Version C',
    ]);
  });
});

describe('prompt pages', () => {
  it('a long or illustrated written prompt gets a Full box', () => {
    expect(needsPromptPage(frq('a', 'Short'), [])).toBe(false);
    expect(needsPromptPage(frq('a', 'Line one\nLine two'), [])).toBe(true);
    expect(
      needsPromptPage(frq('a', 'Short', ['s']), [{ id: 's', type: 'image' }])
    ).toBe(true);
    expect(needsPromptPage(mc('a'), [])).toBe(false);
    const split: QuizData = {
      ...quiz,
      bankSlots: undefined,
      questions: [frq('p1', 'Part 1\nA. Define'), frq('p2', 'Short')],
    };
    const a = promptAnalysis(split, analyzePaperQuiz(split, { written: true }));
    expect(a.written.map((w) => w.size)).toEqual(['full', 'M']);
  });

  it('keeps a size the teacher picked for a long prompt', () => {
    const split: QuizData = {
      ...quiz,
      bankSlots: undefined,
      questions: [{ ...frq('p1', 'Part 1\nA. Define'), paperBoxSize: 'S' }],
    };
    const a = promptAnalysis(split, analyzePaperQuiz(split, { written: true }));
    expect(a.written.map((w) => w.size)).toEqual(['S']);
  });

  it('prints the prompt on the same page as its box', () => {
    const plan = mustPlan(quiz, banks);
    const promptRows = promptRowsFor(
      printVersionsFor(plan, {}, false).map((v) => v.prompts ?? {}),
      true
    );
    expect(Object.keys(promptRows)).toEqual(['vA']);
    const pages = planPaperPages({
      entries: plan.template.entries,
      grid: 2,
      stems: true,
      choiceCount: 4,
      promptRows,
    });
    expect(pages.ok).toBe(true);
    if (!pages.ok) return;
    expect(pages.pageMaps.map((m) => [m.page, m.items.length])).toEqual([
      [1, 1],
      [2, 1],
    ]);
    const box = pages.pageMaps[1].items[0];
    expect(box.kind).toBe('written');
    if (box.kind !== 'written') return;
    expect(box.lines).toBe(ownPageLines(promptRows.vA));
    expect(box.headerMm.h).toBe(promptRows.vA * 8 - 3);
  });
});

const roster = (id: string, n: number): ClassRoster =>
  ({
    id,
    name: `Period ${id}`,
    students: Array.from({ length: n }, (_, i) => ({
      id: `${id}-s${i}`,
      firstName: `F${i}`,
      lastName: `L${i}`,
      pin: `${id}${i}`,
    })),
  }) as unknown as ClassRoster;

function printedBatch() {
  const plan = mustPlan(quiz, banks);
  const pages = planPaperPages({
    entries: plan.template.entries,
    grid: 2,
    stems: true,
    choiceCount: 4,
    promptRows: promptRowsFor(
      printVersionsFor(plan, {}, false).map((v) => v.prompts ?? {}),
      true
    ),
  });
  if (!pages.ok) throw new Error('pages');
  const r1 = roster('1', 3);
  const r2 = roster('2', 2);
  const { batch, sheets } = planPaperBatch({
    batchId: 'batch-1',
    quizId: quiz.id,
    selections: [
      { roster: r1, students: r1.students },
      { roster: r2, students: r2.students },
    ],
    questionCount: plan.template.rows.length,
    choiceCount: 4,
    spareCount: 2,
    includeKeySheet: true,
    questions: versionSheetQuestions(plan),
    pageMaps: pages.pageMaps,
    versions: plan.records,
    createdAt: 1,
  });
  return { plan, batch, sheets, rosters: [r1, r2] };
}

describe('print-time dealing', () => {
  it('alternates versions in seat order within each class and across the spares', () => {
    const { batch, sheets } = printedBatch();
    expect(sheets.map((s) => s.versionIndex ?? null)).toEqual([
      0, 1, 0, 0, 1, 0, 1, 0, 1,
    ]);
    expect(batch.seatVersions).toEqual({
      1: 0,
      2: 1,
      3: 0,
      4: 0,
      5: 1,
      6: 0,
      7: 1,
      8: 0,
      9: 1,
    });
    expect(sheets.filter((s) => s.isKeySheet).map((s) => s.seat)).toEqual([
      8, 9,
    ]);
    expect(batch.keySheetSeat).toBe(8);
    expect(batch.keySheetSeats).toEqual([8, 9]);
    expect(seatQuestionId(batch, 2, 'vA')).toBe('vB');
    expect(seatQuestionId(batch, 9, 'vA')).toBe('vB');
    expect(seatQuestionId(batch, 8, 'vA')).toBe('vA');
    expect(
      pageMapsForSeat(batch, 2)?.flatMap((m) =>
        m.items.map((i) => i.questionId)
      )
    ).toEqual(['q1', 'vB']);
  });

  it("prints each sheet's own version label, prompt and figures", () => {
    const { plan, batch, sheets } = printedBatch();
    const html = buildPaperSheetsHtml({
      batchId: batch.id,
      quizTitle: quiz.title,
      questionCount: batch.questionCount,
      choiceCount: batch.choiceCount,
      pageMaps: batch.pageMaps,
      sheets: [sheets[0], sheets[1]],
      versions: printVersionsFor(plan, batch.choiceOrder ?? {}, false),
      stimulusImageSrc: { map: 'blob:map' },
    });
    expect(html).toContain('Version A · Period 1');
    expect(html).toContain('Version B · Period 1');
    expect(html).toContain('Version A intro');
    expect(html).toContain('Version B intro');
    expect(html).toContain('src="blob:map"');
    expect(html.match(/class="pr-text"/g)).toHaveLength(2);
  });

  it('prints one test copy per version', () => {
    const html = buildPaperTestHtml({
      quizTitle: 'Unit 3',
      questions: [],
      versions: [
        {
          label: 'Version A',
          questions: [{ row: 1, text: 'One', choices: [] }],
        },
        {
          label: 'Version B',
          questions: [{ row: 1, text: 'Two', choices: [] }],
        },
      ],
    });
    expect(html.match(/<section class="version">/g)).toHaveLength(2);
    expect(html).toContain('Version B');
  });
});

describe('scan import of a versioned stack', () => {
  it('answers each seat with the questions its version printed', () => {
    const { batch, rosters } = printedBatch();
    const sheet = (seat: number, student: PaperBatch['seats'][number]) =>
      ({
        seat,
        kind: 'student',
        student,
        answers: [
          { question: 0, choice: 1, fills: [], crop: null, scanIndex: 0 },
        ],
        written: [
          {
            questionId: seatQuestionId(batch, seat, 'vA'),
            label: '2',
            page: 3,
            state: 'ink',
            inkMm2: 50,
            scanIndex: 0,
          },
        ],
        pagesSeen: [1, 2, 3],
        missingPages: [],
        isBlank: false,
        flags: [],
      }) as unknown as AssembledSheet;
    const { payload } = buildImportPayload({
      batch,
      quiz,
      rosters,
      sheets: [sheet(1, batch.seats[1]), sheet(2, batch.seats[2])],
      spareAssignments: {},
      scan: { uid: 'u1', scanId: 'scan-1' },
    });
    expect(payload.map((p) => p.answers.map((a) => a.questionId))).toEqual([
      ['q1'],
      ['q1'],
    ]);
    expect(payload.map((p) => p.written?.map((w) => w.questionId))).toEqual([
      ['vA'],
      ['vB'],
    ]);
  });
});

describe('drop-down blanks in printed versions', () => {
  const drop = (id: string, a: string[], b: string[]): QuizQuestion => ({
    ...mc(id),
    type: 'FIB',
    text: 'Ice ____ when ____.',
    correctAnswer: joinBlanks([a[0], b[0]]),
    incorrectAnswers: [],
    blankType: 'dropdown',
    blankChoices: [{ choices: a }, { choices: b }],
  });
  const X = drop('dA', ['a1', 'a2'], ['b1', 'b2', 'b3']);
  const Y = drop('dB', ['c1', 'c2', 'c3'], ['d1', 'd2']);
  const Z = drop('dC', ['e1', 'e2'], ['f1', 'f2', 'f3']);
  const planOf = (...questions: QuizQuestion[]) =>
    planPaperVersions(
      quiz,
      resolveQuizAssignment(
        quiz,
        new Map([['bank-1', { ...bank, questions }]])
      ),
      { groups: true, blanks: true }
    );

  it('makes versions only from blanks whose rows are the same length', () => {
    expect(planOf(X, Z)).not.toBeNull();
    expect(planOf(X, Y)).toBeNull();
  });

  const row = (part: number, choices: number) => ({
    questionId: 'dB',
    group: 'blank' as const,
    part,
    choices,
  });
  const printed = ['c1', 'c2', 'c3', 'd1', 'd2'];

  it('trusts an unchanged question over the page map versions share', () => {
    const rows = [row(0, 2), row(1, 3)];
    expect(printedPartChoices(rows, 'dB', printed, Y)).toEqual([3, 2]);
    expect(printedPartChoices(rows, 'dB', printed)).toEqual([2, 3]);
  });

  it('gives no lengths when nothing recorded says where a list starts', () => {
    const edited = drop('dB', ['c1'], ['d1', 'd2']);
    expect(
      printedPartChoices([row(0, 3), row(1, 3)], 'dB', printed, edited)
    ).toEqual([]);
  });
});
