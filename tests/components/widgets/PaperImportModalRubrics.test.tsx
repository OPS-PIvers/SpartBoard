import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { PaperImportModal } from '@/components/widgets/QuizWidget/components/PaperImportModal';
import type {
  ClassRoster,
  PaperBatch,
  PaperPageMap,
  PaperPendingReview,
  QuizData,
  Rubric,
} from '@/types';
import { memoryCropStore } from '@/utils/paperCropStore';
import {
  paintSyntheticRubricPage,
  paintSyntheticSheet,
  type SyntheticRubricMark,
} from '@/tests/testHelpers/paperSheetRaster';
import type { ImportPaperSheetPayload } from '@/utils/paperImportPlan';
import { planPaperPages } from '@/utils/paperPageMap';
import { planRubricPages } from '@/utils/paperRubricPage';
import type { RasterizedPage } from '@/utils/paperScanRaster';
import { paperBatchTag } from '@/utils/paperSheetMarker';
import { buildPaperStubQuiz } from '@/utils/paperSheetPlan';

vi.mock('@/components/quiz/targets/TargetPicker', () => ({
  TargetPicker: () => null,
}));

const base = buildPaperStubQuiz({
  quizId: 'quiz-1',
  title: 'Paper quiz',
  questionCount: 3,
  choiceCount: 4,
  createdAt: 0,
  newQuestionId: (() => {
    let n = 0;
    return () => `s${(n += 1)}`;
  })(),
});

const rubric: Rubric = {
  id: 'r1',
  title: 'Essay',
  criteria: ['Ideas', 'Organization'].map((name, c) => ({
    id: `c${c}`,
    name,
    levels: ['Beginning', 'Developing', 'Proficient'].map((label, i) => ({
      id: `c${c}-l${i}`,
      label,
      points: i + 1,
    })),
  })),
  createdAt: 0,
  updatedAt: 0,
};

// Question 3 is written and graded by the rubric.
const quiz: QuizData = {
  ...base,
  questions: base.questions.map((q, i) =>
    i === 2
      ? {
          id: q.id,
          type: 'free-response' as const,
          text: q.text,
          timeLimit: q.timeLimit,
          points: 6,
          correctAnswer: '',
          incorrectAnswers: [],
          paperBoxSize: 'M' as const,
          rubricSnapshot: rubric,
        }
      : q
  ),
};

const planned = planPaperPages({
  entries: [
    { kind: 'mc', questionId: 's1', label: '1' },
    { kind: 'mc', questionId: 's2', label: '2' },
    { kind: 'written', questionId: 's3', label: '3', size: 'M' },
  ],
  grid: 2,
  stems: false,
});
if (!planned.ok) throw new Error('plan refused');
const pageMaps: PaperPageMap[] = [
  ...planned.pageMaps,
  {
    page: 2,
    grid: 2,
    orientation: 'landscape',
    items: planRubricPages({
      questionId: 's3',
      label: '3',
      rubric,
      order: 'low-first',
    }),
  },
];

const batch: PaperBatch = {
  id: 'batch-rubrics',
  quizId: 'quiz-1',
  rosterIds: ['r1'],
  questionCount: 2,
  choiceCount: 4,
  seats: {
    1: { rosterId: 'r1', studentId: 's1' },
    2: { rosterId: 'r1', studentId: 's2' },
  },
  spareSeats: [],
  pagesPerSheet: 2,
  layoutVersion: 2,
  rubricPages: true,
  pageMaps,
  createdAt: Date.UTC(2026, 10, 30),
};

const roster: ClassRoster = {
  id: 'r1',
  name: 'Period 1',
  driveFileId: 'f',
  studentCount: 2,
  createdAt: 0,
  students: [
    { id: 's1', firstName: 'Sam', lastName: 'Alvarez', pin: '0001' },
    { id: 's2', firstName: 'Jo', lastName: 'Baker', pin: '0002' },
  ],
};

const marker = (seat: number, page: number) => ({
  batchTag: paperBatchTag(batch.id),
  seat,
  page,
  isKeySheet: false,
  readByMap: true as const,
});

const answers = (seat: number) =>
  paintSyntheticSheet({
    marker: marker(seat, 1),
    questionCount: 0,
    choiceCount: 4,
    pageMap: pageMaps[0],
    marks: [
      { row: 0, choice: 1 },
      { row: 1, choice: 2 },
    ],
    writing: [{ questionId: 's3' }],
    pxPerMm: 6,
    seed: seat,
  });

const rubricPage = (
  seat: number,
  marks: SyntheticRubricMark[],
  feed: 'cw' | 'ccw' | 'wide'
) =>
  paintSyntheticRubricPage({
    marker: marker(seat, 2),
    pageMap: pageMaps[1],
    marks,
    feed,
    printedPoints: true,
    pxPerMm: 6,
    seed: seat,
  });

const rasterizer = (pages: RasterizedPage['page'][]) =>
  async function* (): AsyncGenerator<RasterizedPage> {
    let n = 0;
    for (const p of pages) {
      n += 1;
      yield { pageNumber: n, page: p, crop: () => 'data:image/png;base64,x' };
      await Promise.resolve();
    }
  };

type ImportFn = React.ComponentProps<typeof PaperImportModal>['onImport'];
type SaveFn = NonNullable<
  React.ComponentProps<typeof PaperImportModal>['onSavePending']
>;

const setup = () => {
  const onImport = vi.fn<ImportFn>().mockImplementation((_b, _a, sheets) =>
    Promise.resolve({
      written: sheets.map((s) => s.seat),
      collisions: [],
      keptWritten: [],
      jobsCreated: 1,
      pagesQueued: 1,
      pagesOverQuota: 0,
    })
  );
  const onSavePending = vi.fn<SaveFn>().mockResolvedValue(undefined);
  render(
    <PaperImportModal
      quiz={quiz}
      uid="teacher-1"
      batches={[batch]}
      rosters={[roster]}
      assignments={[]}
      onCreateAssignment={() => Promise.resolve('assignment-1')}
      onImport={onImport}
      onUploadCrop={() => Promise.resolve()}
      checkQuota={() => Promise.resolve({ disabled: false, remaining: 300 })}
      onSaveQuiz={() => Promise.resolve()}
      onSavePending={onSavePending}
      onClose={vi.fn()}
      onError={vi.fn()}
      rasterize={rasterizer([
        answers(1),
        // Two levels bubbled for Ideas.
        rubricPage(
          1,
          [
            { criterionId: 'c0', levelId: 'c0-l0' },
            { criterionId: 'c0', levelId: 'c0-l2' },
            { criterionId: 'c1', levelId: 'c1-l1' },
          ],
          'cw'
        ),
        answers(2),
        // The copier stood this one upright.
        rubricPage(
          2,
          [
            { criterionId: 'c0', levelId: 'c0-l2' },
            { criterionId: 'c1', levelId: 'c1-l2' },
          ],
          'wide'
        ),
      ])}
      cropWritten={() =>
        Promise.resolve(new Blob(['crop'], { type: 'image/webp' }))
      }
      cropStore={memoryCropStore()}
    />
  );
  fireEvent.change(screen.getByLabelText('Scan file'), {
    target: {
      files: [
        new File([new Uint8Array(4)], 'scan.pdf', { type: 'application/pdf' }),
      ],
    },
  });
  return { onImport, onSavePending };
};

describe('PaperImportModal with rubric pages', () => {
  it('lists a doubtful category for review and sends the levels with the import', async () => {
    const { onImport, onSavePending } = setup();
    await waitFor(() =>
      expect(screen.getByText('More than one bubble')).toBeInTheDocument()
    );
    expect(screen.getByText(/rubric category to/)).toBeInTheDocument();
    expect(screen.getByText('3. Ideas')).toBeInTheDocument();
    expect(
      await screen.findByAltText('Question 3 Ideas as scanned')
    ).toBeInTheDocument();

    // The parked review carries the rubric reads.
    await waitFor(() => expect(onSavePending).toHaveBeenCalled());
    const parked = onSavePending.mock.calls.at(-1)?.[1] as PaperPendingReview;
    expect(parked.written?.rubrics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          seat: 1,
          questionId: 's3',
          page: 2,
          picks: [
            { criterionId: 'c0', levelId: null, doubt: 'multiple' },
            { criterionId: 'c1', levelId: 'c1-l1' },
          ],
        }),
      ])
    );

    const level = screen.getByRole('button', {
      name: 'Question 3 Ideas: Proficient',
    });
    fireEvent.click(level);
    expect(level).toHaveAttribute('aria-pressed', 'true');
    // The row stays listed once settled.
    expect(screen.getByText('3. Ideas')).toBeInTheDocument();
    expect(screen.queryByText(/rubric category to/)).toBeNull();

    await waitFor(() =>
      expect(screen.getByText('Uploaded')).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /^Import 2 sheets$/ }));
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    const [, , sheets] = onImport.mock.calls[0];
    const bySeat = new Map(
      sheets.map((s: ImportPaperSheetPayload) => [s.seat, s])
    );
    expect(bySeat.get(1)?.rubrics).toEqual([
      {
        questionId: 's3',
        page: 2,
        levels: [
          { criterionId: 'c0', levelId: 'c0-l2' },
          { criterionId: 'c1', levelId: 'c1-l1' },
        ],
      },
    ]);
    expect(bySeat.get(2)?.rubrics).toEqual([
      {
        questionId: 's3',
        page: 2,
        levels: [
          { criterionId: 'c0', levelId: 'c0-l2' },
          { criterionId: 'c1', levelId: 'c1-l2' },
        ],
      },
    ]);
  });

  it('leaves a doubtful category blank when the teacher says so', async () => {
    const { onImport } = setup();
    const blank = await screen.findByRole('button', {
      name: 'Question 3 Ideas: blank',
    });
    fireEvent.click(blank);
    expect(blank).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(screen.getByText('Uploaded')).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /^Import 2 sheets$/ }));
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    const [, , sheets] = onImport.mock.calls[0];
    expect(sheets.find((s) => s.seat === 1)?.rubrics).toEqual([
      {
        questionId: 's3',
        page: 2,
        levels: [{ criterionId: 'c1', levelId: 'c1-l1' }],
      },
    ]);
  });
});
