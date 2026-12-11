// Where each question printed on a student's sheet, so the grader can cut it from the kept scan page.
import type { PaperBatch, PaperPageItem, QuizData } from '@/types';
import {
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  mcRowOriginMm,
  paperGridOf,
  questionsPerPage,
  rowRectAtOriginMm,
  type RectMm,
} from './paperSheetLayout';
import { itemRowRectMm } from './paperPageMap';
import { pageMapsForSeat } from './paperSheetVersions';
import { sheetRowQuestionIds } from './paperImportPlan';
import { scoreBubbles } from './paperScoreRow';

/** One page's part of a question, in sheet millimetres. */
export interface PaperQuestionRegion {
  /** Printed page number, as in the kept page's artifact id. */
  page: number;
  rectMm: RectMm;
}

/** Room kept beside a question so the student's stray marks and the margin stay in view. */
export const REGION_PAD_MM = 3;
/** Above and below, less: two-column rows sit 8 mm apart and the next row must not creep in. */
export const REGION_PAD_Y_MM = 1.5;

const union = (a: RectMm, b: RectMm): RectMm => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};

/** The question's area with padding, kept on the page. */
export function padRegion(rect: RectMm): RectMm {
  const x = Math.max(0, rect.x - REGION_PAD_MM);
  const y = Math.max(0, rect.y - REGION_PAD_Y_MM);
  return {
    x,
    y,
    w: Math.min(PAGE_WIDTH_MM, rect.x + rect.w + REGION_PAD_MM) - x,
    h: Math.min(PAGE_HEIGHT_MM, rect.y + rect.h + REGION_PAD_Y_MM) - y,
  };
}

function itemRect(
  item: PaperPageItem,
  choiceCount: number,
  grid: Parameters<typeof itemRowRectMm>[2]
): RectMm | null {
  if (item.kind === 'mc') {
    const row = itemRowRectMm(item, choiceCount, grid);
    // A question-text block's stem prints above its first row.
    const top = item.headTopMm ?? item.sectionTopMm;
    return top !== undefined && top < row.y
      ? union(row, { x: row.x, y: top, w: row.w, h: 0 })
      : row;
  }
  if (item.kind === 'written') {
    let rect = union(item.headerMm, item.boxMm);
    if (item.score) {
      for (const b of scoreBubbles(item.score)) {
        rect = union(rect, {
          x: b.centerMm.x - 3,
          y: b.centerMm.y - 3,
          w: 6,
          h: 6,
        });
      }
      rect = union(rect, { ...item.score.originMm, w: 0, h: 0 });
    }
    return rect;
  }
  return null;
}

/** Every page a question printed on for this seat, each with the area to show; empty when it can't be placed. */
export function paperQuestionRegions(
  quiz: QuizData,
  batch: PaperBatch,
  seat: number,
  questionId: string
): PaperQuestionRegion[] {
  const byPage = new Map<number, RectMm>();
  const add = (page: number, rect: RectMm) => {
    const had = byPage.get(page);
    byPage.set(page, had ? union(had, rect) : rect);
  };
  if (batch.layoutVersion === 2 && batch.pageMaps?.length) {
    for (const map of pageMapsForSeat(batch, seat) ?? []) {
      // Rubric pages print landscape; the kept page is portrait.
      if (map.orientation === 'landscape') continue;
      for (const item of map.items) {
        if (item.questionId !== questionId) continue;
        const rect = itemRect(item, batch.choiceCount, map.grid);
        if (rect) add(map.page, rect);
      }
    }
  } else {
    const grid = paperGridOf(batch);
    const perPage = questionsPerPage(grid);
    sheetRowQuestionIds(quiz, batch).forEach((id, row) => {
      if (id !== questionId) return;
      const origin = mcRowOriginMm(row % perPage, grid);
      add(
        Math.floor(row / perPage) + 1,
        rowRectAtOriginMm(origin, batch.choiceCount, grid)
      );
    });
  }
  return [...byPage.entries()]
    .sort(([a], [b]) => a - b)
    .map(([page, rect]) => ({ page, rectMm: padRegion(rect) }));
}
