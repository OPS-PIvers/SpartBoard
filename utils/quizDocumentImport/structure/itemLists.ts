import {
  MAX_CATEGORIES,
  MIN_CATEGORIES,
} from '@/functions/src/shared/quizCategorize';
import type { DocLine } from '../types';
import {
  blankItem,
  cellsOf,
  comparable,
  markedItem,
  tidy,
  wordCount,
} from './patterns';

export type ItemList =
  | { kind: 'categorize'; stem: string; categories: string[]; cards: string[] }
  | { kind: 'ordering'; stem: string; items: string[] };

const SORT =
  /\b(?:sort|categorize|classify)\b[^.?!]{0,120}\b(?:categor(?:y|ies)|columns?|groups?|table|chart|box(?:es)?|headings?)\b/i;
const PUT_IN_ORDER =
  /(?:^|[.!:;] )(?:number|put|place|arrange|sequence)\b[^.?!]{0,100}\bin (?:the )?(?:correct |right |proper |chronological |time )?(?:order|sequence)\b/i;
const NUMBER_FROM =
  /(?:^|[.!:;] )number\b[^.?!]{0,60}\b(?:events?|steps?|sentences?)\b[^.?!]{0,60}\b1 ?(?:-|–|to|through) ?\d\b/i;

const MAX_CARDS = 24;
const MAX_ITEMS = 12;
const MIN_LISTED = 3;

const isBlankRow = (line: DocLine): boolean => !/[\p{L}\p{N}]/u.test(line.text);

const isHeaderRow = (cells: readonly string[]): boolean =>
  cells.length >= MIN_CATEGORIES &&
  cells.length <= MAX_CATEGORIES &&
  cells.every(
    (c) =>
      wordCount(c) <= 5 &&
      /\p{L}/u.test(c) &&
      markedItem(c) === null &&
      !/[.?!,;|]$|:./.test(c)
  ) &&
  new Set(cells.map(comparable)).size === cells.length;

const startsLower = (text: string): boolean => /^\p{Ll}/u.test(text);

function listedIn(lines: readonly DocLine[]): string[] | null {
  const anyMarked = lines.some((l) => markedItem(l.text) !== null);
  const out: string[] = [];
  for (const line of lines) {
    if (isBlankRow(line)) continue;
    const text = tidy(line.text);
    if (text.endsWith('?')) return null;
    const cells = cellsOf(line);
    if (cells.length > 1 && blankItem(text) === null) {
      out.push(...cells.map((c) => markedItem(c) ?? c));
      continue;
    }
    const marked = markedItem(text);
    if (marked) out.push(marked);
    else if (
      out.length > 0 &&
      line.page !== undefined &&
      (anyMarked || startsLower(text))
    ) {
      out[out.length - 1] = tidy(`${out[out.length - 1]} ${text}`);
    } else if (anyMarked) return null;
    else out.push(text);
  }
  return out;
}

const usable = (texts: readonly string[], limit: number): boolean =>
  texts.length <= limit &&
  texts.every((t) => t.length <= 200 && !/[|:]/.test(t)) &&
  new Set(texts.map(comparable)).size === texts.length;

function categorize(
  opening: string,
  body: readonly DocLine[],
  keyedCategories: ReadonlySet<string>
): ItemList | null {
  const rows = body.flatMap((line, at) => {
    const cells = cellsOf(line);
    return isHeaderRow(cells.map((c) => c.replace(/:$/, '')))
      ? [{ at, cells: cells.map((c) => c.replace(/:$/, '')), line }]
      : [];
  });
  if (rows.length === 0) return null;
  const stemUpTo = (at: number): string =>
    tidy(
      [
        opening,
        ...body
          .slice(0, at)
          .filter((l) => markedItem(l.text) === null && !isBlankRow(l))
          .map((l) => l.text),
      ].join(' ')
    );
  const keyed = rows.find((r) =>
    r.cells.every((c) => keyedCategories.has(comparable(c)))
  );
  const bold = rows.filter((r) => r.line.emphasized);
  const named = rows.find((r) => {
    const stem = comparable(stemUpTo(r.at));
    return r.cells.every((c) => stem.includes(comparable(c)));
  });
  const multi = body.filter((l) => cellsOf(l).length > 1);
  const header =
    keyed ??
    named ??
    (bold.length === 1 ? bold[0] : undefined) ??
    (multi.length === 1 ? rows[0] : undefined);
  if (!header) return null;

  const before = body.slice(0, header.at);
  const after = listedIn(body.slice(header.at + 1));
  if (!after) return null;
  let cards = after;
  let stem = stemUpTo(header.at);
  if (after.length === 0) {
    const first = before.findIndex(
      (l) => markedItem(l.text) !== null || cellsOf(l).length > 1
    );
    if (first === -1) return null;
    cards = listedIn(before.slice(first)) ?? [];
    stem = tidy(
      [opening, ...before.slice(0, first).map((l) => l.text)].join(' ')
    );
  } else if (
    before.some((l) => markedItem(l.text) !== null || cellsOf(l).length > 1)
  ) {
    return null;
  }
  if (!SORT.test(stem)) return null;
  if (
    cards.length < Math.max(MIN_LISTED, header.cells.length) ||
    !usable(cards, MAX_CARDS)
  ) {
    return null;
  }
  return { kind: 'categorize', stem, categories: header.cells, cards };
}

function ordering(opening: string, body: readonly DocLine[]): ItemList | null {
  const first = body.findIndex((l) => blankItem(l.text) !== null);
  const bulleted = body.findIndex((l) => /^\s*[•●▪■◦☐□]/.test(l.text));
  const at = first === -1 ? bulleted : first;
  if (at === -1) return null;
  const stem = tidy(
    [opening, ...body.slice(0, at).map((l) => l.text)].join(' ')
  );
  if (stem.includes('?')) return null;
  if (!PUT_IN_ORDER.test(stem) && !NUMBER_FROM.test(stem)) return null;
  const items: string[] = [];
  for (const line of body.slice(at)) {
    if (isBlankRow(line)) continue;
    const text = tidy(line.text);
    const item =
      first === -1
        ? /^[•●▪■◦☐□]/.test(text)
          ? markedItem(text)
          : null
        : blankItem(text);
    if (item) items.push(item);
    else if (line.page !== undefined && items.length > 0) {
      items[items.length - 1] = tidy(`${items[items.length - 1]} ${text}`);
    } else return null;
  }
  return items.length >= MIN_LISTED &&
    usable(
      items.map((i) => i.replace(/:/g, '')),
      MAX_ITEMS
    )
    ? { kind: 'ordering', stem, items }
    : null;
}

export function itemListIn(
  opening: string,
  body: readonly DocLine[],
  keyedCategories: ReadonlySet<string>
): ItemList | null {
  if (body.some((l) => /^\s*part\s+[a-d]\b/i.test(l.text))) return null;
  return categorize(opening, body, keyedCategories) ?? ordering(opening, body);
}
