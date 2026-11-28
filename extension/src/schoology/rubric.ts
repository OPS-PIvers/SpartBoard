// The Schoology rubric reader (docs/plans/IMPORT.md D22): one rubric grid on the page, read exactly with no AI.

import {
  IMPORT_MAX_RUBRIC_CRITERIA,
  IMPORT_MAX_RUBRIC_LEVELS,
  IMPORT_MAX_RUBRIC_TEXT_CHARS,
  IMPORT_MAX_TABLE_CELLS,
  IMPORT_MAX_TITLE_CHARS,
  type ImportBlock,
  type ImportRubric,
  type ImportRubricLevel,
} from '@/utils/import/contract';
import { isSchoologyHost, pageTitle } from './page';

export type RubricRead =
  | { ok: true; title: string; rubric: ImportRubric }
  | { ok: false; reason: string };

const RUBRIC = /rubric/i;
const PART = /title|name|label|point|score|desc/i;

const clean = (text: string) =>
  text
    .replace(/[ \t\f\v\r\u00a0\u200b]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();

/** Visible text with block boundaries as line breaks; form controls are never read. */
function lines(el: Element): string[] {
  const out: string[] = [];
  let line = '';
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      line += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const child = node as Element;
    const tag = child.tagName.toUpperCase();
    if (
      ['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(
        tag
      ) ||
      (child as HTMLElement).hidden
    )
      return;
    // A labelled part (title, points, description) is its own line even when it is inline.
    const block =
      /^(BR|DIV|P|LI|H[1-6])$/.test(tag) ||
      PART.test(child.getAttribute('class') ?? '');
    if (block) {
      out.push(line);
      line = '';
    }
    for (const c of Array.from(child.childNodes)) visit(c);
    if (block) {
      out.push(line);
      line = '';
    }
  };
  for (const c of Array.from(el.childNodes)) visit(c);
  out.push(line);
  return out.map(clean).filter(Boolean);
}

const clip = (text: string) => text.slice(0, IMPORT_MAX_RUBRIC_TEXT_CHARS);

const classed = (el: Element, re: RegExp): Element | null =>
  Array.from(el.querySelectorAll('[class]')).find((c) =>
    re.test(c.getAttribute('class') ?? '')
  ) ?? null;

const POINTS = /(\d+(?:\.\d+)?)\s*(?:pts?|points?)\b\.?/i;
const BARE_NUMBER = /^\d+(?:\.\d+)?$/;
// A grading cell's "/ 4" or "__ / 4", where a score would be typed.
const SCORE_ENTRY = /^[-_\s]*\/\s*\d+(?:\.\d+)?\s*(?:pts?|points?)?$/i;

/** A rating cell: its points, a label and the description; null for a cell that holds no rating. */
function readLevel(cell: Element): ImportRubricLevel | null {
  if (cell.querySelector('input, select, textarea')) return null;
  const all = lines(cell);
  if (!all.length || all.every((l) => SCORE_ENTRY.test(l))) return null;
  const pointsEl = classed(cell, /point|score/i);
  const pointsText = pointsEl ? clean(pointsEl.textContent ?? '') : '';
  let points: number | null = null;
  let rest = all;
  const fromEl =
    POINTS.exec(pointsText)?.[1] ??
    (BARE_NUMBER.test(pointsText) ? pointsText : undefined);
  if (fromEl !== undefined) {
    points = Number(fromEl);
    rest = all.filter((l) => l !== pointsText);
  } else {
    const at = all.findIndex((l) => POINTS.test(l) || BARE_NUMBER.test(l));
    if (at >= 0) {
      const match = POINTS.exec(all[at]);
      points = Number(match ? match[1] : all[at]);
      const left = clean(all[at].replace(match ? match[0] : all[at], ''));
      rest = [
        ...all.slice(0, at),
        ...(left ? [left] : []),
        ...all.slice(at + 1),
      ];
    }
  }
  const labelEl = classed(cell, /title|name|label/i);
  const labelText = labelEl ? clean(labelEl.textContent ?? '') : '';
  const label =
    labelText && rest.includes(labelText) ? labelText : (rest[0] ?? '');
  const description = rest.filter((l) => l !== label).join('\n');
  return {
    label: clip(label),
    points: points !== null && Number.isFinite(points) ? points : null,
    ...(description ? { description: clip(description) } : {}),
  };
}

/** A criterion row: name and description from its first cell, a rating per later cell. */
function readRow(row: Element): ImportRubric['criteria'][number] | null {
  const cells = Array.from(row.children).filter((c) =>
    /^(TD|TH)$/i.test(c.tagName)
  );
  if (cells.length < 2) return null;
  const [head, ...rest] = cells;
  const headLines = lines(head);
  const nameEl = classed(head, /title|name/i);
  const nameText = nameEl ? clean(nameEl.textContent ?? '') : '';
  const name = nameText || headLines[0] || '';
  const description = headLines
    .filter((l) => l !== name && !SCORE_ENTRY.test(l))
    .join('\n');
  const levels = rest
    .slice(0, IMPORT_MAX_TABLE_CELLS)
    .map(readLevel)
    .filter((l): l is ImportRubricLevel => l !== null)
    .slice(0, IMPORT_MAX_RUBRIC_LEVELS);
  // A total or header row has no ratings with points.
  if (!levels.some((l) => l.points !== null)) return null;
  return {
    name: clip(name),
    ...(description ? { description: clip(description) } : {}),
    levels,
  };
}

const rubricMarked = (el: Element): boolean => {
  for (
    let at: Element | null = el, i = 0;
    at && i < 4;
    at = at.parentElement, i++
  )
    if (RUBRIC.test(`${at.id} ${at.getAttribute('class') ?? ''}`)) return true;
  return false;
};

/** Rubric grids on the page: tables marked as a rubric, not nested in another. */
export function rubricTables(doc: Document): HTMLTableElement[] {
  return Array.from(doc.querySelectorAll('table')).filter(
    (t) => rubricMarked(t) && !t.parentElement?.closest('table')
  );
}

/** True on a Schoology page that shows a rubric grid, where the rubric reader runs. */
export function isSchoologyRubricPage(doc: Document, url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      isSchoologyHost(u.hostname) &&
      rubricTables(doc).length > 0
    );
  } catch {
    return false;
  }
}

/** The rubric's own title, else the nearest heading above the grid, else the page title. */
function rubricTitle(table: Element, doc: Document): string {
  const caption = table.querySelector('caption')?.textContent?.trim();
  if (caption) return clean(caption);
  for (let at = table.parentElement; at; at = at.parentElement) {
    const marked = classed(at, /rubric[-_]?title/i);
    if (marked?.textContent?.trim()) return clean(marked.textContent);
    const above = Array.from(
      at.querySelectorAll('h1, h2, h3, .page-title')
    ).filter(
      (h) =>
        !table.contains(h) &&
        !!(h.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    const heading = above.at(-1)?.textContent?.trim();
    if (heading) return clean(heading);
    if (at === doc.body) break;
  }
  return pageTitle(doc);
}

/** The one rubric on the page; a page with several, or a grid that has no scored rows, fails. */
export function readSchoologyRubric(doc: Document): RubricRead {
  const tables = rubricTables(doc);
  if (tables.length === 0)
    return { ok: false, reason: 'No rubric was found on the page.' };
  if (tables.length > 1)
    return { ok: false, reason: `The page shows ${tables.length} rubrics.` };
  const [table] = tables;
  const rows = Array.from(table.querySelectorAll('tr')).filter(
    (tr) => tr.closest('table') === table && !tr.closest('thead, tfoot')
  );
  const criteria = rows
    .map(readRow)
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .slice(0, IMPORT_MAX_RUBRIC_CRITERIA);
  if (!criteria.length)
    return { ok: false, reason: 'The rubric has no rows with points.' };
  const title =
    rubricTitle(table, doc).slice(0, IMPORT_MAX_TITLE_CHARS) || 'Rubric';
  return { ok: true, title, rubric: { criteria } };
}

/** The page text the Send carries beside the rubric, for a teacher who imports it another way. */
export function rubricBlocks(
  title: string,
  rubric: ImportRubric
): ImportBlock[] {
  return [
    { type: 'heading', level: 1, text: title },
    {
      type: 'table',
      rows: rubric.criteria.map((c) => ({
        cells: [
          c.name,
          ...c.levels.map((l) =>
            [
              l.label,
              l.points === null ? '' : `${l.points} points`,
              l.description,
            ]
              .filter(Boolean)
              .join(' · ')
          ),
        ]
          .slice(0, IMPORT_MAX_TABLE_CELLS)
          .map((cell) => cell.slice(0, IMPORT_MAX_RUBRIC_TEXT_CHARS)),
      })),
    },
  ];
}
