// Printable rubric: one table per rubric, letter size, black-and-white friendly.
import { formatScore } from '@/utils/formatScore';
import type { Rubric, RubricLevel, RubricLevelOrder } from '@/types';
import {
  criterionMaxPoints,
  orderRubricLevels,
  rubricMaxPoints,
  rubricTotalPoints,
  scaleRows,
} from './rubricPoints';
import { isScoringGuide } from './rubricGuide';
import {
  defaultOpenWindow,
  escapeHtml,
  printHtmlDocument,
  type OpenWindow,
} from './printHtmlDocument';

export type RubricPrintOrientation = 'portrait' | 'landscape';

export interface RubricPrintDocument {
  title: string;
  orientation: RubricPrintOrientation;
  styles: string;
  body: string;
}

const pts = (n: number) => `${escapeHtml(String(n))} pt${n === 1 ? '' : 's'}`;

const text = (value: string | undefined): string =>
  escapeHtml((value ?? '').trim());

const sameAcrossRows = <T>(
  rows: RubricLevel[][],
  pick: (l: RubricLevel) => T
) => {
  const first = rows[0]?.map(pick);
  if (!first?.length) return null;
  return rows.every(
    (r) => r.length === first.length && r.every((l, i) => pick(l) === first[i])
  )
    ? first
    : null;
};

/** Four or more levels need the page's width; fewer read better upright. */
export const rubricPrintOrientation = (
  rubric: Rubric
): RubricPrintOrientation => {
  if (isScoringGuide(rubric)) return 'portrait';
  const columns = rubric.criteria.reduce(
    (n, c) => Math.max(n, c.levels.length),
    0
  );
  return columns >= 4 ? 'landscape' : 'portrait';
};

const styles = (orientation: RubricPrintOrientation, footerTitle: string) => `
  @page {
    size: letter ${orientation};
    margin: 12mm 12mm 14mm;
    @bottom-left { content: "${footerTitle}"; font: 7.5pt "Helvetica Neue", Helvetica, Arial, sans-serif; color: #555; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt "Helvetica Neue", Helvetica, Arial, sans-serif; color: #555; }
  }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #111; font-size: 9.5pt; line-height: 1.35; }
  .head { display: flex; align-items: flex-end; gap: 10mm; padding-bottom: 3mm; border-bottom: 1.5pt solid #111; margin-bottom: 4mm; }
  .head-main { flex: 1; min-width: 0; }
  .kicker { font-size: 7.5pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #555; margin: 0 0 1mm; }
  h1 { font-size: 17pt; line-height: 1.15; margin: 0; font-weight: 700; overflow-wrap: anywhere; }
  .desc { margin: 1.5mm 0 0; color: #333; white-space: pre-line; overflow-wrap: anywhere; }
  .fields { flex: none; display: grid; grid-template-columns: auto 52mm; column-gap: 2mm; row-gap: 3mm; align-items: end; font-size: 9pt; }
  .fields .label { font-weight: 700; text-align: right; }
  .fields .line { border-bottom: 0.75pt solid #111; height: 5mm; }
  .fields .total { display: flex; justify-content: flex-end; align-items: end; gap: 1.5mm; }
  .fields .total .line { flex: 1; }
  .fields .total .of { white-space: nowrap; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.scale { width: 90mm; margin-top: 5mm; break-inside: avoid; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { border: 0.75pt solid #222; padding: 2mm 2.2mm; vertical-align: top; text-align: left; overflow-wrap: anywhere; }
  thead th { background: #d9dce1; font-size: 9pt; font-weight: 700; vertical-align: bottom; }
  thead th .sub { display: block; font-weight: 400; font-size: 8pt; color: #333; margin-top: 0.5mm; }
  thead th.criteria-col { text-transform: uppercase; letter-spacing: 0.08em; font-size: 7.5pt; }
  thead th.score-col { text-align: center; text-transform: uppercase; letter-spacing: 0.08em; font-size: 7.5pt; }
  tbody th { background: #f0f1f3; font-weight: 400; }
  .crit-name { display: block; font-weight: 700; font-size: 10pt; line-height: 1.25; }
  .crit-desc { display: block; margin-top: 1mm; font-size: 8.5pt; color: #333; white-space: pre-line; }
  .crit-max { display: block; margin-top: 1.5mm; font-size: 8pt; font-weight: 700; color: #444; }
  .cell-head { display: flex; justify-content: space-between; align-items: baseline; gap: 2mm; margin-bottom: 1mm; }
  .cell-label { font-weight: 700; font-size: 9pt; }
  .cell-pts { flex: none; font-size: 8pt; font-weight: 700; color: #444; white-space: nowrap; }
  .cell-desc { font-size: 8.5pt; white-space: pre-line; }
  td.empty { background: #f7f7f8; }
  td.score { text-align: center; vertical-align: bottom; padding-bottom: 2.5mm; }
  .score-line { white-space: nowrap; display: inline-flex; align-items: end; gap: 1mm; font-size: 8.5pt; font-weight: 700; }
  .score-line .blank { display: inline-block; width: 8mm; border-bottom: 0.75pt solid #111; height: 4.5mm; }
  tr.total-row th, tr.total-row td { background: #d9dce1; }
  tr.total-row th { text-align: right; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; font-size: 7.5pt; vertical-align: middle; }
  .examples { margin-top: 1.5mm; padding-left: 2mm; border-left: 1.5pt solid #999; }
  .examples-label { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #555; }
  .example { font-size: 8.5pt; font-style: italic; white-space: pre-line; margin: 0.5mm 0 0; }
`;

const scoreCell = (max: number) =>
  `<td class="score"><span class="score-line"><span class="blank"></span>/ ${max}</span></td>`;

const totalRow = (span: number, max: number) =>
  `<tr class="total-row"><th scope="row" colspan="${span}">Total</th>${scoreCell(max)}</tr>`;

const levelsTable = (rubric: Rubric, order: RubricLevelOrder): string => {
  const rows = rubric.criteria.map((c) => orderRubricLevels(c.levels, order));
  const columns = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const labels = sameAcrossRows(rows, (l) => l.label.trim());
  const points = labels ? sameAcrossRows(rows, (l) => l.points) : null;
  const critWidth = columns >= 5 ? 17 : columns >= 4 ? 19 : 24;

  const headCells = Array.from({ length: columns }, (_, i) => {
    const label = labels?.[i] ?? '';
    const sub = points ? `<span class="sub">${pts(points[i])}</span>` : '';
    return `<th scope="col">${escapeHtml(label)}${sub}</th>`;
  }).join('');

  const body = rubric.criteria
    .map((c, ri) => {
      const levels = rows[ri];
      const cells = Array.from({ length: columns }, (_, i) => {
        const level = levels[i];
        if (!level) return '<td class="empty"></td>';
        const headLabel = labels
          ? ''
          : `<span class="cell-label">${text(level.label)}</span>`;
        const headPts = points
          ? ''
          : `<span class="cell-pts">${pts(level.points)}</span>`;
        const head =
          headLabel || headPts
            ? `<div class="cell-head">${headLabel}${headPts}</div>`
            : '';
        const desc = level.description?.trim()
          ? `<div class="cell-desc">${text(level.description)}</div>`
          : '';
        return `<td>${head}${desc}</td>`;
      }).join('');
      const desc = c.description?.trim()
        ? `<span class="crit-desc">${text(c.description)}</span>`
        : '';
      return `<tr><th scope="row"><span class="crit-name">${text(c.name)}</span>${desc}<span class="crit-max">${pts(criterionMaxPoints(c))}</span></th>${cells}${scoreCell(criterionMaxPoints(c))}</tr>`;
    })
    .join('');

  return `<table>
    <colgroup><col style="width:${critWidth}%" />${'<col />'.repeat(columns)}<col style="width:20mm" /></colgroup>
    <thead><tr><th scope="col" class="criteria-col">Criteria</th>${labels ? headCells : `<th scope="col" colspan="${columns}" class="criteria-col">Levels</th>`}<th scope="col" class="score-col">Score</th></tr></thead>
    <tbody>${body}${totalRow(columns + 1, rubricMaxPoints(rubric))}</tbody>
  </table>`;
};

const guideTable = (rubric: Rubric): string => {
  const body = rubric.criteria
    .map((c) => {
      const examples = (c.guide?.examples ?? [])
        .map((e) => e.trim())
        .filter(Boolean);
      const exampleHtml = examples.length
        ? `<div class="examples"><div class="examples-label">Example responses</div>${examples
            .map((e) => `<p class="example">\u201c${escapeHtml(e)}\u201d</p>`)
            .join('<div class="examples-label">or</div>')}</div>`
        : '';
      const guidelines = c.description?.trim()
        ? `<div class="cell-desc">${text(c.description)}</div>`
        : '';
      return `<tr><th scope="row"><span class="crit-name">${text(c.name)}</span><span class="crit-max">${pts(criterionMaxPoints(c))}</span></th><td>${guidelines}${exampleHtml}</td>${scoreCell(criterionMaxPoints(c))}</tr>`;
    })
    .join('');
  return `<table>
    <colgroup><col style="width:24%" /><col /><col style="width:20mm" /></colgroup>
    <thead><tr><th scope="col" class="criteria-col">Part</th><th scope="col" class="criteria-col">Scoring guidelines</th><th scope="col" class="score-col">Score</th></tr></thead>
    <tbody>${body}${totalRow(2, rubricMaxPoints(rubric))}</tbody>
  </table>`;
};

const scaleTable = (rubric: Rubric): string => {
  const rows = scaleRows(rubric);
  if (!rows) return '';
  const max = rubricMaxPoints(rubric);
  const total = rubricTotalPoints(rubric);
  const body = rows
    .map(
      (percent, n) =>
        `<tr><td>${n} / ${max}</td><td>${formatScore(percent)}%</td><td>${formatScore((percent / 100) * total)} / ${total}</td></tr>`
    )
    .join('');
  return `<table class="scale">
    <thead><tr><th scope="col" class="criteria-col">Rubric score</th><th scope="col" class="criteria-col">Percent</th><th scope="col" class="criteria-col">Score</th></tr></thead>
    <tbody>${body}</tbody>
  </table>`;
};

export function buildRubricPrintDocument(
  rubric: Rubric,
  order: RubricLevelOrder
): RubricPrintDocument {
  const title = rubric.title.trim() || 'Rubric';
  const orientation = rubricPrintOrientation(rubric);
  const guide = isScoringGuide(rubric);
  const max = rubricMaxPoints(rubric);
  const desc = rubric.description?.trim()
    ? `<p class="desc">${text(rubric.description)}</p>`
    : '';
  const header = `<header class="head">
    <div class="head-main">
      <p class="kicker">${guide ? 'Scoring guide' : 'Rubric'}</p>
      <h1>${escapeHtml(title)}</h1>
      ${desc}
    </div>
    <div class="fields">
      <span class="label">Name</span><span class="line"></span>
      <span class="label">Date</span><span class="line"></span>
      <span class="label">Total</span><span class="total"><span class="line"></span><span class="of">/ ${pts(max)}</span></span>
    </div>
  </header>`;
  const footerTitle = title
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, ' ')
    .replace(/</g, '\\3C ');
  return {
    title,
    orientation,
    styles: styles(orientation, footerTitle),
    body: `${header}${guide ? guideTable(rubric) : levelsTable(rubric, order)}${scaleTable(rubric)}`,
  };
}

/** Opens the print dialog for a rubric; throws when pop-ups are blocked. */
export function printRubric(
  rubric: Rubric,
  order: RubricLevelOrder,
  openWindow: OpenWindow = defaultOpenWindow
): void {
  const doc = buildRubricPrintDocument(rubric, order);
  printHtmlDocument(
    { title: doc.title, styles: doc.styles, body: doc.body },
    openWindow
  );
}
