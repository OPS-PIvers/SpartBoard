// DEV-only: a page-map batch ending in a rubric page, plus a painted scan of it, for /paper-test-dev?view=import-rubrics.

import type { ClassRoster, PaperBatch, QuizData, Rubric } from '@/types';
import { planPaperPages } from '@/utils/paperPageMap';
import { planRubricPages } from '@/utils/paperRubricPage';
import { paperBatchTag } from '@/utils/paperSheetMarker';
import type { RasterizedPage } from '@/utils/paperScanRaster';
import {
  paintSyntheticRubricPage,
  paintSyntheticSheet,
  type SyntheticRubricMark,
} from '@/tests/testHelpers/paperSheetRaster';

const NOW = Date.UTC(2026, 10, 30, 15);

const LEVELS = ['Beginning', 'Developing', 'Proficient', 'Advanced'];
const RUBRIC: Rubric = {
  id: 'rubric-essay',
  title: 'Cell essay',
  criteria: [
    'Claim',
    'Evidence from the text',
    'Scientific vocabulary',
    'Organization',
  ].map((name, c) => ({
    id: `c${c}`,
    name,
    description: 'What this category looks for in the answer.',
    levels: LEVELS.map((label, i) => ({
      id: `c${c}-l${i}`,
      label,
      points: i + 1,
      description: 'Describes the work at this level in a sentence or two.',
    })),
  })),
  createdAt: NOW,
  updatedAt: NOW,
};

export const RUBRIC_QUIZ: QuizData = {
  id: 'quiz-rubrics',
  title: 'Cells unit test',
  questions: [
    {
      id: 'm1',
      timeLimit: 0,
      text: 'Which part of the cell holds its DNA?',
      type: 'MC',
      correctAnswer: 'Nucleus',
      incorrectAnswers: ['Ribosome', 'Vacuole', 'Cell wall'],
    },
    {
      id: 'w2',
      timeLimit: 0,
      text: 'Explain how the cell membrane protects the cell.',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      points: 16,
      paperBoxSize: 'M',
      rubricSnapshot: RUBRIC,
    },
  ],
  createdAt: NOW,
  updatedAt: NOW,
};

const planned = planPaperPages({
  entries: [
    { kind: 'mc', questionId: 'm1', label: '1' },
    { kind: 'written', questionId: 'w2', label: '2', size: 'M' },
  ],
  grid: 2,
  stems: false,
});
if (!planned.ok) throw new Error('rubric harness plan refused');
const PAGE_MAPS = [
  ...planned.pageMaps,
  {
    page: planned.pageMaps.length + 1,
    grid: 2 as const,
    orientation: 'landscape' as const,
    items: planRubricPages({
      questionId: 'w2',
      label: '2',
      rubric: RUBRIC,
      order: 'high-first',
    }),
  },
];

export const rubricHarnessBatch = (rosters: ClassRoster[]): PaperBatch => ({
  id: 'batch-rubrics',
  quizId: RUBRIC_QUIZ.id,
  rosterIds: [rosters[0].id],
  questionCount: 1,
  choiceCount: 4,
  seats: Object.fromEntries(
    rosters[0].students
      .slice(0, 3)
      .map((st, i) => [i + 1, { rosterId: rosters[0].id, studentId: st.id }])
  ),
  spareSeats: [],
  pagesPerSheet: PAGE_MAPS.length,
  layoutVersion: 2,
  rubricPages: true,
  pageMaps: PAGE_MAPS,
  createdAt: NOW,
});

const SEAT_MARKS: SyntheticRubricMark[][] = [
  // Two bubbles in one category and a faint one in another.
  [
    { criterionId: 'c0', levelId: 'c0-l1' },
    { criterionId: 'c0', levelId: 'c0-l3' },
    { criterionId: 'c1', levelId: 'c1-l2', density: 0.075 },
    { criterionId: 'c2', levelId: 'c2-l2' },
    { criterionId: 'c3', levelId: 'c3-l1' },
  ],
  [
    { criterionId: 'c0', levelId: 'c0-l3' },
    { criterionId: 'c1', levelId: 'c1-l3' },
    { criterionId: 'c2', levelId: 'c2-l2' },
    { criterionId: 'c3', levelId: 'c3-l3' },
  ],
  [
    { criterionId: 'c0', levelId: 'c0-l2' },
    { criterionId: 'c1', levelId: 'c1-l0' },
    { criterionId: 'c1', levelId: 'c1-l2' },
    { criterionId: 'c3', levelId: 'c3-l2' },
  ],
];

/** A painted scan of three sheets, rubric pages fed every way a copier can. */
export const rubricHarnessScan = (
  batch: PaperBatch
): (() => AsyncGenerator<RasterizedPage>) =>
  async function* () {
    const feeds = ['cw', 'wide', 'ccw'] as const;
    let n = 0;
    for (let seat = 1; seat <= 3; seat += 1) {
      const marker = (page: number) => ({
        batchTag: paperBatchTag(batch.id),
        seat,
        page,
        isKeySheet: false,
        readByMap: true as const,
      });
      const pages = [
        paintSyntheticSheet({
          marker: marker(1),
          questionCount: 0,
          choiceCount: 4,
          pageMap: PAGE_MAPS[0],
          marks: [{ row: 0, choice: seat % 4 }],
          writing: [{ questionId: 'w2' }],
          pxPerMm: 6,
          seed: seat,
        }),
        paintSyntheticRubricPage({
          marker: marker(PAGE_MAPS.length),
          pageMap: PAGE_MAPS[PAGE_MAPS.length - 1],
          marks: SEAT_MARKS[seat - 1],
          feed: feeds[seat - 1],
          printedPoints: true,
          cellText: true,
          pxPerMm: 6,
          seed: seat,
        }),
      ];
      for (const page of pages) {
        n += 1;
        yield { pageNumber: n, page, crop: () => '' };
        // Let the dialog paint between pages, as a real scan does.
        await Promise.resolve();
      }
    }
  };
