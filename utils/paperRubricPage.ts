import type {
  PaperPageItem,
  PaperPageMap,
  PaperRectMm,
  PaperRubricCriterionItem,
  PaperRubricLevelBubble,
  Rubric,
  RubricCriterion,
  RubricLevel,
  RubricLevelOrder,
} from '@/types';
import {
  BUBBLE_DIAMETER_MM,
  CORNER_WINDOW_H_MM,
  CORNER_WINDOW_W_MM,
  MARKER_CELL_COUNT,
  MARKER_CELL_PITCH_MM,
  MARKER_CELL_SIZE_MM,
  MARKER_GRID_COLS,
  MARKER_ORIGIN_MM,
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  PT_CHAR_MM,
  PT_LINE_MM,
  type PointMm,
  type RectMm,
} from './paperSheetLayout';
import { classifyRow, type RowDoubt } from './paperSheetReader';
import { orderRubricLevels, paperRubricOf } from './rubricPoints';

export type RubricItem = Extract<PaperPageItem, { kind: 'rubric' }>;

export const LANDSCAPE_WIDTH_MM = PAGE_HEIGHT_MM;
export const LANDSCAPE_HEIGHT_MM = PAGE_WIDTH_MM;

export type LandscapeTurn = 'cw' | 'ccw';

export function landscapeToPortraitMm(
  p: PointMm,
  turn: LandscapeTurn
): PointMm {
  return turn === 'cw'
    ? { x: PAGE_WIDTH_MM - p.y, y: p.x }
    : { x: p.y, y: PAGE_HEIGHT_MM - p.x };
}

const MARKER_RIGHT_INSET_MM =
  PAGE_WIDTH_MM -
  (MARKER_ORIGIN_MM.x +
    (MARKER_GRID_COLS - 1) * MARKER_CELL_PITCH_MM +
    MARKER_CELL_SIZE_MM);

export const LANDSCAPE_MARKER_ORIGIN_MM: PointMm = {
  x:
    LANDSCAPE_WIDTH_MM -
    MARKER_RIGHT_INSET_MM -
    MARKER_CELL_SIZE_MM -
    (MARKER_GRID_COLS - 1) * MARKER_CELL_PITCH_MM,
  y: MARKER_ORIGIN_MM.y,
};

export function landscapeMarkerCellRectMm(index: number): RectMm {
  if (index < 0 || index >= MARKER_CELL_COUNT) {
    throw new RangeError(`marker cell ${index} out of range`);
  }
  const row = Math.floor(index / MARKER_GRID_COLS);
  const col = index % MARKER_GRID_COLS;
  return {
    x: LANDSCAPE_MARKER_ORIGIN_MM.x + col * MARKER_CELL_PITCH_MM,
    y: LANDSCAPE_MARKER_ORIGIN_MM.y + row * MARKER_CELL_PITCH_MM,
    w: MARKER_CELL_SIZE_MM,
    h: MARKER_CELL_SIZE_MM,
  };
}

export const LANDSCAPE_HEADER_RECT_MM: RectMm = {
  x: 20,
  y: 20,
  w: LANDSCAPE_MARKER_ORIGIN_MM.x - 26,
  h: 20,
};

export const LANDSCAPE_FOOTER_RECT_MM: RectMm = {
  x: 60,
  y: LANDSCAPE_HEIGHT_MM - 13,
  w: LANDSCAPE_WIDTH_MM - 120,
  h: 9,
};

export function landscapeCornerWindowsMm(): RectMm[] {
  const w = CORNER_WINDOW_H_MM;
  const h = CORNER_WINDOW_W_MM;
  return [
    { x: 0, y: 0, w, h },
    { x: LANDSCAPE_WIDTH_MM - w, y: 0, w, h },
    { x: 0, y: LANDSCAPE_HEIGHT_MM - h, w, h },
    { x: LANDSCAPE_WIDTH_MM - w, y: LANDSCAPE_HEIGHT_MM - h, w, h },
  ];
}

export const RUBRIC_TABLE_RECT_MM: RectMm = {
  x: 20,
  y: 46,
  w: LANDSCAPE_WIDTH_MM - 40,
  h: LANDSCAPE_HEIGHT_MM - CORNER_WINDOW_W_MM - 1.5 - 46,
};

export const RUBRIC_BUBBLE_MM = BUBBLE_DIAMETER_MM;
export const RUBRIC_BUBBLE_PITCH_MM = 6.5;
export const RUBRIC_BUBBLE_INSET_X_MM = 2.2 + RUBRIC_BUBBLE_MM / 2;
export const RUBRIC_BUBBLE_INSET_Y_MM = 1.8 + RUBRIC_BUBBLE_MM / 2;
export const RUBRIC_CELL_PAD_MM = 2.4;
const BUBBLE_ZONE_MM = RUBRIC_BUBBLE_MM + 1.8 + 1;
const MIN_ROW_MM = 14;
const MIN_HEADER_MM = 9;
export const RUBRIC_TEXT_PT = [9, 8.5, 8, 7.5] as const;
export const RUBRIC_NAME_PT_DELTA = 1;
export const RUBRIC_DESC_PT_DELTA = -0.5;
export const RUBRIC_MAX_PT_DELTA = -1;

export function rubricTextLines(
  text: string | undefined,
  widthMm: number,
  pt: number
): number {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return 0;
  const perLine = Math.max(1, Math.floor(widthMm / (pt * PT_CHAR_MM)));
  return trimmed.split(/\n/).reduce((lines, para) => {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return lines + 1;
    let count = 1;
    let used = 0;
    for (const word of words) {
      const len = word.length;
      if (used === 0) used = len;
      else if (used + 1 + len <= perLine) used += 1 + len;
      else {
        count += 1;
        used = len;
      }
      while (used > perLine) {
        count += 1;
        used -= perLine;
      }
    }
    return lines + count;
  }, 0);
}

const lineMm = (pt: number): number => pt * PT_LINE_MM;

export function sharedLevelLabels(
  rows: readonly (readonly RubricLevel[])[]
): string[] | null {
  const first = rows[0]?.map((l) => l.label.trim());
  if (!first?.length) return null;
  return rows.every(
    (r) =>
      r.length === first.length &&
      r.every((l, i) => l.label.trim() === first[i])
  )
    ? first
    : null;
}

export function rubricCriteriaColMm(columns: number): number {
  return columns >= 5 ? 44 : columns >= 4 ? 48 : 56;
}

export interface RubricPageInput {
  questionId: string;
  label: string;
  rubric: Rubric;
  order: RubricLevelOrder;
}

interface PlannedRow {
  criterion: RubricCriterion;
  levels: RubricLevel[];
  heightMm: number;
}

function criteriaCellMm(
  c: RubricCriterion,
  widthMm: number,
  pt: number
): number {
  const w = widthMm - RUBRIC_CELL_PAD_MM * 2;
  const name =
    rubricTextLines(c.name, w, pt + RUBRIC_NAME_PT_DELTA) *
    lineMm(pt + RUBRIC_NAME_PT_DELTA);
  const desc =
    rubricTextLines(c.description, w, pt + RUBRIC_DESC_PT_DELTA) *
    lineMm(pt + RUBRIC_DESC_PT_DELTA);
  const max = lineMm(pt + RUBRIC_MAX_PT_DELTA) + 1;
  return RUBRIC_CELL_PAD_MM * 2 + name + desc + max;
}

function levelCellMm(
  level: RubricLevel,
  widthMm: number,
  pt: number,
  showLabel: boolean
): number {
  const w = widthMm - RUBRIC_CELL_PAD_MM * 2;
  const label = showLabel
    ? rubricTextLines(level.label, w, pt) * lineMm(pt)
    : 0;
  const desc = rubricTextLines(level.description, w, pt) * lineMm(pt);
  return RUBRIC_CELL_PAD_MM + label + desc + BUBBLE_ZONE_MM;
}

function headerHeightMm(
  labels: string[] | null,
  columnMm: number,
  pt: number
): number {
  const w = columnMm - RUBRIC_CELL_PAD_MM * 2;
  const lines = Math.max(
    1,
    ...(labels ?? []).map((l) => rubricTextLines(l, w, pt))
  );
  return Math.max(MIN_HEADER_MM, RUBRIC_CELL_PAD_MM * 2 + lines * lineMm(pt));
}

function bubblesFor(
  row: PlannedRow,
  rowMm: PaperRectMm,
  levelX: number,
  columnMm: number
): PaperRubricLevelBubble[] {
  const cy = rowMm.y + rowMm.h - RUBRIC_BUBBLE_INSET_Y_MM;
  if (row.criterion.guide) {
    const right = rowMm.x + rowMm.w - RUBRIC_BUBBLE_INSET_X_MM;
    const n = row.levels.length;
    return row.levels.map((level, i) => ({
      levelId: level.id,
      points: level.points,
      centerMm: { x: right - (n - 1 - i) * RUBRIC_BUBBLE_PITCH_MM, y: cy },
    }));
  }
  return row.levels.map((level, i) => {
    const cellMm = {
      x: levelX + i * columnMm,
      y: rowMm.y,
      w: columnMm,
      h: rowMm.h,
    };
    return {
      levelId: level.id,
      points: level.points,
      cellMm,
      centerMm: { x: cellMm.x + cellMm.w - RUBRIC_BUBBLE_INSET_X_MM, y: cy },
    };
  });
}

export function planRubricPages(input: RubricPageInput): RubricItem[] {
  const table = RUBRIC_TABLE_RECT_MM;
  const ordered = input.rubric.criteria.map((c) =>
    orderRubricLevels(c.levels, input.order)
  );
  const columns = Math.max(
    1,
    ...input.rubric.criteria.map((c, i) => (c.guide ? 1 : ordered[i].length))
  );
  const criteriaColMm = rubricCriteriaColMm(columns);
  const levelX = table.x + criteriaColMm;
  const levelAreaMm = table.w - criteriaColMm;
  const columnMm = levelAreaMm / columns;
  const labels = sharedLevelLabels(
    ordered.filter((_, i) => !input.rubric.criteria[i].guide)
  );

  const rowsAt = (pt: number): PlannedRow[] =>
    input.rubric.criteria.map((criterion, i) => {
      const levels = ordered[i];
      const crit = criteriaCellMm(criterion, criteriaColMm, pt);
      const cells = criterion.guide
        ? [
            RUBRIC_CELL_PAD_MM +
              rubricTextLines(
                criterion.description,
                levelAreaMm - RUBRIC_CELL_PAD_MM * 2,
                pt
              ) *
                lineMm(pt) +
              BUBBLE_ZONE_MM,
          ]
        : levels.map((l) => levelCellMm(l, columnMm, pt, labels === null));
      return {
        criterion,
        levels,
        heightMm: Math.max(MIN_ROW_MM, crit, ...cells),
      };
    });

  let pt: number = RUBRIC_TEXT_PT[RUBRIC_TEXT_PT.length - 1];
  for (const candidate of RUBRIC_TEXT_PT) {
    const header = headerHeightMm(labels, columnMm, candidate);
    const total = rowsAt(candidate).reduce((s, r) => s + r.heightMm, header);
    if (total <= table.h) {
      pt = candidate;
      break;
    }
  }
  const headerMm = headerHeightMm(labels, columnMm, pt);
  const room = table.h - headerMm;
  const rows = rowsAt(pt).map((r) => ({
    ...r,
    heightMm: Math.min(r.heightMm, room),
  }));

  const pages: PlannedRow[][] = [[]];
  let used = 0;
  for (const row of rows) {
    if (used + row.heightMm > room && pages[pages.length - 1].length > 0) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(row);
    used += row.heightMm;
  }

  return pages.map((pageRows, p) => {
    let y = table.y + headerMm;
    const criteria: PaperRubricCriterionItem[] = pageRows.map((row) => {
      const rowMm = { x: table.x, y, w: table.w, h: row.heightMm };
      y += row.heightMm;
      return {
        criterionId: row.criterion.id,
        rowMm,
        levels: bubblesFor(row, rowMm, levelX, columnMm),
      };
    });
    return {
      kind: 'rubric',
      questionId: input.questionId,
      label: input.label,
      tableMm: { x: table.x, y: table.y, w: table.w, h: y - table.y },
      headerMm,
      criteriaColMm,
      textPt: pt,
      criteria,
      ...(p > 0 ? { continued: true as const } : {}),
    };
  });
}

export function rubricItemsOf(map: PaperPageMap): RubricItem[] {
  return map.items.filter((i): i is RubricItem => i.kind === 'rubric');
}

export function rubricBubbleRectMm(bubble: PaperRubricLevelBubble): RectMm {
  const r = RUBRIC_BUBBLE_MM / 2;
  return {
    x: bubble.centerMm.x - r,
    y: bubble.centerMm.y - r,
    w: RUBRIC_BUBBLE_MM,
    h: RUBRIC_BUBBLE_MM,
  };
}

export function readRubricCriterion(
  criterion: PaperRubricCriterionItem,
  fills: readonly number[]
): { levelId: string | null; doubt?: RowDoubt } {
  if (fills.length !== criterion.levels.length)
    throw new Error('readRubricCriterion: one fill per bubble');
  const read = classifyRow(fills);
  if (read.doubt) return { levelId: null, doubt: read.doubt };
  if (read.choice === null) return { levelId: null };
  return { levelId: criterion.levels[read.choice].levelId };
}

export function isPrintedRubricLevel(
  map: PaperPageMap | undefined,
  questionId: string,
  criterionId: string,
  levelId: string
): boolean {
  if (!map) return false;
  return rubricItemsOf(map).some(
    (item) =>
      item.questionId === questionId &&
      item.criteria.some(
        (c) =>
          c.criterionId === criterionId &&
          c.levels.some((l) => l.levelId === levelId)
      )
  );
}

export function rubricsForPageMaps(
  pageMaps: readonly PaperPageMap[] | undefined,
  rubricOf: (questionId: string) => Rubric | undefined
): Record<string, Rubric> | undefined {
  const ids = new Set(
    (pageMaps ?? []).flatMap((m) => rubricItemsOf(m).map((i) => i.questionId))
  );
  if (ids.size === 0) return undefined;
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const rubric = rubricOf(id);
      return rubric ? [[id, rubric]] : [];
    })
  );
}

export function rubricsJobField(
  pageMaps: readonly PaperPageMap[] | undefined,
  rubricOf: (questionId: string) => Rubric | undefined
): { rubrics?: Record<string, Rubric> } {
  const rubrics = rubricsForPageMaps(pageMaps, rubricOf);
  return rubrics ? { rubrics } : {};
}

export const rubricOfQuestion = (
  question: { rubricSnapshot?: Rubric } | undefined
): Rubric | undefined => paperRubricOf(question?.rubricSnapshot) ?? undefined;
