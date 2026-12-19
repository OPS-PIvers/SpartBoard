import type { PaperRectMm, Rubric, RubricCriterion } from '@/types';

export type RubricWords = Pick<Rubric, 'criteria'>;
import {
  LANDSCAPE_HEADER_RECT_MM,
  LANDSCAPE_HEIGHT_MM,
  LANDSCAPE_WIDTH_MM,
  RUBRIC_BUBBLE_MM,
  RUBRIC_CELL_PAD_MM,
  RUBRIC_DESC_PT_DELTA,
  RUBRIC_MAX_PT_DELTA,
  RUBRIC_NAME_PT_DELTA,
  RUBRIC_TEXT_PT,
  landscapeMarkerCellRectMm,
  sharedLevelLabels,
  type RubricItem,
} from './paperRubricPage';
import {
  MARKER_CELL_COUNT,
  PT_LINE_MM,
  REGISTRATION_MARK_SIZE_MM,
} from './paperSheetLayout';
import { encodePaperMarker, paperBatchTag } from './paperSheetMarker';
import { criterionMaxPoints } from './rubricPoints';
import { escapeHtml } from './printHtmlDocument';

const mm = (n: number): string => `${n.toFixed(3)}mm`;
const box = (r: PaperRectMm): string =>
  `left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(r.h)}`;
const pts = (n: number): string =>
  `${escapeHtml(String(n))} pt${n === 1 ? '' : 's'}`;
const text = (value: string | undefined): string =>
  escapeHtml((value ?? '').trim());

const MARK_INSET_MM = 12;

export const RUBRIC_PAGE_STYLES = `
  @page rubric-landscape { size: ${LANDSCAPE_WIDTH_MM}mm ${LANDSCAPE_HEIGHT_MM}mm; margin: 0; }
  .sheet.landscape { page: rubric-landscape; width: ${LANDSCAPE_WIDTH_MM}mm; height: ${LANDSCAPE_HEIGHT_MM}mm; }
  .rb-cell, .rb-bub { position: absolute; }
  .rb-cell { overflow: hidden; border-right: 0.3mm solid #2b2b2b; border-bottom: 0.3mm solid #2b2b2b; padding: ${RUBRIC_CELL_PAD_MM}mm ${RUBRIC_CELL_PAD_MM}mm 0; color: #111; }
  .rb-cell.first-col { border-left: 0.3mm solid #2b2b2b; }
  .rb-cell.first-row { border-top: 0.3mm solid #2b2b2b; }
  .rb-head { background: #dde1e7; font-weight: 700; display: flex; align-items: center; padding-bottom: ${RUBRIC_CELL_PAD_MM}mm; }
  .rb-head.crit { font-size: 7.5pt; letter-spacing: 0.12em; text-transform: uppercase; color: #333; }
  .rb-crit { background: #eef0f3; }
  .rb-name { font-weight: 700; color: #000; }
  .rb-desc { color: #333; margin-top: 0.6mm; }
  .rb-max { font-weight: 700; color: #333; margin-top: 1.2mm; }
  .rb-label { font-weight: 700; color: #000; }
  .rb-text { white-space: pre-line; }
  .rb-bub { border: 0.35mm solid #000; border-radius: 50%; background: #fff; display: flex; align-items: center; justify-content: center; line-height: 1; color: #9a9a9a; }
  .rb-bub.filled { background: #000; color: #fff; }
`;

export interface RubricPageHtmlInput {
  item: RubricItem;
  rubric?: RubricWords;
  batchId: string;
  seat: number;
  page: number;
  pageCount: number;
  isKeySheet: boolean;
  displayName: string;
  quizTitle: string;
  metaParts: readonly (string | undefined)[];
  filledLevels?: Readonly<Record<string, string>>;
  reprint?: boolean;
  footerHtml: string;
}

function marksHtml(): string {
  const s = REGISTRATION_MARK_SIZE_MM;
  return [
    { x: MARK_INSET_MM, y: MARK_INSET_MM },
    { x: LANDSCAPE_WIDTH_MM - MARK_INSET_MM, y: MARK_INSET_MM },
    { x: MARK_INSET_MM, y: LANDSCAPE_HEIGHT_MM - MARK_INSET_MM },
    {
      x: LANDSCAPE_WIDTH_MM - MARK_INSET_MM,
      y: LANDSCAPE_HEIGHT_MM - MARK_INSET_MM,
    },
  ]
    .map(
      (c) =>
        `<div class="reg" style="left:${mm(c.x - s / 2)};top:${mm(c.y - s / 2)}"></div>`
    )
    .join('');
}

function markerCellsHtml(input: RubricPageHtmlInput): string {
  const bits = encodePaperMarker({
    batchTag: paperBatchTag(input.batchId),
    seat: input.seat,
    page: input.page,
    isKeySheet: input.isKeySheet,
    readByMap: true,
  });
  const cells: string[] = [];
  for (let i = 0; i < MARKER_CELL_COUNT; i += 1) {
    if (bits[i])
      cells.push(
        `<div class="cell" style="${box(landscapeMarkerCellRectMm(i))}"></div>`
      );
  }
  return cells.join('');
}

function headerHtml(input: RubricPageHtmlInput): string {
  const meta = [
    ...input.metaParts,
    `Question ${input.item.label}`,
    `Page ${input.page} of ${input.pageCount}`,
  ]
    .filter((p): p is string => !!p)
    .map(escapeHtml)
    .join(' · ');
  return `<div class="hdr" style="${box(LANDSCAPE_HEADER_RECT_MM)}">
      <div class="hdr-name${input.isKeySheet ? ' hdr-key' : ''}">${escapeHtml(input.displayName)}</div>
      <div class="hdr-quiz">${escapeHtml(input.quizTitle)}</div>
      <div class="hdr-meta">${meta}</div>
    </div>`;
}

const MIN_TEXT_PT = Math.min(...RUBRIC_TEXT_PT);
const MAX_TEXT_PT = Math.max(...RUBRIC_TEXT_PT);

const safeTextPt = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_TEXT_PT, Math.max(MIN_TEXT_PT, value))
    : MIN_TEXT_PT;

const fontStyle = (pt: number): string =>
  `font-size:${pt}pt;line-height:${mm(pt * PT_LINE_MM)}`;

function criterionCellHtml(
  c: RubricCriterion | undefined,
  rect: PaperRectMm,
  pt: number,
  firstRow: boolean
): string {
  const body = c
    ? `<div class="rb-name" style="${fontStyle(pt + RUBRIC_NAME_PT_DELTA)}">${text(c.name)}</div>${
        c.description?.trim()
          ? `<div class="rb-desc rb-text" style="${fontStyle(pt + RUBRIC_DESC_PT_DELTA)}">${text(c.description)}</div>`
          : ''
      }<div class="rb-max" style="${fontStyle(pt + RUBRIC_MAX_PT_DELTA)}">${pts(criterionMaxPoints(c))}</div>`
    : '';
  return `<div class="rb-cell rb-crit first-col${firstRow ? ' first-row' : ''}" style="${box(rect)}">${body}</div>`;
}

function bubbleHtml(
  center: { x: number; y: number },
  points: number,
  filled: boolean
): string {
  const r = RUBRIC_BUBBLE_MM / 2;
  const size = String(points).length > 2 ? 5.5 : 7;
  return `<div class="rb-bub${filled ? ' filled' : ''}" style="left:${mm(center.x - r)};top:${mm(
    center.y - r
  )};width:${mm(RUBRIC_BUBBLE_MM)};height:${mm(RUBRIC_BUBBLE_MM)};font-size:${size}pt">${escapeHtml(String(points))}</div>`;
}

export function rubricPageHtml(input: RubricPageHtmlInput): string {
  const { item, rubric } = input;
  const table = item.tableMm;
  const pt = safeTextPt(item.textPt);
  const criteria = new Map((rubric?.criteria ?? []).map((c) => [c.id, c]));
  const levelX = table.x + item.criteriaColMm;
  const levelRows = (rubric?.criteria ?? []).filter((c) => !c.guide);
  const columns = Math.max(
    1,
    ...item.criteria.flatMap((c) =>
      c.levels[0]?.cellMm ? [c.levels.length] : []
    ),
    ...levelRows.map((c) => c.levels.length)
  );
  const columnMm = (table.x + table.w - levelX) / columns;
  const firstRow = item.criteria.find((c) => c.levels[0]?.cellMm);
  const orderedRows = item.criteria
    .filter((c) => c.levels[0]?.cellMm)
    .map((c) =>
      c.levels.flatMap((l) => {
        const level = criteria
          .get(c.criterionId)
          ?.levels.find((x) => x.id === l.levelId);
        return level ? [level] : [];
      })
    );
  const labels =
    orderedRows.length > 0 &&
    orderedRows.every((r, i) => r.length === item.criteria[i]?.levels.length)
      ? sharedLevelLabels(orderedRows)
      : null;
  const headRect = (x: number, w: number): PaperRectMm => ({
    x,
    y: table.y,
    w,
    h: item.headerMm,
  });
  const parts: string[] = [
    `<div class="rb-cell rb-head crit first-col first-row" style="${box(
      headRect(table.x, item.criteriaColMm)
    )}">Criteria</div>`,
  ];
  if (labels && firstRow) {
    labels.forEach((label, i) => {
      parts.push(
        `<div class="rb-cell rb-head first-row" style="${box(
          headRect(levelX + i * columnMm, columnMm)
        )};${fontStyle(pt)}">${escapeHtml(label)}</div>`
      );
    });
  } else {
    parts.push(
      `<div class="rb-cell rb-head first-row" style="${box(
        headRect(levelX, table.x + table.w - levelX)
      )};${fontStyle(pt)}">${firstRow ? 'Levels' : 'Guidelines'}</div>`
    );
  }

  item.criteria.forEach((row) => {
    const c = criteria.get(row.criterionId);
    parts.push(
      criterionCellHtml(c, { ...row.rowMm, w: item.criteriaColMm }, pt, false)
    );
    const filledId = input.filledLevels?.[row.criterionId];
    const isGuide = !row.levels[0]?.cellMm;
    if (isGuide) {
      const rect = { ...row.rowMm, x: levelX, w: table.x + table.w - levelX };
      parts.push(
        `<div class="rb-cell" style="${box(rect)}"><div class="rb-text" style="${fontStyle(pt)}">${text(c?.description)}</div></div>`
      );
    } else {
      for (let i = 0; i < columns; i += 1) {
        const bubble = row.levels[i];
        const rect = bubble?.cellMm ?? {
          ...row.rowMm,
          x: levelX + i * columnMm,
          w: columnMm,
        };
        const level = bubble
          ? c?.levels.find((l) => l.id === bubble.levelId)
          : undefined;
        const label =
          level && !labels
            ? `<div class="rb-label" style="${fontStyle(pt)}">${text(level.label)}</div>`
            : '';
        const desc = level?.description?.trim()
          ? `<div class="rb-text" style="${fontStyle(pt)}">${text(level.description)}</div>`
          : '';
        parts.push(
          `<div class="rb-cell" style="${box(rect)}">${label}${desc}</div>`
        );
      }
    }
    for (const bubble of row.levels)
      parts.push(
        bubbleHtml(bubble.centerMm, bubble.points, filledId === bubble.levelId)
      );
  });

  const scan = input.reprint ? '' : `${marksHtml()}${markerCellsHtml(input)}`;
  return `<div class="sheet landscape">${scan}${headerHtml(input)}${parts.join('')}${input.footerHtml}</div>`;
}
