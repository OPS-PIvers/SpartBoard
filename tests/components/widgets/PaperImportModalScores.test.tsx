import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { PaperImportModal } from '@/components/widgets/QuizWidget/components/PaperImportModal';
import type {
  ClassRoster,
  PaperBatch,
  PaperPageItem,
  PaperPageMap,
  PaperPendingReview,
  QuizData,
} from '@/types';
import { memoryCropStore } from '@/utils/paperCropStore';
import {
  paintSyntheticSheet,
  type SyntheticScoreMark,
} from '@/tests/testHelpers/paperSheetRaster';
import type { ImportPaperSheetPayload } from '@/utils/paperImportPlan';
import { planPaperPages } from '@/utils/paperPageMap';
import type { RasterizedPage } from '@/utils/paperScanRaster';
import { paperBatchTag } from '@/utils/paperSheetMarker';
import { buildPaperStubQuiz } from '@/utils/paperSheetPlan';
import { placeScoreRow, scoreRowLayout } from '@/utils/paperScoreRow';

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

const quiz: QuizData = {
  ...base,
  questions: base.questions.map((q, i) =>
    i === 2
      ? {
          id: q.id,
          type: 'free-response' as const,
          text: q.text,
          timeLimit: q.timeLimit,
          points: 4,
          correctAnswer: '',
          incorrectAnswers: [],
          paperBoxSize: 'M' as const,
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
const pageMaps: PaperPageMap[] = planned.pageMaps.map((m) => ({
  ...m,
  items: m.items.map((item): PaperPageItem => {
    if (item.kind !== 'written') return item;
    const layout = scoreRowLayout(4, item.boxMm.w);
    if (!layout) throw new Error('no row');
    const boxMm = { ...item.boxMm, h: item.boxMm.h - layout.heightMm };
    return { ...item, boxMm, score: placeScoreRow(layout, boxMm) };
  }),
}));

const batch: PaperBatch = {
  id: 'batch-scores',
  quizId: 'quiz-1',
  rosterIds: ['r1'],
  questionCount: 2,
  choiceCount: 4,
  seats: {
    1: { rosterId: 'r1', studentId: 's1' },
    2: { rosterId: 'r1', studentId: 's2' },
  },
  spareSeats: [],
  pagesPerSheet: 1,
  layoutVersion: 2,
  scoreBubbles: true,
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

const sheet = (seat: number, scoreMarks: SyntheticScoreMark[]) =>
  paintSyntheticSheet({
    marker: {
      batchTag: paperBatchTag(batch.id),
      seat,
      page: 1,
      isKeySheet: false,
      readByMap: true,
    },
    questionCount: 0,
    choiceCount: 4,
    pageMap: pageMaps[0],
    marks: [
      { row: 0, choice: 1 },
      { row: 1, choice: 2 },
    ],
    writing: [{ questionId: 's3' }],
    scoreMarks,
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

const setup = (
  pages: RasterizedPage['page'][],
  shown: { quiz: QuizData; batch: PaperBatch } = { quiz, batch }
) => {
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
  render(
    <PaperImportModal
      quiz={shown.quiz}
      uid="teacher-1"
      batches={[shown.batch]}
      rosters={[roster]}
      assignments={[]}
      onCreateAssignment={() => Promise.resolve('assignment-1')}
      onImport={onImport}
      onUploadCrop={() => Promise.resolve()}
      checkQuota={() => Promise.resolve({ disabled: false, remaining: 300 })}
      onSaveQuiz={() => Promise.resolve()}
      onSavePending={() => Promise.resolve()}
      onClose={vi.fn()}
      onError={vi.fn()}
      rasterize={rasterizer(pages)}
      cropWritten={() =>
        Promise.resolve(new Blob(['crop'], { type: 'image/webp' }))
      }
      cropStore={memoryCropStore()}
    />
  );
  if (pages.length === 0) return { onImport };
  fireEvent.change(screen.getByLabelText('Scan file'), {
    target: {
      files: [
        new File([new Uint8Array(4)], 'scan.pdf', { type: 'application/pdf' }),
      ],
    },
  });
  return { onImport };
};

const importAll = async (onImport: ReturnType<typeof setup>['onImport']) => {
  await waitFor(() => expect(screen.getByText('Uploaded')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /^Import 2 sheets$/ }));
  await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
  const [, , sheets] = onImport.mock.calls[0];
  return new Map(sheets.map((s: ImportPaperSheetPayload) => [s.seat, s]));
};

describe('PaperImportModal with score bubbles', () => {
  it('sends clean bubbled scores with the import and shows them on the crops', async () => {
    const { onImport } = setup([
      sheet(1, [{ questionId: 's3', values: [3] }]),
      sheet(2, [{ questionId: 's3', values: [2, 0.5] }]),
    ]);
    await waitFor(() =>
      expect(screen.getByLabelText('Written answers')).toBeInTheDocument()
    );
    expect(screen.getByText('Score 3')).toBeInTheDocument();
    expect(screen.getByText('Score 2.5')).toBeInTheDocument();
    expect(screen.queryByText(/to review/)).toBeNull();

    const bySeat = await importAll(onImport);
    expect(bySeat.get(1)?.written?.[0].score).toBe(3);
    expect(bySeat.get(2)?.written?.[0].score).toBe(2.5);
  });

  it('lists a doubtful score for review and sends what the teacher enters', async () => {
    const { onImport } = setup([
      sheet(1, [{ questionId: 's3', values: [1, 2] }]),
      sheet(2, []),
    ]);
    await waitFor(() =>
      expect(screen.getByText('More than one bubble')).toBeInTheDocument()
    );
    expect(screen.getByText(/score to review/)).toBeInTheDocument();
    expect(
      screen.getByAltText('Question 3 score as scanned')
    ).toBeInTheDocument();

    const field = screen.getByLabelText('Question 3 score');
    fireEvent.change(field, { target: { value: '5' } });
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/score to review/)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '1.5' } });
    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByLabelText('Question 3 score')).toBe(field);
    expect(screen.queryByText(/score to review/)).toBeNull();

    const bySeat = await importAll(onImport);
    expect(bySeat.get(1)?.written?.[0].score).toBe(1.5);
    expect(bySeat.get(2)?.written?.[0]).not.toHaveProperty('score');
  });

  it('reviews a score out of the total the sheet printed after the question total changed', async () => {
    const rescored = {
      quiz: {
        ...quiz,
        questions: quiz.questions.map((q) =>
          q.id === 's3' ? { ...q, points: 10 } : q
        ),
      },
      batch: {
        ...batch,
        pageMaps: pageMaps.map((m) => ({
          ...m,
          items: m.items.map((i) =>
            i.kind === 'written' && i.score
              ? { ...i, score: { ...i.score, points: 4 } }
              : i
          ),
        })),
      },
    };
    setup(
      [
        sheet(1, [{ questionId: 's3', values: [4, 0.5] }]),
        sheet(2, [{ questionId: 's3', values: [3] }]),
      ],
      rescored
    );
    const input = await screen.findByLabelText('Question 3 score');
    expect(screen.getByText('More than 4 points')).toBeInTheDocument();
    expect(screen.getByText('of 4')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '5' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('asks again about a parked score over the total the sheet printed', async () => {
    const parkedBatch: PaperBatch = {
      ...batch,
      pageMaps: pageMaps.map((m) => ({
        ...m,
        items: m.items.map((i) =>
          i.kind === 'written' && i.score
            ? { ...i, score: { ...i.score, points: 4 } }
            : i
        ),
      })),
    };
    const parkedSheet = (seat: number) => ({
      seat,
      kind: 'student' as const,
      student: { rosterId: 'r1', studentId: `s${seat}` },
      answers: [
        { question: 0, choice: 1 },
        { question: 1, choice: 2 },
      ],
      pagesSeen: [1],
      missingPages: [],
      isBlank: false,
      flags: [],
    });
    const box = (seat: number, score: number) => ({
      seat,
      questionId: 's3',
      page: 1,
      state: 'ink' as const,
      uploaded: true,
      scoreRow: true as const,
      score,
      scoreReviewed: true as const,
    });
    const pendingReview: PaperPendingReview = {
      savedAt: Date.UTC(2026, 11, 30),
      assignmentId: '',
      keySheet: null,
      unreadablePages: [],
      foreignPages: [],
      unknownPages: [],
      key: {},
      keyConfirmed: false,
      spareAssignments: {},
      targets: {},
      sheets: [parkedSheet(1), parkedSheet(2)],
      written: { scanId: 'scan-parked', boxes: [box(1, 6), box(2, 3)] },
    };
    setup([], {
      quiz: {
        ...quiz,
        questions: quiz.questions.map((q) =>
          q.id === 's3' ? { ...q, points: 10 } : q
        ),
      },
      batch: { ...parkedBatch, pendingReview },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Resume review' }));
    expect(await screen.findByText('More than 4 points')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Question 3 score')).toHaveLength(2);
    expect(
      screen.getAllByRole('button', { name: 'Question 3: ungraded' })[0]
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves a doubtful score ungraded when the teacher says so', async () => {
    const { onImport } = setup([
      sheet(1, [{ questionId: 's3', values: [1, 2] }]),
      sheet(2, []),
    ]);
    const ungraded = await screen.findByRole('button', {
      name: 'Question 3: ungraded',
    });
    fireEvent.click(ungraded);
    expect(ungraded).toHaveAttribute('aria-pressed', 'true');
    const bySeat = await importAll(onImport);
    expect(bySeat.get(1)?.written?.[0]).not.toHaveProperty('score');
  });

  it('lists the scores and rubrics the import kept, including after a replace', async () => {
    const { onImport } = setup([
      sheet(1, [{ questionId: 's3', values: [3] }]),
      sheet(2, [{ questionId: 's3', values: [2] }]),
    ]);
    onImport
      .mockImplementationOnce(() =>
        Promise.resolve({
          written: [1],
          collisions: [
            {
              seat: 2,
              responseKey: 'r2',
              fromOtherBatch: false,
              existingSubmittedAt: null,
            },
          ],
          keptScores: [{ seat: 1, questionId: 's3', score: 3 }],
          skippedRubrics: [
            { seat: 1, questionId: 's3', criterionId: 'gone-1' },
            { seat: 1, questionId: 's3', criterionId: 'gone-2' },
            { seat: 1, questionId: 's3', criterionId: 'gone-1' },
          ],
        })
      )
      .mockImplementationOnce(() =>
        Promise.resolve({
          written: [2],
          collisions: [],
          keptScores: [
            { seat: 2, questionId: 's3', score: 2 },
            { seat: 1, questionId: 's3', score: 1.5, reason: 'scaled' },
          ],
          keptRubrics: [{ seat: 2, questionId: 's3' }],
        })
      );

    await importAll(onImport);
    expect(
      await screen.findByText('Manually graded score is kept')
    ).toBeInTheDocument();
    expect(screen.getByText('Skipped rubric categories')).toBeInTheDocument();
    expect(screen.getByText(/2 removed categories/)).toBeInTheDocument();
    expect(screen.queryByText(/Manually graded rubric/)).toBeNull();

    fireEvent.click(screen.getByLabelText('Replace seat 2'));
    fireEvent.click(screen.getByRole('button', { name: 'Replace selected' }));
    expect(
      await screen.findByText('Manually graded scores are kept')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Manually graded rubric is kept')
    ).toBeInTheDocument();
    expect(screen.getByText(/paper score 3/)).toBeInTheDocument();
    expect(screen.getByText(/paper score 2/)).toBeInTheDocument();
    expect(screen.getByText('Score is kept')).toBeInTheDocument();
    expect(screen.queryByText(/1\.5/)).toBeNull();
    expect(screen.getByText('Skipped rubric categories')).toBeInTheDocument();
  });
});
