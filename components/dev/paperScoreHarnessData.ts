// DEV-only: a page-map batch with score bubbles under its written boxes, for /paper-test-dev?view=import-scores.

import type { ClassRoster, PaperBatch, PaperPageItem, QuizData } from '@/types';
import { planPaperPages } from '@/utils/paperPageMap';
import { placeScoreRow, scoreRowLayout } from '@/utils/paperScoreRow';

const NOW = Date.UTC(2026, 10, 30, 15);

const mc = (n: number, text: string) => ({
  id: `m${n}`,
  timeLimit: 0,
  text,
  type: 'MC' as const,
  correctAnswer: 'Nucleus',
  incorrectAnswers: ['Ribosome', 'Vacuole', 'Cell wall'],
});

const fr = (id: string, text: string, points: number) => ({
  id,
  timeLimit: 0,
  text,
  type: 'free-response' as const,
  correctAnswer: '',
  incorrectAnswers: [],
  points,
  paperBoxSize: 'M' as const,
});

export const SCORE_QUIZ: QuizData = {
  id: 'quiz-scores',
  title: 'Cells unit test',
  questions: [
    mc(1, 'Which part of the cell holds its DNA?'),
    mc(2, 'Which part makes proteins?'),
    fr('w3', 'Explain how the cell membrane protects the cell.', 4),
    mc(4, 'Where does photosynthesis happen?'),
    fr('w5', 'Compare plant and animal cells.', 12),
  ],
  createdAt: NOW,
  updatedAt: NOW,
};

export const SCORE_POINTS: Record<string, number> = { w3: 4, w5: 12 };

const planned = planPaperPages({
  entries: SCORE_QUIZ.questions.map((q, i) =>
    q.type === 'free-response'
      ? {
          kind: 'written' as const,
          questionId: q.id,
          label: String(i + 1),
          size: 'M' as const,
        }
      : { kind: 'mc' as const, questionId: q.id, label: String(i + 1) }
  ),
  grid: 2,
  stems: false,
});
if (!planned.ok) throw new Error('score harness plan refused');

export const scoreHarnessBatch = (rosters: ClassRoster[]): PaperBatch => ({
  id: 'batch-scores',
  quizId: SCORE_QUIZ.id,
  rosterIds: [rosters[0].id],
  questionCount: 3,
  choiceCount: 4,
  seats: Object.fromEntries(
    rosters[0].students
      .slice(0, 6)
      .map((st, i) => [i + 1, { rosterId: rosters[0].id, studentId: st.id }])
  ),
  spareSeats: [],
  pagesPerSheet: planned.pageMaps.length,
  layoutVersion: 2,
  scoreBubbles: true,
  pageMaps: planned.pageMaps.map((m) => ({
    ...m,
    items: m.items.map((item): PaperPageItem => {
      if (item.kind !== 'written') return item;
      const layout = scoreRowLayout(
        SCORE_POINTS[item.questionId],
        item.boxMm.w
      );
      if (!layout) return item;
      const boxMm = { ...item.boxMm, h: item.boxMm.h - layout.heightMm };
      return { ...item, boxMm, score: placeScoreRow(layout, boxMm) };
    }),
  })),
  createdAt: NOW,
});
