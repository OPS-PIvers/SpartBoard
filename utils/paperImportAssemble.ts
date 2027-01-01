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
  scanIndex: number;
  read: PageReadResult;
}

export interface SheetAnswer {
  question: number;
  choice: number | null;
  marked?: number[];
  doubt?: RowDoubt;
  reviewed?: boolean;
  reason?: RowDoubt | 'blank';
  fills: number[];
  crop: RowRead['crop'];
  scanIndex: number;
}

export interface SheetWritten {
  questionId: string;
  label: string;
  page: number;
  state: WrittenBoxRead['state'];
  inkMm2: number;
  scanIndex: number;
  pages?: number[];
  scoreRow?: true;
  score?: number;
  scoreDoubt?: ScoreDoubt;
  scoreReviewed?: true;
}

export const isBlankWritten = (
  w: Pick<SheetWritten, 'state' | 'score' | 'scoreDoubt'>
): boolean => w.state === 'blank' && w.score === undefined && !w.scoreDoubt;

export const hasScoreDoubt = (w: Pick<SheetWritten, 'scoreDoubt'>): boolean =>
  !!w.scoreDoubt;

export type SheetRubricPick = PaperPendingRubricPick;

export interface SheetRubric {
  questionId: string;
  label: string;
  page: number;
  scanIndex: number;
  picks: SheetRubricPick[];
}

export const hasRubricDoubt = (p: Pick<SheetRubricPick, 'doubt'>): boolean =>
  !!p.doubt;

export const isBlankRubric = (r: Pick<SheetRubric, 'picks'>): boolean =>
  r.picks.every((p) => p.levelId === null && !p.doubt);

export interface AssembleOptions {
  pointsOf?: (questionId: string) => number | undefined;
}

export type SheetKind = 'student' | 'spare' | 'key';

export type SheetFlag = 'missing-page' | 'doubtful-rows' | 'duplicate-conflict';

export interface AssembledSheet {
  seat: number;
  kind: SheetKind;
  student: PaperSeatAssignment | null;
  answers: SheetAnswer[];
  written?: SheetWritten[];
  rubrics?: SheetRubric[];
  pagesSeen: number[];
  missingPages: number[];
  isBlank: boolean;
  skippedRows?: number[];
  flags: SheetFlag[];
}

export interface AssembleResult {
  sheets: AssembledSheet[];
  keySheet: AssembledSheet | null;
  unreadablePages: number[];
  foreignPages: number[];
  unknownPages: number[];
}

const seatKind = (batch: PaperBatch, seat: number): SheetKind | null => {
  if (isPaperKeySeat(batch, seat)) return 'key';
  if (batch.seats[seat]) return 'student';
  if (batch.spareSeats.includes(seat)) return 'spare';
  return null;
};

export const isBlankAnswer = (
  a: Pick<SheetAnswer, 'choice' | 'marked' | 'doubt'>
): boolean => a.choice === null && !a.marked?.length && !a.doubt;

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

export const sheetPageCount = (batch: PaperBatch): number =>
  batch.layoutVersion === 2 && batch.pageMaps
    ? batch.pageMaps.length
    : batch.pagesPerSheet;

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
    if (prior?.marked?.length && answer.marked?.length) {
      const a = [...prior.marked].sort().join(',');
      const b = [...answer.marked].sort().join(',');
      if (a !== b) conflict = true;
    }
  }
  return { answers: incoming, conflict };
}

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

export function printedScoreTotal(
  batch: PaperBatch,
  seat: number,
  questionId: string
): number | undefined {
  const sharedByVersions = batch.versions?.some(({ swaps }) =>
    Object.entries(swaps).some((pair) => pair.includes(questionId))
  );
  if (sharedByVersions) return undefined;
  const rows = (batch.pageMaps ?? []).flatMap((m) =>
    m.items.flatMap((i) =>
      i.kind === 'written' &&
      i.score &&
      seatQuestionId(batch, seat, i.questionId) === questionId
        ? [i.score]
        : []
    )
  );
  const total = rows[0]?.points;
  return total && rows.every((row) => row.points === total) ? total : undefined;
}

export function recheckScore<
  T extends Pick<SheetWritten, 'score' | 'scoreDoubt' | 'scoreReviewed'>,
>(written: T, total: number | undefined): T {
  if (
    written.score === undefined ||
    total === undefined ||
    written.score <= total
  )
    return written;
  const { score: _over, scoreReviewed: _reviewed, ...rest } = written;
  return { ...rest, scoreDoubt: 'over-max' } as T;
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
      const questionId = seatQuestionId(batch, marker.seat, w.questionId);
      return {
        questionId,
        label: w.label,
        page: w.page,
        state: w.state,
        inkMm2: w.inkMm2,
        scanIndex,
        ...scoreFieldsOf(
          w.score,
          printedScoreTotal(batch, marker.seat, questionId) ??
            options.pointsOf?.(questionId)
        ),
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
