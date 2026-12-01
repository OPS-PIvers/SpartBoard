import type { NeedDoPutThenSectionId } from '@/types';
import { SECTION_ORDER } from './sections';

// Do holds sentences, so it gets a wider column than the item lists.
export const SECTION_WEIGHTS: Record<NeedDoPutThenSectionId, number> = {
  need: 1,
  do: 1.5,
  put: 1,
  then: 1,
};

export const MIN_WIDGET_WIDTH = 180;

const weightOf = (ids: readonly NeedDoPutThenSectionId[]): number =>
  ids.reduce((sum, id) => sum + SECTION_WEIGHTS[id], 0);

/** Visible columns after showing or hiding one, in display order. */
export const nextVisibleSections = (
  visible: readonly NeedDoPutThenSectionId[],
  id: NeedDoPutThenSectionId,
  show: boolean
): NeedDoPutThenSectionId[] => {
  const set = new Set(visible);
  if (show) set.add(id);
  else set.delete(id);
  return SECTION_ORDER.filter((s) => set.has(s));
};

/** Widget width after a column is shown or hidden, so the other columns keep their size. */
export const widthAfterToggle = (
  width: number,
  visible: readonly NeedDoPutThenSectionId[],
  id: NeedDoPutThenSectionId,
  show: boolean
): number => {
  const before = weightOf(visible);
  if (before <= 0) return width;
  const perWeight = width / before;
  const after = weightOf(nextVisibleSections(visible, id, show));
  return Math.max(MIN_WIDGET_WIDTH, Math.round(perWeight * after));
};

/** One row text size shared by every column: fits the tallest column and the narrowest column. */
export const rowFontSize = (
  visible: readonly NeedDoPutThenSectionId[],
  maxRows: number,
  multiplier: number
): string => {
  const rows = Math.max(1, maxRows);
  const narrowShare = (100 / Math.max(1, weightOf(visible))).toFixed(3);
  const byHeight = (64 / (rows * 1.9)).toFixed(3);
  return `calc(min(9cqh, ${byHeight}cqh, ${narrowShare}cqw * 0.095) * ${multiplier} * var(--widget-text-scale, 1))`;
};
