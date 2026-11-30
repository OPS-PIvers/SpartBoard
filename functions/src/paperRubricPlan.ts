// Server mirror of `planRubricPages` in `utils/paperRubricPage.ts`; tests/utils/paperBatchPlanParity.test.ts holds them together.
import type {
  PaperPageMap,
  PaperRectMm,
  PaperRubricCriterionItem,
} from './paperWrittenTypes';

/** The fields of a rubric a rubric page prints; mirrors `Rubric` in `types.ts`. */
export interface PaperRubric {
  criteria: {
    id: string;
    name: string;
    description?: string;
    levels: {
      id: string;
      label: string;
      points: number;
      description?: string;
    }[];
    guide?: unknown;
  }[];
}

export interface RubricPageInput {
  questionId: string;
  label: string;
  rubric: PaperRubric;
  order: 'high-first' | 'low-first';
}

type RubricItem = Extract<PaperPageMap['items'][number], { kind: 'rubric' }>;
type Criterion = PaperRubric['criteria'][number];
type Level = Criterion['levels'][number];

const PAGE_WIDTH_MM = 215.9;
const PAGE_HEIGHT_MM = 279.4;
const LANDSCAPE_WIDTH_MM = PAGE_HEIGHT_MM;
const LANDSCAPE_HEIGHT_MM = PAGE_WIDTH_MM;
const CORNER_WINDOW_W_MM = PAGE_WIDTH_MM * 0.16;
const PT_CHAR_MM = 0.19;
const PT_LINE_MM = 0.48;
const TABLE = {
  x: 20,
  y: 46,
  w: LANDSCAPE_WIDTH_MM - 40,
  h: LANDSCAPE_HEIGHT_MM - CORNER_WINDOW_W_MM - 1.5 - 46,
};
const BUBBLE_MM = 5;
const BUBBLE_PITCH_MM = 6.5;
const INSET_X_MM = 2.2 + BUBBLE_MM / 2;
const INSET_Y_MM = 1.8 + BUBBLE_MM / 2;
const PAD_MM = 2.4;
const BUBBLE_ZONE_MM = BUBBLE_MM + 1.8 + 1;
const MIN_ROW_MM = 14;
const MIN_HEADER_MM = 9;
const TEXT_PT = [9, 8.5, 8, 7.5] as const;
const NAME_DELTA = 1;
const DESC_DELTA = -0.5;
const MAX_DELTA = -1;

function textLines(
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

function orderLevels(
  levels: Level[],
  order: RubricPageInput['order']
): Level[] {
  const sign = order === 'high-first' ? -1 : 1;
  return levels
    .map((level, i) => ({ level, i }))
    .sort((a, b) => sign * (a.level.points - b.level.points) || a.i - b.i)
    .map((x) => x.level);
}

function sharedLabels(rows: Level[][]): string[] | null {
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

const criteriaColMmFor = (columns: number): number =>
  columns >= 5 ? 44 : columns >= 4 ? 48 : 56;

/** Mirrors `planRubricPages`. */
export function planRubricPages(input: RubricPageInput): RubricItem[] {
  const criteria = input.rubric.criteria;
  const ordered = criteria.map((c) => orderLevels(c.levels, input.order));
  const columns = Math.max(
    1,
    ...criteria.map((c, i) => (c.guide ? 1 : ordered[i].length))
  );
  const criteriaColMm = criteriaColMmFor(columns);
  const levelX = TABLE.x + criteriaColMm;
  const levelAreaMm = TABLE.w - criteriaColMm;
  const columnMm = levelAreaMm / columns;
  const labels = sharedLabels(ordered.filter((_, i) => !criteria[i].guide));

  const critMm = (c: Criterion, pt: number): number => {
    const w = criteriaColMm - PAD_MM * 2;
    return (
      PAD_MM * 2 +
      textLines(c.name, w, pt + NAME_DELTA) * lineMm(pt + NAME_DELTA) +
      textLines(c.description, w, pt + DESC_DELTA) * lineMm(pt + DESC_DELTA) +
      lineMm(pt + MAX_DELTA) +
      1
    );
  };
  const levelMm = (l: Level, pt: number): number => {
    const w = columnMm - PAD_MM * 2;
    const label = labels === null ? textLines(l.label, w, pt) * lineMm(pt) : 0;
    return (
      PAD_MM +
      label +
      textLines(l.description, w, pt) * lineMm(pt) +
      BUBBLE_ZONE_MM
    );
  };
  const headerMm = (pt: number): number => {
    const w = columnMm - PAD_MM * 2;
    const lines = Math.max(
      1,
      ...(labels ?? []).map((l) => textLines(l, w, pt))
    );
    return Math.max(MIN_HEADER_MM, PAD_MM * 2 + lines * lineMm(pt));
  };
  const rowsAt = (pt: number) =>
    criteria.map((criterion, i) => {
      const levels = ordered[i];
      const cells = criterion.guide
        ? [
            PAD_MM +
              textLines(criterion.description, levelAreaMm - PAD_MM * 2, pt) *
                lineMm(pt) +
              BUBBLE_ZONE_MM,
          ]
        : levels.map((l) => levelMm(l, pt));
      return {
        criterion,
        levels,
        heightMm: Math.max(MIN_ROW_MM, critMm(criterion, pt), ...cells),
      };
    });

  let pt: number = TEXT_PT[TEXT_PT.length - 1];
  for (const candidate of TEXT_PT) {
    const total = rowsAt(candidate).reduce(
      (s, r) => s + r.heightMm,
      headerMm(candidate)
    );
    if (total <= TABLE.h) {
      pt = candidate;
      break;
    }
  }
  const head = headerMm(pt);
  const room = TABLE.h - head;
  const rows = rowsAt(pt).map((r) => ({
    ...r,
    heightMm: Math.min(r.heightMm, room),
  }));
  const pages: (typeof rows)[] = [[]];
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
    let y = TABLE.y + head;
    const items: PaperRubricCriterionItem[] = pageRows.map((row) => {
      const rowMm: PaperRectMm = { x: TABLE.x, y, w: TABLE.w, h: row.heightMm };
      y += row.heightMm;
      const cy = rowMm.y + rowMm.h - INSET_Y_MM;
      const n = row.levels.length;
      const right = rowMm.x + rowMm.w - INSET_X_MM;
      return {
        criterionId: row.criterion.id,
        rowMm,
        levels: row.levels.map((level, i) => {
          if (row.criterion.guide)
            return {
              levelId: level.id,
              points: level.points,
              centerMm: { x: right - (n - 1 - i) * BUBBLE_PITCH_MM, y: cy },
            };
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
            centerMm: { x: cellMm.x + cellMm.w - INSET_X_MM, y: cy },
          };
        }),
      };
    });
    return {
      kind: 'rubric' as const,
      questionId: input.questionId,
      label: input.label,
      tableMm: { x: TABLE.x, y: TABLE.y, w: TABLE.w, h: y - TABLE.y },
      headerMm: head,
      criteriaColMm,
      textPt: pt,
      criteria: items,
      ...(p > 0 ? { continued: true as const } : {}),
    };
  });
}

/** Reads a stored rubric snapshot tolerantly; null when it has nothing to print. */
export function paperRubricOf(raw: unknown): PaperRubric | null {
  if (!raw || typeof raw !== 'object') return null;
  const criteria = (raw as { criteria?: unknown }).criteria;
  if (!Array.isArray(criteria) || criteria.length === 0) return null;
  const out: PaperRubric['criteria'] = [];
  for (const c of criteria) {
    if (!c || typeof c !== 'object') return null;
    const { id, name, description, levels, guide } = c as Record<
      string,
      unknown
    >;
    if (typeof id !== 'string' || !Array.isArray(levels) || levels.length === 0)
      return null;
    const parsed: Level[] = [];
    for (const l of levels) {
      if (!l || typeof l !== 'object') return null;
      const r = l as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.points !== 'number') return null;
      parsed.push({
        id: r.id,
        label: typeof r.label === 'string' ? r.label : '',
        points: r.points,
        ...(typeof r.description === 'string'
          ? { description: r.description }
          : {}),
      });
    }
    out.push({
      id,
      name: typeof name === 'string' ? name : '',
      ...(typeof description === 'string' ? { description } : {}),
      levels: parsed,
      ...(guide !== undefined ? { guide } : {}),
    });
  }
  return { criteria: out };
}
