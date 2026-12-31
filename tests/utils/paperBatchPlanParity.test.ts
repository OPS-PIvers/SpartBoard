import { describe, it, expect } from 'vitest';
import type {
  ClassRoster,
  QuizData,
  QuizQuestion,
  Rubric,
  RubricCriterion,
  Student,
} from '@/types';
import { planRubricPages as clientRubricPages } from '@/utils/paperRubricPage';
import { planRubricPages as serverRubricPages } from '@/functions/src/paperRubricPlan';
import {
  analyzePaperQuiz as clientAnalyze,
  paperChoiceOrder as clientChoiceOrder,
  planPaperBatch as clientPlan,
} from '@/utils/paperSheetPlan';
import {
  planPaperPages as clientPages,
  type PaperSheetEntry,
} from '@/utils/paperPageMap';
import { MAX_SHEET_PAGE as CLIENT_MAX_PAGE } from '@/utils/paperSheetMarker';
import {
  analyzePaperQuiz as serverAnalyze,
  paperChoiceOrder as serverChoiceOrder,
  planPaperBatch as serverPlan,
  planPaperPages as serverPages,
  MAX_PAGE,
  MAX_SEAT,
} from '@/functions/src/paperBatchPlan';
import type { PaperBoxSize, PaperGrid } from '@/types';

const question = (
  id: string,
  correctAnswer: string,
  incorrectAnswers: string[],
  type: QuizQuestion['type'] = 'MC'
): QuizQuestion => ({
  id,
  timeLimit: 0,
  text: `Question ${id}`,
  type,
  correctAnswer,
  incorrectAnswers,
  points: 1,
});

const QUESTIONS: QuizQuestion[] = [
  question('q1', 'Paris', ['Lyon', 'Nice', 'Brest']),
  question('q2', 'True', ['False']),
  question('q3', 'Mitochondrion', ['Ribosome']),
  question('q4', 'Alpha', ['Beta', 'Gamma', 'Delta', 'Epsilon']),
  question('q5', 'Essay answer', [], 'FIB'),
];

const student = (id: string, firstName: string, lastName: string): Student => ({
  id,
  firstName,
  lastName,
  pin: '07',
});

const roster = (
  id: string,
  name: string,
  students: Student[]
): ClassRoster => ({
  id,
  name,
  driveFileId: `drive-${id}`,
  studentCount: students.length,
  createdAt: 1,
  students,
});

const PERIOD_1 = roster('r1', 'Period 1', [
  student('s1', 'Ada', 'Byron'),
  student('s2', 'Alan', 'Turing'),
  student('s3', 'Grace', ''),
]);
const PERIOD_4 = roster('r4', 'Period 4', [student('s4', '', 'Hopper')]);

const BATCH_ID = '7f1d0c2a-2c6e-4f0b-9d1c-3a5b6c7d8e9f';

const clientInput = {
  batchId: BATCH_ID,
  quizId: 'quiz-1',
  selections: [
    { roster: PERIOD_1, students: PERIOD_1.students },
    { roster: PERIOD_4, students: PERIOD_4.students },
  ],
  questionCount: 4,
  choiceCount: 5,
  spareCount: 3,
  includeKeySheet: true,
  questions: QUESTIONS.slice(0, 4),
  createdAt: 1_700_000_000_000,
};

const serverInput = {
  ...clientInput,
  selections: clientInput.selections.map((s) => ({
    roster: { id: s.roster.id, name: s.roster.name },
    students: s.students.map((st) => ({
      id: st.id,
      firstName: st.firstName,
      lastName: st.lastName,
    })),
  })),
};

describe('client/server paper batch plan parity', () => {
  it('seats a whole stack identically', () => {
    const client = clientPlan(clientInput);
    const server = serverPlan(serverInput);
    expect(server.batch).toEqual(client.batch);
    expect(server.sheets).toEqual(client.sheets);
  });

  it('agrees with no spares, no key sheet and one empty class', () => {
    const bare = {
      ...clientInput,
      spareCount: 0,
      includeKeySheet: false,
      selections: [{ roster: PERIOD_4, students: [] }],
    };
    const client = clientPlan(bare);
    const server = serverPlan({
      ...bare,
      selections: [
        { roster: { id: PERIOD_4.id, name: PERIOD_4.name }, students: [] },
      ],
    });
    expect(server.batch).toEqual(client.batch);
    expect(server.sheets).toEqual(client.sheets);
  });

  it('records the same layout and page count on a single-column batch', () => {
    const wide = { ...clientInput, questionCount: 40 };
    const narrow = { ...wide, columnsPerPage: 1 as const };
    const client = clientPlan(narrow);
    const server = serverPlan({ ...serverInput, ...narrow });
    expect(server.batch).toEqual(client.batch);
    expect(client.batch.columnsPerPage).toBe(1);
    expect(client.batch.pagesPerSheet).toBe(2);
    const asBefore = clientPlan(wide).batch;
    expect('columnsPerPage' in asBefore).toBe(false);
    expect(asBefore.pagesPerSheet).toBe(1);
    expect(serverPlan({ ...serverInput, ...wide }).batch).toEqual(asBefore);
  });

  it('clamps an out-of-range choice count the same way', () => {
    for (const choiceCount of [0, 1, 6, 99]) {
      expect(
        serverPlan({ ...serverInput, choiceCount }).batch.choiceCount
      ).toBe(clientPlan({ ...clientInput, choiceCount }).batch.choiceCount);
    }
  });

  it('letters every question in the same order', () => {
    for (const q of QUESTIONS) {
      expect(serverChoiceOrder(q)).toEqual(clientChoiceOrder(q));
    }
    const stub = question('q6', 'C', ['A', 'B', 'D']);
    expect(serverChoiceOrder(stub)).toEqual(clientChoiceOrder(stub));
    const ownTest = {
      ...question('q7', 'Rennin', ['Protease', 'Aribinose', 'mRNA']),
      optionOrder: [1, 2, 0, 3],
      paperOwnTest: true,
    };
    expect(serverChoiceOrder(ownTest)).toEqual(clientChoiceOrder(ownTest));
    expect(serverChoiceOrder(ownTest)).toEqual([
      'Protease',
      'Aribinose',
      'Rennin',
      'mRNA',
    ]);
  });

  it('picks the same printable rows out of a mixed quiz', () => {
    const quiz: QuizData = {
      id: 'quiz-1',
      title: 'Unit 3',
      questions: QUESTIONS,
      createdAt: 1,
      updatedAt: 1,
    };
    const client = clientAnalyze(quiz);
    const server = serverAnalyze(QUESTIONS);
    expect(server.rows).toEqual(client.rows);
    expect(server.sheetChoiceCount).toBe(client.sheetChoiceCount);
    expect(server.shortRows).toEqual(client.shortRows);
  });

  it('analyzes a quiz with no printable question the same way', () => {
    const none = [QUESTIONS[4]];
    const client = clientAnalyze({
      id: 'q',
      title: 'Free response only',
      questions: none,
      createdAt: 1,
      updatedAt: 1,
    });
    const server = serverAnalyze(none);
    expect(server.rows).toEqual([]);
    expect(server.sheetChoiceCount).toBe(client.sheetChoiceCount);
  });

  it('refuses a run past the last seat the marker can carry', () => {
    const tooMany = {
      ...clientInput,
      selections: [],
      spareCount: MAX_SEAT + 1,
      includeKeySheet: false,
      questions: undefined,
    };
    expect(() => clientPlan(tooMany)).toThrow(RangeError);
    expect(() => serverPlan({ ...tooMany, selections: [] })).toThrow(
      RangeError
    );
  });
});

describe('client/server page map parity (layoutVersion 2)', () => {
  const mc = (n: number): PaperSheetEntry => ({
    kind: 'mc',
    questionId: `m${n}`,
    label: String(n),
  });
  const box = (n: number, size: PaperBoxSize): PaperSheetEntry => ({
    kind: 'written',
    questionId: `w${n}`,
    label: String(n),
    size,
  });
  const run = (from: number, count: number): PaperSheetEntry[] =>
    Array.from({ length: count }, (_, i) => mc(from + i));

  const SHEETS: Record<string, PaperSheetEntry[]> = {
    'MC only, one page': run(1, 12),
    'MC only, spills to page two': run(1, 73),
    'no questions': [],
    'box between runs': [...run(1, 5), box(6, 'M'), ...run(7, 4)],
    'every size': [
      box(1, 'S'),
      ...run(2, 3),
      box(5, 'M'),
      box(6, 'L'),
      ...run(7, 9),
      box(16, 'full'),
      ...run(17, 2),
    ],
    'boxes that overflow a page': [
      ...run(1, 20),
      box(21, 'L'),
      box(22, 'L'),
      box(23, 'M'),
      ...run(24, 40),
      box(64, 'S'),
    ],
    'written only': [box(1, 'M'), box(2, 'S'), box(3, 'full'), box(4, 'L')],
    'multi-page answers': [
      ...run(1, 3),
      box(4, 'pages-3'),
      box(5, 'S'),
      box(6, 'pages-2'),
    ],
  };
  const GRIDS: PaperGrid[] = [1, 2, 'questions'];

  it('lays out every sheet identically on every grid, with and without stems', () => {
    for (const [name, entries] of Object.entries(SHEETS)) {
      for (const grid of GRIDS) {
        for (const stems of [true, false]) {
          const input = { entries, grid, stems };
          expect(serverPages(input), `${name} / ${grid} / ${stems}`).toEqual(
            clientPages(input)
          );
        }
      }
    }
  });

  it('places score rows identically on every grid', () => {
    const POINTS = [0.5, 1, 4, 9, 10, 12.5, 37, 99, 100];
    for (const [name, entries] of Object.entries(SHEETS)) {
      const scored = entries.map((e, i) =>
        e.kind === 'written' ? { ...e, points: POINTS[i % POINTS.length] } : e
      );
      for (const grid of GRIDS) {
        const input = { entries: scored, grid, stems: true };
        const client = clientPages(input);
        expect(serverPages(input), `${name} / ${grid}`).toEqual(client);
        if (!client.ok) continue;
        const withMaps = { pageMaps: client.pageMaps };
        expect(serverPlan({ ...serverInput, ...withMaps }).batch).toEqual(
          clientPlan({ ...clientInput, ...withMaps }).batch
        );
      }
    }
  });

  it('sizes question-text rows identically from choice count and stem lines', () => {
    for (const [name, entries] of Object.entries(SHEETS)) {
      for (const choiceCount of [2, 4, 5]) {
        const input = {
          entries,
          grid: 'questions' as const,
          stems: true,
          choiceCount,
          stemLines: Object.fromEntries(
            entries.map((e, i) => [e.questionId, (i % 3) + 1])
          ),
        };
        expect(serverPages(input), `${name} / ${choiceCount}`).toEqual(
          clientPages(input)
        );
      }
    }
  });

  it('refuses the same sheet past the last page the marker can carry', () => {
    expect(MAX_PAGE).toBe(CLIENT_MAX_PAGE);
    const entries = Array.from({ length: MAX_PAGE + 1 }, (_, i) =>
      box(i + 1, 'full')
    );
    const client = clientPages({ entries, grid: 2, stems: true });
    expect(client.ok).toBe(false);
    expect(serverPages({ entries, grid: 2, stems: true })).toEqual(client);
  });

  it('stamps the same layoutVersion 2 batch from the same maps', () => {
    const planned = clientPages({
      entries: SHEETS['every size'],
      grid: 2,
      stems: true,
    });
    if (!planned.ok) throw new Error('expected a layout');
    const withMaps = { pageMaps: planned.pageMaps };
    const client = clientPlan({ ...clientInput, ...withMaps });
    const server = serverPlan({ ...serverInput, ...withMaps });
    expect(server.batch).toEqual(client.batch);
    expect(client.batch.layoutVersion).toBe(2);
    expect(client.batch.pagesPerSheet).toBe(planned.pageMaps.length);
    expect(server.sheets).toEqual(client.sheets);
  });

  const writtenQuiz = (
    questions: QuizQuestion[],
    extra: Partial<QuizData> = {}
  ): QuizData => ({
    id: 'quiz-w',
    title: 'Written',
    questions,
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  });
  const free = (
    id: string,
    extra: Partial<QuizQuestion> = {}
  ): QuizQuestion => ({
    ...question(id, '', [], 'free-response'),
    ...extra,
  });

  it('picks the same rows, boxes and numbers out of a quiz with written questions', () => {
    const questions = [
      QUESTIONS[0],
      free('f1'),
      QUESTIONS[4],
      free('f2', { maxWords: 25 }),
      free('f3', { paperBoxSize: 'full' }),
      free('f4', { maxWords: 500, paperBoxStyle: 'graph' }),
      free('f5', { paperBoxStyle: 'lines' }),
      free('f6', { paperBoxStyle: 'image' }),
      free('f7', {
        paperBoxStyle: 'image',
        paperBoxImage: { id: 'i', label: 'Map', source: 'image', url: 'u' },
      }),
      free('rec', { recording: { maxDurationSeconds: 60 } as never }),
      QUESTIONS[1],
    ];
    const quiz = writtenQuiz(questions);
    for (const [written, scoreBubbles] of [
      [true, false],
      [false, false],
      [true, true],
    ]) {
      const client = clientAnalyze(quiz, { written, scoreBubbles });
      const server = serverAnalyze(questions, { written, scoreBubbles });
      expect(server.rows).toEqual(client.rows);
      expect(server.written).toEqual(client.written);
      expect(server.entries).toEqual(client.entries);
      expect(server.sheetChoiceCount).toBe(client.sheetChoiceCount);
      expect(server.writtenRefusals).toEqual(
        client.writtenRefusals.map((r) => r.label)
      );
    }
    const styled = clientAnalyze(quiz, { written: true });
    expect(styled.written).toHaveLength(7);
    expect(
      styled.entries.flatMap((e) =>
        e.kind === 'written' && e.questionId.startsWith('f')
          ? [e.style ?? 'lines']
          : []
      )
    ).toEqual(['lines', 'lines', 'lines', 'graph', 'lines', 'lines', 'image']);
  });

  it('prints fill in the blank as one line per blank the same way', () => {
    const questions = [
      QUESTIONS[0],
      question('b1', 'cell\u001Fwall\u001Fmembrane', [], 'FIB'),
      QUESTIONS[4],
      free('f1'),
    ];
    const quiz = writtenQuiz(questions);
    for (const fib of [true, false]) {
      const client = clientAnalyze(quiz, { written: true, fib });
      const server = serverAnalyze(questions, { written: true, fib });
      expect(server.rows).toEqual(client.rows);
      expect(server.written).toEqual(client.written);
      expect(server.entries).toEqual(client.entries);
      for (const grid of GRIDS) {
        expect(
          serverPages({ entries: server.entries, grid, stems: true })
        ).toEqual(clientPages({ entries: client.entries, grid, stems: true }));
      }
    }
    const client = clientAnalyze(quiz, { written: true, fib: true });
    expect(
      client.entries.flatMap((e) =>
        e.kind === 'written' ? [[e.questionId, e.blanks ?? 0]] : []
      )
    ).toEqual([
      ['b1', 3],
      ['q5', 1],
      ['f1', 0],
    ]);
  });

  it('prints the same written questions inside an "answer any" section', () => {
    const questions = [QUESTIONS[0], free('f1'), free('f2'), free('f3')];
    const extra: Partial<QuizData> = {
      sections: [
        { id: 'choose', title: 'Pick one', chooseCount: 1 },
        { id: 'all', title: 'Answer all' },
      ],
      order: [
        { kind: 'question', id: QUESTIONS[0].id },
        { kind: 'section', id: 'choose' },
        { kind: 'question', id: 'f1' },
        { kind: 'question', id: 'f2' },
        { kind: 'section', id: 'all' },
        { kind: 'question', id: 'f3' },
      ],
    };
    const client = clientAnalyze(writtenQuiz(questions, extra), {
      written: true,
    });
    const server = serverAnalyze(questions, {
      written: true,
      sections: extra.sections,
      order: extra.order,
    });
    expect(client.writtenRefusals).toEqual([]);
    expect(server.writtenRefusals).toEqual([]);
    expect(server.entries).toEqual(client.entries);
  });

  it('lays out an analyzed quiz end to end the same way', () => {
    const questions = [
      ...QUESTIONS.slice(0, 4),
      free('f1', { paperBoxSize: 'L', paperBoxStyle: 'graph' }),
      QUESTIONS[0],
      free('f2', { paperBoxStyle: 'coordinate' }),
      free('f3', { paperBoxStyle: 'blank', paperBoxSize: 'S' }),
      free('f4', { paperBoxStyle: 'lines' }),
    ];
    const client = clientAnalyze(writtenQuiz(questions), { written: true });
    const server = serverAnalyze(questions, { written: true });
    for (const grid of GRIDS) {
      expect(
        serverPages({ entries: server.entries, grid, stems: true })
      ).toEqual(clientPages({ entries: client.entries, grid, stems: true }));
    }
  });
});

describe('client/server parity for matching, ordering and choose all', () => {
  const grouped: QuizQuestion[] = [
    question('g1', 'Cell wall|Chloroplast', ['Centriole', 'Cilia'], 'MA'),
    {
      ...question('g2', 'Dog:Bark|Cat:Meow|Cow:Moo', [], 'Matching'),
      matchingDistractors: ['Quack', 'Neigh'],
    },
    question(
      'g3',
      Array.from({ length: 14 }, (_, i) => `Step ${i + 1}`).join('|'),
      [],
      'Ordering'
    ),
    question(
      'g4',
      'A1|A2',
      Array.from({ length: 9 }, (_, i) => `W${i}`),
      'MA'
    ),
    question('g5', 'Only', [], 'Ordering'),
    question(
      'g6',
      Array.from({ length: 21 }, (_, i) => `S${i}`).join('|'),
      [],
      'Ordering'
    ),
  ];

  it('picks the same grouped questions, letters them alike and lays them out alike', () => {
    for (let lead = 0; lead <= 48; lead += 6) {
      const questions = [
        ...Array.from({ length: lead }, (_, i) =>
          question(`m${i}`, 'Yes', ['No', 'Maybe'])
        ),
        ...grouped,
      ];
      const client = clientAnalyze(
        {
          id: 'quiz',
          title: 'Quiz',
          questions,
          createdAt: 0,
          updatedAt: 0,
        },
        { groups: true }
      );
      const server = serverAnalyze(questions, { groups: true });
      expect(server.entries).toEqual(client.entries);
      expect(server.groups).toEqual(client.groups);
      for (const grid of [1, 2] as const) {
        const input = { entries: client.entries, grid, stems: true };
        expect(serverPages(input), `${lead} / ${grid}`).toEqual(
          clientPages(input)
        );
      }
      const plan = {
        ...clientInput,
        questions,
        questionCount: questions.length,
      };
      expect(serverPlan({ ...serverInput, ...plan }).batch.choiceOrder).toEqual(
        clientPlan(plan).batch.choiceOrder
      );
    }
  });
});

describe('client/server parity for drop-down and word bank blanks', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`);
  const blanks: QuizQuestion[] = [
    {
      ...question('d1', 'melts\u001Fheated', [], 'FIB'),
      blankType: 'dropdown',
      blankChoices: [
        { choices: ['melts', ' freezes ', 'Melts', ''] },
        { choices: ['heated', 'cooled', 'shaken'] },
      ],
    },
    {
      ...question('d2', 'w3', [], 'FIB'),
      blankType: 'dropdown',
      blankChoices: [{ choices: words(12) }],
    },
    {
      ...question('d3', 'a\u001Fb', [], 'FIB'),
      blankType: 'dropdown',
      blankChoices: [{ choices: ['a', 'c'] }],
    },
    {
      ...question('d4', 'w0', [], 'FIB'),
      blankType: 'dropdown',
      blankChoices: [{ choices: words(21) }],
    },
    {
      ...question('b1', 'cell\u001Fwall\u001Fcell', [], 'FIB'),
      blankType: 'drag',
      wordBank: ['cell', 'wall', 'Cell', ' ', 'vacuole', 'nucleus'],
    },
    {
      ...question('b2', 'w0', [], 'FIB'),
      blankType: 'drag',
      wordBank: words(21),
    },
    question('t1', 'typed', [], 'FIB'),
  ];

  it('picks, letters and lays out the same bubble rows', () => {
    for (let lead = 0; lead <= 48; lead += 6) {
      const questions = [
        ...Array.from({ length: lead }, (_, i) =>
          question(`m${i}`, 'Yes', ['No', 'Maybe'])
        ),
        ...blanks,
      ];
      const quiz = {
        id: 'quiz',
        title: 'Quiz',
        questions,
        createdAt: 0,
        updatedAt: 0,
      };
      for (const written of [true, false]) {
        const options = { written, fib: true, groups: true, blanks: true };
        const client = clientAnalyze(quiz, options);
        const server = serverAnalyze(questions, options);
        expect(server.entries).toEqual(client.entries);
        expect(server.groups).toEqual(client.groups);
        expect(server.written).toEqual(client.written);
        expect(client.groups.map((g) => g.questionId)).toEqual([
          'd1',
          'd2',
          'b1',
        ]);
        for (const grid of [1, 2] as const) {
          const input = { entries: client.entries, grid, stems: true };
          expect(serverPages(input), `${lead} / ${grid}`).toEqual(
            clientPages(input)
          );
        }
      }
      const plan = {
        ...clientInput,
        questions: questions.filter((q) => !['d3', 'd4', 'b2'].includes(q.id)),
        questionCount: questions.length,
        blankChoices: true as const,
      };
      expect(serverPlan({ ...serverInput, ...plan }).batch).toEqual(
        clientPlan(plan).batch
      );
    }
  });
});

describe('client/server parity for rubric pages', () => {
  const level = (id: string, points: number, label: string, text = '') => ({
    id,
    label,
    points,
    ...(text ? { description: text } : {}),
  });
  const words = (n: number) => 'Clear evidence of careful work. '.repeat(n);
  const criterion = (id: string, n: number, wordy = 1): RubricCriterion => ({
    id,
    name: `Category ${id}`,
    description: words(wordy),
    levels: Array.from({ length: n }, (_, i) =>
      level(
        `${id}${i}`,
        i * 2,
        ['Below', 'Approaching', 'Meets', 'Exceeds', 'Beyond', 'Top'][i],
        words(wordy + i)
      )
    ),
  });
  const guide: RubricCriterion = {
    id: 'g',
    name: 'Thesis',
    description: words(2),
    levels: [0, 1, 2].map((p) => level(`g${p}`, p, `${p} of 2`)),
    guide: { examples: [] },
  };
  const rubric = (criteria: RubricCriterion[]): Rubric => ({
    id: 'r',
    title: 'R',
    criteria,
    createdAt: 0,
    updatedAt: 0,
  });
  const RUBRICS: Record<string, Rubric> = {
    'four levels': rubric([criterion('a', 4), criterion('b', 4, 2)]),
    'mixed level counts': rubric([criterion('a', 6), criterion('b', 2)]),
    'shrinks to fit': rubric(
      Array.from({ length: 4 }, (_, i) => criterion(`s${i}`, 4, 3))
    ),
    'splits across pages': rubric(
      Array.from({ length: 12 }, (_, i) => criterion(`p${i}`, 4, 6))
    ),
    'scoring guide': rubric([guide, { ...guide, id: 'h' }]),
    'one huge category': rubric([criterion('z', 3, 120)]),
  };

  it('plans every rubric page identically, in both level orders', () => {
    for (const [name, r] of Object.entries(RUBRICS))
      for (const order of ['high-first', 'low-first'] as const) {
        const input = { questionId: 'q', label: '2', rubric: r, order };
        expect(serverRubricPages(input), `${name} / ${order}`).toEqual(
          clientRubricPages(input)
        );
      }
  });

  it('appends the same rubric pages to a sheet and stamps the same batch', () => {
    const entries: PaperSheetEntry[] = [
      { kind: 'mc', questionId: 'm1', label: '1' },
      { kind: 'written', questionId: 'q2', label: '2', size: 'M' },
    ];
    const rubrics = [
      {
        questionId: 'q2',
        label: '2',
        rubric: RUBRICS['four levels'],
        order: 'high-first' as const,
      },
      {
        questionId: 'q2',
        label: '2',
        rubric: RUBRICS['splits across pages'],
        order: 'high-first' as const,
      },
    ];
    for (const grid of [1, 2, 'questions'] as PaperGrid[]) {
      const input = { entries, grid, stems: true, rubrics };
      const client = clientPages(input);
      expect(serverPages(input), String(grid)).toEqual(client);
      if (!client.ok) continue;
      expect(client.pageMaps.at(-1)?.orientation).toBe('landscape');
    }
  });

  it('turns a rubric-graded box into a rubric page instead of a score row', () => {
    const questions: QuizQuestion[] = [
      {
        ...question('f1', '', [], 'free-response'),
        points: 8,
        rubricSnapshot: RUBRICS['four levels'],
      },
      { ...question('f2', '', [], 'free-response'), points: 3 },
    ];
    const quiz = {
      id: 'q',
      title: 'T',
      questions,
      createdAt: 0,
      updatedAt: 0,
    } as QuizData;
    for (const rubricPages of [true, false]) {
      const options = { written: true, scoreBubbles: true, rubricPages };
      const client = clientAnalyze(quiz, options);
      const server = serverAnalyze(questions, options);
      expect(server.entries).toEqual(client.entries);
      expect(server.rubrics.map((r) => r.questionId)).toEqual(
        client.rubrics.map((r) => r.questionId)
      );
      const f1 = client.entries.find((e) => e.questionId === 'f1');
      expect(f1?.kind === 'written' ? f1.points : null).toBe(
        rubricPages ? undefined : 8
      );
      expect(client.rubrics).toHaveLength(rubricPages ? 1 : 0);
    }
  });

  it('agrees that a malformed rubric snapshot prints no rubric page', () => {
    const good = RUBRICS['four levels'];
    const level = good.criteria[0].levels[0];
    const bad = [
      {
        criteria: [
          { ...good.criteria[0], levels: [{ ...level, points: '<b>4</b>' }] },
        ],
      },
      { criteria: [{ ...good.criteria[0], id: 7 }] },
      { criteria: [{ ...good.criteria[0], levels: [{ ...level, id: null }] }] },
      { criteria: [{ ...good.criteria[0], levels: [] }] },
      { criteria: ['x'] },
    ];
    for (const snapshot of bad) {
      const questions = [
        {
          ...question('f1', '', [], 'free-response'),
          points: 8,
          rubricSnapshot: snapshot,
        },
      ] as unknown as QuizQuestion[];
      const quiz = {
        id: 'q',
        title: 'T',
        questions,
        createdAt: 0,
        updatedAt: 0,
      } as QuizData;
      const options = { written: true, scoreBubbles: true, rubricPages: true };
      const client = clientAnalyze(quiz, options);
      const server = serverAnalyze(questions, options);
      expect(client.rubrics).toHaveLength(0);
      expect(server.rubrics).toHaveLength(0);
      expect(server.entries).toEqual(client.entries);
    }
  });
});
