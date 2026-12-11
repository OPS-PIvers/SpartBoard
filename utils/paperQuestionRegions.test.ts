import { describe, expect, it } from 'vitest';
import type { PaperBatch, QuizData } from '@/types';
import { planPaperPages } from './paperPageMap';
import { paperQuestionRegions, REGION_PAD_MM } from './paperQuestionRegions';
import {
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  mcRowOriginMm,
  rowRectAtOriginMm,
} from './paperSheetLayout';

const mc = (id: string) => ({
  id,
  timeLimit: 0,
  text: `Question ${id}`,
  type: 'MC' as const,
  correctAnswer: 'A',
  incorrectAnswers: ['B', 'C', 'D'],
});
const fr = (id: string) => ({
  id,
  timeLimit: 0,
  text: `Explain ${id}`,
  type: 'free-response' as const,
  correctAnswer: '',
  incorrectAnswers: [],
  paperBoxSize: 'M' as const,
});

const baseBatch = (over: Partial<PaperBatch>): PaperBatch => ({
  id: 'b',
  quizId: 'q',
  rosterIds: [],
  questionCount: 0,
  choiceCount: 4,
  seats: {},
  spareSeats: [],
  pagesPerSheet: 1,
  createdAt: 0,
  ...over,
});

const inside = (
  outer: { x: number; y: number; w: number; h: number },
  inner: typeof outer
) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

describe('paperQuestionRegions', () => {
  it('places a bubble-only sheet row on the right page and column', () => {
    const questions = Array.from({ length: 60 }, (_, i) => mc(`m${i}`));
    const quiz = { id: 'q', title: 'T', questions } as unknown as QuizData;
    const batch = baseBatch({ questionCount: 60, pagesPerSheet: 2 });
    const [first] = paperQuestionRegions(quiz, batch, 1, 'm0');
    const row0 = rowRectAtOriginMm(mcRowOriginMm(0, 2), 4, 2);
    expect(first.page).toBe(1);
    expect(inside(first.rectMm, row0)).toBe(true);
    expect(first.rectMm.x).toBeCloseTo(row0.x - REGION_PAD_MM);

    const [late] = paperQuestionRegions(quiz, batch, 1, 'm52');
    expect(late.page).toBe(2);
    expect(
      inside(late.rectMm, rowRectAtOriginMm(mcRowOriginMm(2, 2), 4, 2))
    ).toBe(true);
  });

  it('reads written boxes and their headers from the page maps', () => {
    const quiz = {
      id: 'q',
      title: 'T',
      questions: [mc('m1'), fr('w2')],
    } as unknown as QuizData;
    const planned = planPaperPages({
      entries: [
        { kind: 'mc', questionId: 'm1', label: '1' },
        { kind: 'written', questionId: 'w2', label: '2', size: 'M' },
      ],
      grid: 2,
      stems: true,
    });
    if (!planned.ok) throw new Error('plan refused');
    const batch = baseBatch({
      questionCount: 1,
      layoutVersion: 2,
      pageMaps: planned.pageMaps,
      pagesPerSheet: planned.pageMaps.length,
    });
    const written = planned.pageMaps
      .flatMap((m) => m.items.map((item) => ({ page: m.page, item })))
      .find((x) => x.item.questionId === 'w2' && x.item.kind === 'written');
    if (!written || written.item.kind !== 'written') throw new Error('no box');
    const [region] = paperQuestionRegions(quiz, batch, 1, 'w2');
    expect(region.page).toBe(written.page);
    expect(inside(region.rectMm, written.item.boxMm)).toBe(true);
    expect(inside(region.rectMm, written.item.headerMm)).toBe(true);
    expect(region.rectMm.x).toBeGreaterThanOrEqual(0);
    expect(region.rectMm.y + region.rectMm.h).toBeLessThanOrEqual(
      PAGE_HEIGHT_MM
    );
    expect(region.rectMm.x + region.rectMm.w).toBeLessThanOrEqual(
      PAGE_WIDTH_MM
    );
  });

  it('returns nothing for a question the sheet never printed', () => {
    const quiz = {
      id: 'q',
      title: 'T',
      questions: [mc('m1')],
    } as unknown as QuizData;
    expect(
      paperQuestionRegions(quiz, baseBatch({ questionCount: 1 }), 1, 'nope')
    ).toEqual([]);
  });
});
