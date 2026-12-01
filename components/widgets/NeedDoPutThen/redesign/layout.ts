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

/** Characters in the longest word, so a column's text can be sized to keep words whole. */
export const longestWord = (texts: readonly string[]): number =>
  texts.reduce(
    (max, text) =>
      Math.max(max, ...text.split(/\s+/).map((word) => word.length)),
    0
  );

/** One row text size shared by every column: fits the tallest column and keeps each column's longest word on one line. */
export const rowFontSize = (
  visible: readonly NeedDoPutThenSectionId[],
  maxRows: number,
  multiplier: number,
  longestWords: Partial<Record<NeedDoPutThenSectionId, number>> = {}
): string => {
  const rows = Math.max(1, maxRows);
  const total = Math.max(1, weightOf(visible));
  const byHeight = (64 / (rows * 1.9)).toFixed(3);
  // A column holds about (word * 0.72 + 4) em: the word plus icon, gaps and padding.
  const byWidth = visible.map((id) => {
    const share = (100 * SECTION_WEIGHTS[id]) / total;
    const chars = Math.max(8, longestWords[id] ?? 0);
    return `${(share / (chars * 0.72 + 4)).toFixed(3)}cqw`;
  });
  return `calc(min(9cqh, ${byHeight}cqh, ${byWidth.join(', ')}) * ${multiplier} * var(--widget-text-scale, 1))`;
};
