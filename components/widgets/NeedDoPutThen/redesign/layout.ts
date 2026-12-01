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

export type ColumnWeights = Partial<Record<NeedDoPutThenSectionId, number>>;

export const MIN_COLUMN_WEIGHT = 0.4;

/** A column's width weight: the teacher's dragged width, else its default. */
export const weightFor = (
  id: NeedDoPutThenSectionId,
  weights: ColumnWeights = {}
): number => {
  const w = weights[id];
  return typeof w === 'number' && w >= MIN_COLUMN_WEIGHT
    ? w
    : SECTION_WEIGHTS[id];
};

const weightOf = (
  ids: readonly NeedDoPutThenSectionId[],
  weights?: ColumnWeights
): number => ids.reduce((sum, id) => sum + weightFor(id, weights), 0);

/** New weights after dragging the border between two columns by `fraction` of the row's width. */
export const dragBorder = (
  visible: readonly NeedDoPutThenSectionId[],
  left: NeedDoPutThenSectionId,
  right: NeedDoPutThenSectionId,
  fraction: number,
  weights: ColumnWeights = {}
): ColumnWeights => {
  const total = weightOf(visible, weights);
  const pair = weightFor(left, weights) + weightFor(right, weights);
  const nextLeft = Math.min(
    pair - MIN_COLUMN_WEIGHT,
    Math.max(MIN_COLUMN_WEIGHT, weightFor(left, weights) + fraction * total)
  );
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    ...weights,
    [left]: round(nextLeft),
    [right]: round(pair - nextLeft),
  };
};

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

export interface ColumnUnit {
  px: number;
  w: number;
}

/** Widget width after a column is shown or hidden, so the other columns keep their size; the unit survives the minimum-width clamp. */
export const widthAfterToggle = (
  width: number,
  visible: readonly NeedDoPutThenSectionId[],
  id: NeedDoPutThenSectionId,
  show: boolean,
  unit?: ColumnUnit,
  maxWidth = Infinity,
  weights?: ColumnWeights
): { w: number; unit: ColumnUnit } => {
  const before = weightOf(visible, weights);
  const perWeight =
    unit && unit.w === width && unit.px > 0
      ? unit.px
      : before > 0
        ? width / before
        : width;
  const after = weightOf(nextVisibleSections(visible, id, show), weights);
  let w = Math.max(MIN_WIDGET_WIDTH, Math.round(perWeight * after));
  if (w > width) w = Math.max(width, Math.min(w, Math.round(maxWidth)));
  return { w, unit: { px: perWeight, w } };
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
  longestWords: Partial<Record<NeedDoPutThenSectionId, number>> = {},
  weights?: ColumnWeights,
  /** Part of the widget's width the columns get, less any add-column strip. */
  columnsShare = 1
): string => {
  const rows = Math.max(1, maxRows);
  const total = Math.max(1, weightOf(visible, weights));
  const byHeight = (64 / (rows * 1.9)).toFixed(3);
  // A column holds about (word * 0.72 + 4) em: the word plus icon, gaps and padding.
  // Only columns with row text limit the size; tile columns size their own labels.
  const textColumns = visible.filter((id) => longestWords[id] !== undefined);
  const byWidth = (textColumns.length > 0 ? textColumns : visible).map((id) => {
    const share = (100 * columnsShare * weightFor(id, weights)) / total;
    const chars = Math.max(8, longestWords[id] ?? 0);
    return `${(share / (chars * 0.72 + 4)).toFixed(3)}cqw`;
  });
  return `calc(min(9cqh, ${byHeight}cqh, ${byWidth.join(', ')}) * ${multiplier} * var(--widget-text-scale, 1))`;
};
