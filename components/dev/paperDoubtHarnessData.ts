// DEV-only: a plain bubble batch plus a painted scan with doubtful and blank rows, for /paper-test-dev?view=import-doubts.

import type { ClassRoster, PaperBatch, QuizData } from '@/types';
import { paperBatchTag } from '@/utils/paperSheetMarker';
import type { RasterizedPage } from '@/utils/paperScanRaster';
import type { RasterPage, RectPx } from '@/utils/paperSheetReader';
import {
  paintSyntheticSheet,
  type SyntheticMark,
} from '../../tests/testHelpers/paperSheetRaster';

const NOW = Date.UTC(2026, 11, 11, 15);
const COUNT = 8;

export const DOUBT_QUIZ: QuizData = {
  id: 'quiz-doubts',
  title: 'Cells unit test',
  questions: Array.from({ length: COUNT }, (_, i) => ({
    id: `d${i + 1}`,
    timeLimit: 0,
    text: `Question ${i + 1}`,
    type: 'MC' as const,
    correctAnswer: 'Nucleus',
    incorrectAnswers: ['Ribosome', 'Vacuole', 'Cell wall'],
  })),
  createdAt: NOW,
  updatedAt: NOW,
};

export const doubtHarnessBatch = (rosters: ClassRoster[]): PaperBatch => ({
  id: 'batch-doubts',
  quizId: DOUBT_QUIZ.id,
  rosterIds: [rosters[0].id],
  questionCount: COUNT,
  choiceCount: 4,
  seats: Object.fromEntries(
    rosters[0].students
      .slice(0, 3)
      .map((st, i) => [i + 1, { rosterId: rosters[0].id, studentId: st.id }])
  ),
  spareSeats: [],
  pagesPerSheet: 1,
  createdAt: NOW,
});

const solid = (row: number, choice: number): SyntheticMark => ({ row, choice });

// Seat 1: two bubbles on 3, a faint mark on 5, a mark too light to read on 7. Seat 2: clean. Seat 3: stopped after 4.
const SEAT_MARKS: SyntheticMark[][] = [
  [
    solid(0, 0),
    solid(1, 1),
    solid(2, 0),
    solid(2, 2),
    solid(3, 3),
    { row: 4, choice: 1, density: 0.04 },
    { row: 6, choice: 3, density: 0.02 },
    solid(5, 0),
    solid(7, 2),
  ],
  Array.from({ length: COUNT }, (_, r) => solid(r, r % 4)),
  [solid(0, 0), solid(1, 2), solid(2, 1), solid(3, 3)],
];

/** Cut a row out of a painted page as a PNG, as the real scan reader does. */
const cropOf =
  (page: RasterPage) =>
  (rect: RectPx): string => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, rect.w);
    canvas.height = Math.max(1, rect.h);
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    const full = new ImageData(
      new Uint8ClampedArray(page.data),
      page.width,
      page.height
    );
    ctx.putImageData(full, -rect.x, -rect.y);
    return canvas.toDataURL('image/png');
  };

export const doubtHarnessScan = (
  batch: PaperBatch
): (() => AsyncGenerator<RasterizedPage>) =>
  async function* () {
    for (let seat = 1; seat <= SEAT_MARKS.length; seat += 1) {
      const page = paintSyntheticSheet({
        marker: {
          batchTag: paperBatchTag(batch.id),
          seat,
          page: 1,
          isKeySheet: false,
        },
        questionCount: COUNT,
        choiceCount: 4,
        marks: SEAT_MARKS[seat - 1],
        pxPerMm: 6,
        seed: seat,
      });
      yield { pageNumber: seat, page, crop: cropOf(page) };
      await Promise.resolve();
    }
  };
