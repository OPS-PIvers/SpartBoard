import { describe, expect, it } from 'vitest';
import type { ClassRoster, PaperBatch, QuizData } from '@/types';
import {
  assemblePaperScan,
  skipSheetPage,
  type ScannedPage,
} from './paperImportAssemble';
import { buildImportPayload } from './paperImportPlan';
import { paperBatchTag } from './paperSheetMarker';
import type { RubricCriterionRead, RubricPageRead } from './paperSheetReader';

// Page 1 an MC row, page 2 the rubric page (QUIZ_PAPER_RUBRIC_PAGES.md D5, D6).
const batch: PaperBatch = {
  id: 'batch-rubric',
  quizId: 'quiz-1',
  rosterIds: ['r1'],
  questionCount: 1,
  choiceCount: 4,
  seats: {
    1: { rosterId: 'r1', studentId: 's1' },
    2: { rosterId: 'r1', studentId: 's2' },
  },
  spareSeats: [],
  keySheetSeat: 3,
  pagesPerSheet: 2,
  createdAt: 0,
  layoutVersion: 2,
  rubricPages: true,
  versions: [
    { label: 'Version A', servedQuestionIds: ['q1', 'fr'], swaps: {} },
    {
      label: 'Version B',
      servedQuestionIds: ['q1', 'fr-b'],
      swaps: { fr: 'fr-b' },
    },
  ],
  seatVersions: { 1: 0, 2: 1 },
  pageMaps: [
    {
      page: 1,
      grid: 2,
      items: [
        {
          kind: 'mc',
          questionId: 'q1',
          sheetRow: 0,
          label: '1',
          originMm: { x: 24, y: 58 },
        },
      ],
    },
    { page: 2, grid: 2, orientation: 'landscape', items: [] },
  ],
};

const crit = (
  criterionId: string,
  levelId: string | null,
  doubt?: RubricCriterionRead['doubt']
): RubricCriterionRead => ({
  criterionId,
  levelId,
  ...(doubt ? { doubt } : {}),
  fills: [],
  rowMm: { x: 20, y: 60, w: 240, h: 20 },
});

const scanned = (
  scanIndex: number,
  seat: number,
  pageNo: number,
  rubrics?: RubricPageRead[],
  choice: number | null = null
): ScannedPage => ({
  scanIndex,
  read: {
    status: 'ok',
    marker: {
      batchTag: paperBatchTag(batch.id),
      seat,
      page: pageNo,
      isKeySheet: false,
      readByMap: true,
    },
    rotated: false,
    rows:
      pageNo === 1
        ? [
            {
              indexOnPage: 0,
              sheetRow: 0,
              choice,
              fills: [],
              crop: { x: 0, y: 0, w: 1, h: 1 },
            },
          ]
        : [],
    written: [],
    ...(rubrics ? { rubrics, orientation: 'landscape' as const } : {}),
    mmToPx: { a: 1, b: 0, c: 0, d: 0, e: 1, f: 0 },
    registrationResidualMm: 0.1,
    pxPerMm: 7.87,
  },
});

const rubricPage = (criteria: RubricCriterionRead[]): RubricPageRead[] => [
  { questionId: 'fr', label: '2', page: 2, criteria },
];

describe('assembling rubric pages', () => {
  it('carries each category’s level and doubt, under the seat’s own question', () => {
    const { sheets } = assemblePaperScan(batch, [
      scanned(0, 1, 1),
      scanned(
        1,
        1,
        2,
        rubricPage([
          crit('a', 'a-2'),
          crit('b', null, 'multiple'),
          crit('c', null),
        ])
      ),
      scanned(2, 2, 2, rubricPage([crit('a', 'a-1')])),
    ]);
    expect(sheets[0].rubrics).toEqual([
      {
        questionId: 'fr',
        label: '2',
        page: 2,
        scanIndex: 1,
        picks: [
          { criterionId: 'a', levelId: 'a-2' },
          { criterionId: 'b', levelId: null, doubt: 'multiple' },
          { criterionId: 'c', levelId: null },
        ],
      },
    ]);
    // Seat 2 printed version 1, which swaps in another question (D15).
    expect(sheets[1].rubrics?.[0].questionId).toBe('fr-b');
    expect(sheets[0].isBlank).toBe(false);
    expect(sheets[1].isBlank).toBe(false);
  });

  it('keeps the later scan of a rubric page', () => {
    const { sheets } = assemblePaperScan(batch, [
      scanned(0, 1, 2, rubricPage([crit('a', 'a-1')])),
      scanned(1, 1, 2, rubricPage([crit('a', 'a-3')])),
    ]);
    expect(sheets[0].rubrics?.map((r) => r.picks[0].levelId)).toEqual(['a-3']);
  });

  it('treats a sheet whose only ink is a blank rubric page as blank, and a bubbled one as not', () => {
    const blank = assemblePaperScan(batch, [
      scanned(0, 1, 1),
      scanned(1, 1, 2, rubricPage([crit('a', null)])),
    ]);
    expect(blank.sheets[0].isBlank).toBe(true);
    const graded = assemblePaperScan(batch, [
      scanned(0, 1, 1),
      scanned(1, 1, 2, rubricPage([crit('a', 'a-1')])),
    ]);
    expect(graded.sheets[0].isBlank).toBe(false);
  });

  it('drops a skipped rubric page', () => {
    const { sheets } = assemblePaperScan(batch, [
      scanned(0, 1, 1, undefined, 2),
      scanned(1, 1, 2, rubricPage([crit('a', 'a-1')])),
    ]);
    const [skipped] = skipSheetPage(batch, sheets, 2);
    expect(skipped.rubrics).toEqual([]);
    expect(skipped.isBlank).toBe(false);
  });
});

describe('rubric payload (D6)', () => {
  const rosters: ClassRoster[] = [
    {
      id: 'r1',
      name: 'Period 1',
      driveFileId: 'f',
      studentCount: 2,
      createdAt: 0,
      students: [
        { id: 's1', firstName: 'Sam', lastName: 'A', pin: '0001' },
        { id: 's2', firstName: 'Jo', lastName: 'B', pin: '0002' },
      ],
    },
  ];
  const quiz = {
    id: 'quiz-1',
    title: 'Essay',
    questions: [
      {
        id: 'q1',
        type: 'MC',
        text: 'Pick',
        correctAnswer: 'A',
        incorrectAnswers: ['B', 'C', 'D'],
        timeLimit: 0,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  } as unknown as QuizData;

  it('sends settled categories only, and nothing for a page with none', () => {
    const { sheets } = assemblePaperScan(batch, [
      scanned(0, 1, 1, undefined, 0),
      scanned(
        1,
        1,
        2,
        rubricPage([
          crit('a', 'a-2'),
          crit('b', null, 'multiple'),
          crit('c', null),
        ])
      ),
      scanned(2, 2, 1, undefined, 1),
      scanned(3, 2, 2, rubricPage([crit('a', null, 'unclear')])),
    ]);
    // The teacher settles seat 1's doubt in review.
    const settled = sheets.map((s) =>
      s.seat !== 1
        ? s
        : {
            ...s,
            rubrics: s.rubrics?.map((r) => ({
              ...r,
              picks: r.picks.map((p) =>
                p.criterionId === 'b'
                  ? {
                      criterionId: 'b',
                      levelId: 'b-0',
                      reviewed: true as const,
                    }
                  : p
              ),
            })),
          }
    );
    const { payload } = buildImportPayload({
      batch,
      quiz,
      rosters,
      sheets: settled,
      spareAssignments: {},
      scan: { uid: 't', scanId: 'scan-1' },
    });
    expect(payload.find((p) => p.seat === 1)?.rubrics).toEqual([
      {
        questionId: 'fr',
        page: 2,
        levels: [
          { criterionId: 'a', levelId: 'a-2' },
          { criterionId: 'b', levelId: 'b-0' },
        ],
      },
    ]);
    expect(payload.find((p) => p.seat === 2)?.rubrics).toBeUndefined();
  });
});
