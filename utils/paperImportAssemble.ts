/**
 * Reassembles the pages of one scanned stack into per-seat sheets (plan Q12,
 * Q21, Q22, Q23). Pure: pages arrive in any order, from any number of scans.
 */

import type {
  PaperBatch,
  PaperPendingRubricPick,
  PaperSeatAssignment,
} from '@/types';
import {
  paperGridOf,
  questionsPerPage,
  type PaperGrid,
} from './paperSheetLayout';
import { mcItemsOf } from './paperPageMap';
import { paperBatchTag } from './paperSheetMarker';
import { seatQuestionId } from './paperSheetVersions';
import { isPaperKeySeat } from './paperSheetPlan';
import type { ScoreDoubt } from './paperScoreRow';
import type {
  PageRead,
  PageReadResult,
  RowDoubt,
  RowRead,
  WrittenBoxRead,
} from './paperSheetReader';

export interface ScannedPage {
  /** Position in the scan, for the teacher to find the physical page again. */
  scanIndex: number;
  read: PageReadResult;
}

export interface SheetAnswer {
  /** 0-based question index across the whole test. */
  question: number;
  choice: number | null;
  /** A choose all row: every choice marked. */
  marked?: number[];
  doubt?: RowDoubt;
  /** Settled in review (true), or picked but not yet Done on a choose all row (false). */
  reviewed?: boolean;
  /** Why review listed the row, kept once settled so the row stays labelled. */
  reason?: RowDoubt | 'blank';
  fills: number[];
  crop: RowRead['crop'];
  /** Scan page the answer was read from, for the review crop. */
  scanIndex: number;
}

/** A handwritten box as the sheet arrived; the crop itself travels separately (D21). */
export interface SheetWritten {
  questionId: string;
  label: string;
  page: number;
  state: WrittenBoxRead['state'];
  inkMm2: number;
  scanIndex: number;
  /** A multi-page answer: every page it arrived on, first page first. */
  pages?: number[];
  /** The map printed score bubbles under this box (QUIZ_PAPER_SCORE_BUBBLES.md D4). */
  scoreRow?: true;
  /** Bubbled teacher score, or the one the teacher picked in review; absent = ungraded. */
  score?: number;
  /** Why the bubbles gave no score; cleared once the teacher settles it (D5). */
  scoreDoubt?: ScoreDoubt;
  /** The teacher settled a doubtful score in review, so the row stays listed. */
  scoreReviewed?: true;
}

/** No writing and no bubbled score: a teacher's 0 on an empty box still imports. */
export const isBlankWritten = (
  w: Pick<SheetWritten, 'state' | 'score' | 'scoreDoubt'>
): boolean => w.state === 'blank' && w.score === undefined && !w.scoreDoubt;

/** A score still waiting on the teacher. */
export const hasScoreDoubt = (w: Pick<SheetWritten, 'scoreDoubt'>): boolean =>
  !!w.scoreDoubt;

/** One category of a scanned rubric page: the bubbled level, or the one the teacher picked in review. */
export type SheetRubricPick = PaperPendingRubricPick;

/** A rubric page as the sheet arrived (QUIZ_PAPER_RUBRIC_PAGES.md D5). */
export interface SheetRubric {
  /** The seat's question: another version may have printed its own question here (D15). */
  questionId: string;
  label: string;
  /** Printed sheet page; a split rubric arrives as one entry per page. */
  page: number;
  scanIndex: number;
  picks: SheetRubricPick[];
}

/** A category still waiting on the teacher. */
export const hasRubricDoubt = (p: Pick<SheetRubricPick, 'doubt'>): boolean =>
  !!p.doubt;

/** Nothing bubbled and nothing in doubt on the page. */
export const isBlankRubric = (r: Pick<SheetRubric, 'picks'>): boolean =>
  r.picks.every((p) => p.levelId === null && !p.doubt);

export interface AssembleOptions {
  /** Points the seat's question is worth; a bubbled score above it becomes an over-max doubt (D5, D13). */
  pointsOf?: (questionId: string) => number | undefined;
}

export type SheetKind = 'student' | 'spare' | 'key';

export type SheetFlag = 'missing-page' | 'doubtful-rows' | 'duplicate-conflict';

export interface AssembledSheet {
  seat: number;
  kind: SheetKind;
  student: PaperSeatAssignment | null;
  /** One entry per question; questions on a missing page are absent. */
  answers: SheetAnswer[];
  /** Handwritten boxes that arrived; present only for page-map batches (layoutVersion 2). */
  written?: SheetWritten[];
  /** Rubric pages that arrived, in page order; absent when none did. */
  rubrics?: SheetRubric[];
  pagesSeen: number[];
  missingPages: number[];
  /** No ink on any row or box that arrived — listed as unused, never graded (Q21, D22). */
  isBlank: boolean;
  /** Rows on a page the teacher skipped; left out of the import so earlier answers stay. */
  skippedRows?: number[];
  flags: SheetFlag[];
}

export interface AssembleResult {
  sheets: AssembledSheet[];
  keySheet: AssembledSheet | null;
  /** Scan indexes whose marks or marker could not be read. */
  unreadablePages: number[];
  /** Scan indexes carrying another batch's marker. */
  foreignPages: number[];
  /** Scan indexes whose seat or page number this batch never printed. */
  unknownPages: number[];
}

const seatKind = (batch: PaperBatch, seat: number): SheetKind | null => {
  if (isPaperKeySeat(batch, seat)) return 'key';
  if (batch.seats[seat]) return 'student';
  if (batch.spareSeats.includes(seat)) return 'spare';
  return null;
};

/** No mark and no doubt on the row. */
export const isBlankAnswer = (
  a: Pick<SheetAnswer, 'choice' | 'marked' | 'doubt'>
): boolean => a.choice === null && !a.marked?.length && !a.doubt;

/** Row index across the whole sheet: the map's on v2 pages, else page arithmetic. */
export function sheetRowOf(
  read: Pick<PageRead, 'marker'>,
  row: Pick<RowRead, 'indexOnPage' | 'sheetRow'>,
  grid: PaperGrid
): number {
  return (
    row.sheetRow ??
    (read.marker.page - 1) * questionsPerPage(grid) + row.indexOnPage
  );
}

/** Pages each student's sheet has; a page-map batch counts its maps. */
export const sheetPageCount = (batch: PaperBatch): number =>
  batch.layoutVersion === 2 && batch.pageMaps
    ? batch.pageMaps.length
    : batch.pagesPerSheet;

/** Later scan wins a duplicate; the sheet is flagged if their answers disagree. */
function mergeDuplicate(
  existing: SheetAnswer[],
  incoming: SheetAnswer[]
): { answers: SheetAnswer[]; conflict: boolean } {
  const byQuestion = new Map(existing.map((a) => [a.question, a]));
  let conflict = false;
  for (const answer of incoming) {
    const prior = byQuestion.get(answer.question);
    if (
      prior &&
      prior.choice !== null &&
      answer.choice !== null &&
      prior.choice !== answer.choice
    ) {
      conflict = true;
    }
    // Choose all rows carry marks instead of one choice.
    if (prior?.marked?.length && answer.marked?.length) {
      const a = [...prior.marked].sort().join(',');
      const b = [...answer.marked].sort().join(',');
      if (a !== b) conflict = true;
    }
  }
  return { answers: incoming, conflict };
}

/** A box's score fields from its read; over-max is judged here, where the seat's question is known. */
function scoreFieldsOf(
  read: WrittenBoxRead['score'],
  points: number | undefined
): Pick<SheetWritten, 'scoreRow' | 'score' | 'scoreDoubt'> {
  if (!read) return {};
  if (read.doubt) return { scoreRow: true, scoreDoubt: read.doubt };
  if (read.value === null) return { scoreRow: true };
  if (points !== undefined && read.value > points)
    return { scoreRow: true, scoreDoubt: 'over-max' };
  return { scoreRow: true, score: read.value };
}

export function assemblePaperScan(
  batch: PaperBatch,
  pages: readonly ScannedPage[],
  options: AssembleOptions = {}
): AssembleResult {
  const tag = paperBatchTag(batch.id);
  const grid = paperGridOf(batch);
  const byMap = batch.layoutVersion === 2;
  const pageCount = sheetPageCount(batch);
  const unreadablePages: number[] = [];
  const foreignPages: number[] = [];
  const unknownPages: number[] = [];
  const bySeat = new Map<
    number,
    {
      pages: Map<number, SheetAnswer[]>;
      written: Map<number, SheetWritten[]>;
      rubrics: Map<number, SheetRubric[]>;
      conflict: boolean;
    }
  >();

  const ordered = [...pages].sort((a, b) => a.scanIndex - b.scanIndex);
  for (const { scanIndex, read } of ordered) {
    // A resource page went out with the sheets and has nothing to read.
    if (read.status === 'resource-page') continue;
    if (read.status !== 'ok') {
      unreadablePages.push(scanIndex);
      continue;
    }
    const { marker } = read;
    if (marker.batchTag !== tag) {
      foreignPages.push(scanIndex);
      continue;
    }
    if (seatKind(batch, marker.seat) === null || marker.page > pageCount) {
      unknownPages.push(scanIndex);
      continue;
    }
    const answers: SheetAnswer[] = read.rows.map((row) => ({
      question: sheetRowOf(read, row, grid),
      choice: row.choice,
      ...(row.marked ? { marked: row.marked } : {}),
      ...(row.doubt ? { doubt: row.doubt } : {}),
      fills: row.fills,
      crop: row.crop,
      scanIndex,
    }));
    const written: SheetWritten[] = read.written.map((w) => {
      // The map names version 0's question; this seat may have printed another version.
      const questionId = seatQuestionId(batch, marker.seat, w.questionId);
      return {
        questionId,
        label: w.label,
        page: w.page,
        state: w.state,
        inkMm2: w.inkMm2,
        scanIndex,
        ...scoreFieldsOf(w.score, options.pointsOf?.(questionId)),
      };
    });
    const rubrics: SheetRubric[] = (read.rubrics ?? []).map((r) => ({
      questionId: seatQuestionId(batch, marker.seat, r.questionId),
      label: r.label,
      page: r.page,
      scanIndex,
      picks: r.criteria.map((c) => ({
        criterionId: c.criterionId,
        levelId: c.levelId,
        ...(c.doubt ? { doubt: c.doubt } : {}),
      })),
    }));
    const entry = bySeat.get(marker.seat) ?? {
      pages: new Map<number, SheetAnswer[]>(),
      written: new Map<number, SheetWritten[]>(),
      rubrics: new Map<number, SheetRubric[]>(),
      conflict: false,
    };
    entry.written.set(marker.page, written);
    // A later scan of the page replaces the earlier one, as its answers do.
    entry.rubrics.set(marker.page, rubrics);
    const prior = entry.pages.get(marker.page);
    if (prior) {
      const merged = mergeDuplicate(prior, answers);
      entry.pages.set(marker.page, merged.answers);
      entry.conflict = entry.conflict || merged.conflict;
    } else {
      entry.pages.set(marker.page, answers);
    }
    bySeat.set(marker.seat, entry);
  }

  const sheets: AssembledSheet[] = [];
  for (const [seat, entry] of bySeat) {
    const kind = seatKind(batch, seat) as SheetKind;
    const pagesSeen = [...entry.pages.keys()].sort((a, b) => a - b);
    const missingPages: number[] = [];
    for (let p = 1; p <= pageCount; p += 1) {
      if (!entry.pages.has(p)) missingPages.push(p);
    }
    const answers = pagesSeen
      .flatMap((p) => entry.pages.get(p) ?? [])
      .sort((a, b) => a.question - b.question);
    const written = joinWrittenPages(
      pagesSeen.flatMap((p) => entry.written.get(p) ?? [])
    );
    const rubrics = pagesSeen.flatMap((p) => entry.rubrics.get(p) ?? []);
    const isBlank =
      answers.every(isBlankAnswer) &&
      written.every(isBlankWritten) &&
      rubrics.every(isBlankRubric);
    const flags: SheetFlag[] = [];
    if (missingPages.length > 0) flags.push('missing-page');
    if (answers.some((a) => a.doubt)) flags.push('doubtful-rows');
    if (entry.conflict) flags.push('duplicate-conflict');
    sheets.push({
      seat,
      kind,
      student: batch.seats[seat] ?? null,
      answers,
      ...(byMap ? { written } : {}),
      ...(rubrics.length ? { rubrics } : {}),
      pagesSeen,
      missingPages,
      isBlank,
      flags,
    });
  }
  sheets.sort((a, b) => a.seat - b.seat);

  return {
    sheets: sheets.filter((s) => s.kind !== 'key'),
    keySheet:
      sheets.find((s) => s.seat === batch.keySheetSeat) ??
      sheets.find((s) => s.kind === 'key') ??
      null,
    unreadablePages,
    foreignPages,
    unknownPages,
  };
}

/** One answer per question: a multi-page box keeps its first page that arrived, inked when any page is. */
export function joinWrittenPages(
  written: readonly SheetWritten[]
): SheetWritten[] {
  const byId = new Map<string, SheetWritten>();
  for (const w of written) {
    const first = byId.get(w.questionId);
    byId.set(
      w.questionId,
      first
        ? {
            ...first,
            state: first.state === 'ink' || w.state === 'ink' ? 'ink' : 'blank',
            inkMm2: first.inkMm2 + w.inkMm2,
            pages: [...(first.pages ?? [first.page]), w.page],
            // The row prints under one page of the answer; keep whichever page carried it.
            ...(w.scoreRow && !first.scoreRow ? scoreOnly(w) : {}),
          }
        : w
    );
  }
  return [...byId.values()];
}

const scoreOnly = (
  w: SheetWritten
): Pick<SheetWritten, 'scoreRow' | 'score' | 'scoreDoubt'> => ({
  ...(w.scoreRow ? { scoreRow: w.scoreRow } : {}),
  ...(w.score !== undefined ? { score: w.score } : {}),
  ...(w.scoreDoubt ? { scoreDoubt: w.scoreDoubt } : {}),
});

/** Every page a written answer printed on or arrived on. */
function writtenPagesOf(
  batch: PaperBatch,
  seat: number,
  w: SheetWritten
): number[] {
  const pages = (batch.pageMaps ?? []).flatMap((m) =>
    m.items.some(
      (i) =>
        i.kind === 'written' &&
        seatQuestionId(batch, seat, i.questionId) === w.questionId
    )
      ? [m.page]
      : []
  );
  return [...pages, ...(w.pages ?? [w.page])];
}

/** Row indexes a page printed. */
function rowsOnPage(batch: PaperBatch, page: number): number[] {
  if (batch.layoutVersion === 2 && batch.pageMaps) {
    const map = batch.pageMaps.find((m) => m.page === page);
    return map ? mcItemsOf(map).map((item) => item.sheetRow) : [];
  }
  const perPage = questionsPerPage(paperGridOf(batch));
  const first = (page - 1) * perPage;
  const last = Math.min(page * perPage, batch.questionCount);
  return Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i);
}

/** The sheets as if `page` were never printed, for a page the teacher is not importing. */
export function skipSheetPage(
  batch: PaperBatch,
  sheets: readonly AssembledSheet[],
  page: number | null
): AssembledSheet[] {
  if (page === null) return [...sheets];
  const skippedRows = rowsOnPage(batch, page);
  const onPage = new Set(skippedRows);
  return sheets.map((sheet) => {
    const answers = sheet.answers.filter((a) => !onPage.has(a.question));
    // Skipping any page of a multi-page answer leaves the whole answer out.
    const written = sheet.written?.filter(
      (w) => !writtenPagesOf(batch, sheet.seat, w).includes(page)
    );
    const rubrics = sheet.rubrics?.filter((r) => r.page !== page);
    const missingPages = sheet.missingPages.filter((p) => p !== page);
    const flags = sheet.flags.filter(
      (f) =>
        (f !== 'missing-page' || missingPages.length > 0) &&
        (f !== 'doubtful-rows' || answers.some((a) => a.doubt))
    );
    return {
      ...sheet,
      answers,
      ...(written ? { written } : {}),
      ...(rubrics ? { rubrics } : {}),
      pagesSeen: sheet.pagesSeen.filter((p) => p !== page),
      skippedRows,
      missingPages,
      isBlank:
        answers.every(isBlankAnswer) &&
        (written ?? []).every(isBlankWritten) &&
        (rubrics ?? []).every(isBlankRubric),
      flags,
    };
  });
}
