import {
  modificationLevelOf,
  modifiedPartsFor,
  type LevelledQuestion,
  type ServedModificationLevel,
} from './shared/quizModificationLevels';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { isLiveAdmin } from './authz';
import { rubricScoreToScoreOf } from './rubricScore';
import { scalePoints } from './shared/rubricRescore';
import * as admin from './firebaseAdmin';
import {
  PAPER_SETTINGS_PATH,
  assertPaperSheetsEnabled,
} from './paperAnswerSheetsSettings';
import './functionsInit';
import {
  ALLOWED_ORIGINS,
  encodeResponseKeySegment,
  pinIndexKey,
  quizPinKeySegment,
} from './classlinkShared';
import { withQuizSessionContent } from './quizSessionContent';
import {
  PAPER_HANDWRITING_AI_FEATURE,
  PAPER_KEPT_PAGES_FEATURE,
  PAPER_PAGE_SCANS,
  PAPER_PRIVATE_SUBCOLLECTION,
  PAPER_TRANSCRIPTION_JOBS,
  paperCropStoragePath,
  paperPageArtifactId,
  paperPageNumberOf,
  paperPageStoragePath,
  writtenCropPixelSize,
  LANDSCAPE_KEPT_PAGE_PIXEL_SIZE,
  type PaperRectMm,
  paperTranscriptionJobId,
  type PaperPageMap,
  type PaperPrivateAnswer,
  type PaperRubricPayload,
  type PaperTranscriptionJob,
  type PaperWrittenImportResult,
  type PaperWrittenPayloadBox,
  cleanBlanks,
} from './paperWrittenTypes';
import {
  readPaperHandwritingQuota,
  splitPagesByQuota,
} from './paperHandwritingQuota';
import { finalizedSupportRun } from './quizFinalize';
import { assertViewAsAllowed } from './viewAsGuard';
import { assertPointerKeyUnclaimed } from './studentAssignmentTargets';
import { quizGradeDoc, quizGradeRef } from './quizGradeDocs';
import { isRecord } from './utils/guards';
import { invalid, parseId } from './utils/invalid';
import { mapLimited } from './utils/mapLimited';

export { PAPER_SETTINGS_PATH };

const MAX_SHEETS_PER_CALL = 200;
const MAX_ANSWERS_PER_SHEET = 400;
const MAX_ANSWER_LENGTH = 2000;
const MAX_PIN_LENGTH = 32;
const MAX_PERIOD_LENGTH = 64;
const WRITE_CHUNK = 400;
const READ_CONCURRENCY = 25;
const SEAT_TX_CONCURRENCY = 10;
const MAX_WRITTEN_PER_SHEET = 100;
const MAX_PAGE = 63;
const MAX_BUBBLED_SCORE = 99.5;
const MAX_RUBRICS_PER_SHEET = 40;
const MAX_RUBRIC_LEVELS = 64;
const MAX_KEPT_PAGES_PER_CALL = MAX_SHEETS_PER_CALL * 10;
const SCAN_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const CROP_MIMES = ['image/webp', 'image/png'] as const;
type CropMime = (typeof CROP_MIMES)[number];

const IMPORT_GRADE_KEYS = new Set([
  'pointsAwarded',
  'pointsMax',
  'scaledFrom',
  'gradedBy',
  'gradedAt',
  'paperScore',
  'paperRubric',
  'rubricScores',
]);

type RubricLevelPick = PaperRubricPayload['levels'][number];

function readPaperRubric(
  raw: unknown
): { scanId: unknown; levels: RubricLevelPick[] } | null {
  if (!isRecord(raw) || !Array.isArray(raw.levels)) return null;
  return {
    scanId: raw.scanId,
    levels: raw.levels.filter(
      (l: unknown): l is RubricLevelPick =>
        isRecord(l) &&
        typeof l.criterionId === 'string' &&
        typeof l.levelId === 'string'
    ),
  };
}

function rubricScoresMatch(
  scores: unknown,
  levels: readonly RubricLevelPick[],
  noNotes = false
): boolean {
  if (!Array.isArray(scores) || scores.length !== levels.length) return false;
  const want = new Map(levels.map((l) => [l.criterionId, l.levelId]));
  return scores.every(
    (s: unknown) =>
      isRecord(s) &&
      typeof s.criterionId === 'string' &&
      want.get(s.criterionId) === s.levelId &&
      !(noNotes && s.note)
  );
}

type ToScore = (rubricScore: number) => number;

const rubricTotal = (
  scores: unknown,
  maxPoints: number,
  toScore: ToScore = (n) => n
): number =>
  Math.min(
    maxPoints,
    toScore(
      (Array.isArray(scores) ? scores : []).reduce(
        (sum: number, s: unknown) =>
          sum + (isRecord(s) && typeof s.points === 'number' ? s.points : 0),
        0
      )
    )
  );

function paperOwnsRubric(
  grade: Record<string, unknown>,
  levels: readonly RubricLevelPick[],
  maxPoints: number,
  toScore?: ToScore
): boolean {
  return (
    rubricScoresMatch(grade.rubricScores, levels, true) &&
    grade.pointsAwarded === rubricTotal(grade.rubricScores, maxPoints, toScore)
  );
}

function isImportOnlyGrade(
  grade: unknown,
  maxPoints: number,
  toScore?: ToScore
): boolean {
  if (!isRecord(grade)) return false;
  const paperRubric = readPaperRubric(grade.paperRubric);
  if (paperRubric && grade.rubricScores !== undefined) {
    if (!paperOwnsRubric(grade, paperRubric.levels, maxPoints, toScore))
      return false;
  } else if (
    !isRecord(grade.paperScore) ||
    grade.pointsAwarded !== grade.paperScore.score
  )
    return false;
  return Object.keys(grade).every(
    (k) => IMPORT_GRADE_KEYS.has(k) && (k !== 'rubricScores' || paperRubric)
  );
}

function revivedPickIds(existing: Record<string, unknown> | null): Set<string> {
  const picks = existing?.countedChoices;
  if (!isRecord(picks) || existing?.status !== 'completed') return new Set();
  if (picks.attempt !== (existing.completedAttempts ?? 0)) return new Set();
  return new Set(
    Array.isArray(picks.revived)
      ? picks.revived.filter((id): id is string => typeof id === 'string')
      : []
  );
}

type PaperUnresponded = 'passed' | 'paper-unclear';

export interface ImportPaperAnswer {
  questionId: string;
  answer: string;
  unresponded?: PaperUnresponded;
}

export interface ImportPaperSheet {
  seat: number;
  rosterId: string;
  pin: string;
  classPeriod: string;
  answers: ImportPaperAnswer[];
  replaceExisting?: boolean;
  written?: ParsedWrittenBox[];
  rubrics?: ParsedRubric[];
}

export type ParsedRubric = PaperRubricPayload & {
  printedCriteria?: string[];
};

export type ParsedWrittenBox = Omit<PaperWrittenPayloadBox, 'storagePath'> & {
  mimeType: CropMime;
  noTranscript?: true;
  blanks?: number;
  printedTotal?: number;
  cropSize?: { width: number; height: number };
};

export interface ImportPaperResponsesInput {
  batchId: string;
  assignmentId: string;
  sheets: ImportPaperSheet[];
  layoutVersion?: 2;
  scanId?: string;
  pages?: unknown[];
  coveredPages?: Map<number, Set<number>>;
}

export interface KeptPage {
  seat: number;
  page: number;
  storagePath: string;
  mimeType: CropMime;
}

export interface ImportPaperCollision {
  seat: number;
  responseKey: string;
  fromOtherBatch: boolean;
  existingSubmittedAt: number | null;
}

export interface ImportPaperResponsesResult extends Partial<PaperWrittenImportResult> {
  written: number[];
  collisions: ImportPaperCollision[];
  keptPages?: { recorded: number; dropped: number };
}

export interface ImportPaperCaller {
  uid: string;
  studentRole: boolean;
  anonymous: boolean;
  email?: string | null;
}

const parseText = (value: unknown, max: number, label: string): string =>
  typeof value === 'string' && value.length <= max
    ? value
    : invalid(`${label} must be a string of at most ${max} characters.`);

function parseAnswer(raw: unknown): ImportPaperAnswer {
  if (!isRecord(raw)) return invalid('Malformed answer.');
  const parsed: ImportPaperAnswer = {
    questionId: parseId(raw.questionId, 'questionId'),
    answer: parseText(raw.answer ?? '', MAX_ANSWER_LENGTH, 'answer'),
  };
  if (raw.unresponded !== undefined) {
    if (raw.unresponded !== 'passed' && raw.unresponded !== 'paper-unclear')
      invalid('Unknown unresponded reason.');
    parsed.unresponded = raw.unresponded;
  }
  return parsed;
}

function parseWrittenBox(raw: unknown): ParsedWrittenBox {
  if (!isRecord(raw)) return invalid('Malformed written answer.');
  const page = raw.page;
  if (
    !Number.isInteger(page) ||
    (page as number) < 1 ||
    (page as number) > MAX_PAGE
  )
    invalid('Each written answer needs a page number.');
  if (raw.state !== 'ink' && raw.state !== 'blank')
    invalid('Unknown written answer state.');
  const mimeType = raw.mimeType ?? 'image/webp';
  if (!(CROP_MIMES as readonly unknown[]).includes(mimeType))
    invalid('Unsupported crop type.');
  const score = raw.score;
  if (score !== undefined && !isBubbledScore(score))
    invalid('A written answer has an unreadable score.');
  return {
    questionId: parseId(raw.questionId, 'questionId'),
    page: page as number,
    state: raw.state,
    mimeType: mimeType as CropMime,
    ...(score !== undefined ? { score } : {}),
  };
}

function isBubbledScore(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_BUBBLED_SCORE &&
    Number.isInteger(value * 2)
  );
}

function parseWritten(
  raw: unknown,
  v2: boolean,
  answers: ImportPaperAnswer[]
): ParsedWrittenBox[] | undefined {
  if (raw === undefined) return undefined;
  if (!v2) {
    if (Array.isArray(raw) && raw.length === 0) return undefined;
    return invalid('Written answers need layoutVersion 2.');
  }
  if (!Array.isArray(raw) || raw.length > MAX_WRITTEN_PER_SHEET)
    invalid(`written must be an array of at most ${MAX_WRITTEN_PER_SHEET}.`);
  const boxes = (raw as unknown[]).map(parseWrittenBox);
  const seen = new Set(answers.map((a) => a.questionId));
  for (const b of boxes) {
    if (seen.has(b.questionId)) invalid('A sheet repeats a question.');
    seen.add(b.questionId);
  }
  return boxes;
}

function parseRubric(raw: unknown): ParsedRubric {
  if (!isRecord(raw)) return invalid('Malformed rubric page.');
  const page = raw.page;
  if (
    !Number.isInteger(page) ||
    (page as number) < 1 ||
    (page as number) > MAX_PAGE
  )
    invalid('Each rubric page needs a page number.');
  if (!Array.isArray(raw.levels) || raw.levels.length > MAX_RUBRIC_LEVELS)
    invalid(`levels must be an array of at most ${MAX_RUBRIC_LEVELS}.`);
  const levels = (raw.levels as unknown[]).map((l) => {
    if (!isRecord(l)) return invalid('Malformed rubric level.');
    return {
      criterionId: parseId(l.criterionId, 'criterionId'),
      levelId: parseId(l.levelId, 'levelId'),
    };
  });
  return {
    questionId: parseId(raw.questionId, 'questionId'),
    page: page as number,
    levels,
  };
}

function parseRubrics(raw: unknown, v2: boolean): ParsedRubric[] | undefined {
  if (raw === undefined) return undefined;
  if (!v2) {
    if (Array.isArray(raw) && raw.length === 0) return undefined;
    return invalid('Rubric pages need layoutVersion 2.');
  }
  if (!Array.isArray(raw) || raw.length > MAX_RUBRICS_PER_SHEET)
    invalid(`rubrics must be an array of at most ${MAX_RUBRICS_PER_SHEET}.`);
  const rubrics = (raw as unknown[]).map(parseRubric);
  const pages = new Set<string>();
  const criteria = new Set<string>();
  for (const r of rubrics) {
    const pageKey = `${r.questionId}\u0000${r.page}`;
    if (pages.has(pageKey)) invalid('A sheet repeats a rubric page.');
    pages.add(pageKey);
    for (const l of r.levels) {
      const key = `${r.questionId}\u0000${l.criterionId}`;
      if (criteria.has(key)) invalid('A rubric category is marked twice.');
      criteria.add(key);
    }
  }
  return rubrics;
}

function parseSheet(raw: unknown, v2: boolean): ImportPaperSheet {
  if (!isRecord(raw)) return invalid('Malformed sheet.');
  const seat = raw.seat;
  if (!Number.isInteger(seat) || (seat as number) < 1)
    invalid('Each sheet needs a seat number.');
  if (!Array.isArray(raw.answers) || raw.answers.length > MAX_ANSWERS_PER_SHEET)
    invalid(`answers must be an array of at most ${MAX_ANSWERS_PER_SHEET}.`);
  const answers = (raw.answers as unknown[]).map(parseAnswer);
  const seen = new Set<string>();
  for (const a of answers) {
    if (seen.has(a.questionId)) invalid('A sheet repeats a question.');
    seen.add(a.questionId);
  }
  const pin = parseText(raw.pin, MAX_PIN_LENGTH, 'pin').trim();
  if (!pin) invalid('Each sheet needs a pin.');
  const written = parseWritten(raw.written, v2, answers);
  const rubrics = parseRubrics(raw.rubrics, v2);
  return {
    seat: seat as number,
    rosterId: parseId(raw.rosterId, 'rosterId'),
    pin,
    classPeriod: parseText(
      raw.classPeriod ?? '',
      MAX_PERIOD_LENGTH,
      'classPeriod'
    ),
    answers,
    ...(raw.replaceExisting === true ? { replaceExisting: true } : {}),
    ...(written ? { written } : {}),
    ...(rubrics ? { rubrics } : {}),
  };
}

export function parseImportPaperResponsesInput(
  raw: unknown
): ImportPaperResponsesInput {
  const data = isRecord(raw) ? raw : {};
  if (data.layoutVersion !== undefined && data.layoutVersion !== 2)
    invalid('Unknown layoutVersion.');
  const v2 = data.layoutVersion === 2;
  const pages = Array.isArray(data.pages) ? (data.pages as unknown[]) : null;
  let scanId: string | undefined;
  if (v2) {
    if (typeof data.scanId !== 'string' || !SCAN_ID_PATTERN.test(data.scanId))
      invalid('scanId is required.');
    scanId = data.scanId;
  } else if (
    pages &&
    typeof data.scanId === 'string' &&
    SCAN_ID_PATTERN.test(data.scanId)
  ) {
    scanId = data.scanId;
  }
  if (!Array.isArray(data.sheets) || data.sheets.length === 0)
    invalid('sheets must be a non-empty array.');
  if (data.sheets.length > MAX_SHEETS_PER_CALL)
    invalid(`Import at most ${MAX_SHEETS_PER_CALL} sheets per call.`);
  const sheets = (data.sheets as unknown[]).map((s) => parseSheet(s, v2));
  const seats = new Set<number>();
  for (const s of sheets) {
    if (seats.has(s.seat)) invalid('A seat appears twice.');
    seats.add(s.seat);
  }
  return {
    batchId: parseId(data.batchId, 'batchId'),
    assignmentId: parseId(data.assignmentId, 'assignmentId'),
    sheets,
    ...(v2 ? { layoutVersion: 2 as const, scanId } : {}),
    ...(pages ? { pages, ...(scanId ? { scanId } : {}) } : {}),
    ...(isRecord(data.coveredPages)
      ? { coveredPages: parseCoveredPages(data.coveredPages) }
      : {}),
  };
}

function parseCoveredPages(raw: Record<string, unknown>) {
  const out = new Map<number, Set<number>>();
  for (const [key, list] of Object.entries(raw).slice(0, MAX_SHEETS_PER_CALL)) {
    const seat = Number(key);
    if (!Number.isInteger(seat) || !Array.isArray(list)) continue;
    out.set(
      seat,
      new Set(
        list.filter(
          (p): p is number =>
            typeof p === 'number' &&
            Number.isInteger(p) &&
            p >= 1 &&
            p <= MAX_PAGE
        )
      )
    );
  }
  return out;
}

export interface KeptPageScope {
  uid: string;
  scanId: string;
  seats: ReadonlySet<number>;
  keySheetSeat: unknown;
}

function parseKeptPage(raw: unknown, scope: KeptPageScope): KeptPage | null {
  if (!isRecord(raw)) return null;
  const { seat, page, storagePath } = raw;
  if (typeof seat !== 'number' || !Number.isInteger(seat)) return null;
  if (typeof page !== 'number' || !Number.isInteger(page)) return null;
  if (page < 1 || page > MAX_PAGE) return null;
  if (!scope.seats.has(seat) || seat === scope.keySheetSeat) return null;
  const mimeType = raw.mimeType ?? 'image/webp';
  if (!(CROP_MIMES as readonly unknown[]).includes(mimeType)) return null;
  if (storagePath !== paperPageStoragePath(scope.uid, scope.scanId, seat, page))
    return null;
  return { seat, page, storagePath, mimeType: mimeType as CropMime };
}

export function selectKeptPages(
  raw: readonly unknown[],
  scope: KeptPageScope
): { bySeat: Map<number, KeptPage[]>; dropped: number } {
  const bySeat = new Map<number, KeptPage[]>();
  const seen = new Set<string>();
  let dropped = Math.max(0, raw.length - MAX_KEPT_PAGES_PER_CALL);
  for (const entry of raw.slice(0, MAX_KEPT_PAGES_PER_CALL)) {
    const page = parseKeptPage(entry, scope);
    const key = page ? `${page.seat}:${page.page}` : '';
    if (!page || seen.has(key)) {
      dropped += 1;
      continue;
    }
    seen.add(key);
    bySeat.set(page.seat, [...(bySeat.get(page.seat) ?? []), page]);
  }
  for (const list of bySeat.values()) list.sort((a, b) => a.page - b.page);
  return { bySeat, dropped };
}

interface BatchDoc {
  quizId?: unknown;
  seats?: Record<string, { rosterId?: unknown; studentId?: unknown }>;
  spareSeats?: unknown;
  keySheetSeat?: unknown;
  keySheetSeats?: unknown;
  layoutVersion?: unknown;
  pageMaps?: unknown;
  versions?: unknown;
  seatVersions?: unknown;
  printedGroup?: unknown;
}

export function printedLevelOf(batch: {
  printedGroup?: unknown;
}): ServedModificationLevel | null {
  return isRecord(batch.printedGroup)
    ? modificationLevelOf(batch.printedGroup)
    : null;
}

interface SeatVersion {
  servedQuestionIds: string[];
  swaps: Record<string, string>;
}

function seatVersion(batch: BatchDoc, seat: number): SeatVersion | null {
  if (!Array.isArray(batch.versions)) return null;
  const at = isRecord(batch.seatVersions)
    ? batch.seatVersions[String(seat)]
    : undefined;
  const raw: unknown = batch.versions[typeof at === 'number' ? at : 0];
  if (!isRecord(raw) || !Array.isArray(raw.servedQuestionIds)) return null;
  const swaps: Record<string, string> = {};
  if (isRecord(raw.swaps)) {
    for (const [from, to] of Object.entries(raw.swaps)) {
      if (typeof to === 'string') swaps[from] = to;
    }
  }
  return {
    servedQuestionIds: raw.servedQuestionIds.filter(
      (id: unknown): id is string => typeof id === 'string'
    ),
    swaps,
  };
}

export function overrideSubset(
  assignment: Record<string, unknown>,
  studentUid: string,
  sessionQuestionIds: ReadonlySet<string>
): string[] | null {
  const overrides = assignment.overridesByStudentUid;
  if (!isRecord(overrides)) return null;
  const own = overrides[studentUid];
  if (!isRecord(own) || !Array.isArray(own.questionIds)) return null;
  const ids = own.questionIds.filter(
    (id: unknown): id is string =>
      typeof id === 'string' && sessionQuestionIds.has(id)
  );
  return ids.length > 0 ? ids : null;
}

function seatMapIndex(
  index: BatchMapIndex,
  version: SeatVersion | null
): BatchMapIndex {
  if (!version || Object.keys(version.swaps).length === 0) return index;
  const swap = (id: string) => version.swaps[id] ?? id;
  return {
    mc: new Set([...index.mc].map(swap)),
    written: new Map(
      [...index.written].map(([id, pages]) => [swap(id), pages] as const)
    ),
    boxes: new Map(
      [...index.boxes].map(([id, boxes]) => [swap(id), boxes] as const)
    ),
    image: new Set([...index.image].map(swap)),
    scored: new Map(
      [...index.scored].map(([id, rows]) => [swap(id), rows] as const)
    ),
    blanks: new Map([...index.blanks].map(([id, n]) => [swap(id), n] as const)),
    rubric: new Map(
      [...index.rubric].map(([id, pages]) => [swap(id), pages] as const)
    ),
  };
}

type RubricPrint = Map<number, Map<string, Set<string>>>;

const printedOutOf = (row: Record<string, unknown>, points: number): boolean =>
  typeof row.points === 'number'
    ? row.points === points
    : Number.isInteger(points) &&
      points < 9 &&
      row.tens === 0 &&
      row.ones === points + 1;

function printedTotalOf(
  rows: readonly Record<string, unknown>[],
  points: number,
  sharedByVersions: boolean
): number | null {
  if (rows.every((row) => printedOutOf(row, points))) return points;
  const total = rows[0]?.points;
  return !sharedByVersions &&
    typeof total === 'number' &&
    total > 0 &&
    rows.every((row) => row.points === total)
    ? total
    : null;
}

function versionedQuestionIds(batch: BatchDoc): Set<string> {
  const versions: unknown[] = Array.isArray(batch.versions)
    ? batch.versions
    : [];
  return new Set(
    versions.flatMap((v) =>
      isRecord(v) && isRecord(v.swaps)
        ? Object.entries(v.swaps).flatMap(([from, to]) =>
            typeof to === 'string' ? [from, to] : []
          )
        : []
    )
  );
}

interface BatchMapIndex {
  mc: Set<string>;
  written: Map<string, number[]>;
  boxes: Map<string, Map<number, PaperRectMm>>;
  image: Set<string>;
  scored: Map<string, Record<string, unknown>[]>;
  blanks: Map<string, number>;
  rubric: Map<string, RubricPrint>;
}

function landscapePageNumbers(pageMaps: unknown): Set<number> {
  const out = new Set<number>();
  if (!Array.isArray(pageMaps)) return out;
  for (const map of pageMaps as Partial<PaperPageMap>[]) {
    if (map?.orientation === 'landscape' && typeof map.page === 'number')
      out.add(map.page);
  }
  return out;
}

function indexPageMaps(pageMaps: unknown): BatchMapIndex {
  const index: BatchMapIndex = {
    mc: new Set(),
    written: new Map(),
    boxes: new Map(),
    image: new Set(),
    scored: new Map(),
    blanks: new Map(),
    rubric: new Map(),
  };
  if (!Array.isArray(pageMaps)) return index;
  for (const map of pageMaps as Partial<PaperPageMap>[]) {
    if (!isRecord(map) || !Array.isArray(map.items)) continue;
    for (const item of map.items) {
      if (!isRecord(item) || typeof item.questionId !== 'string') continue;
      if (item.kind === 'mc') index.mc.add(item.questionId);
      else if (item.kind === 'written' && typeof map.page === 'number') {
        index.written.set(item.questionId, [
          ...(index.written.get(item.questionId) ?? []),
          map.page,
        ]);
        if (isRecord(item.boxMm)) {
          const boxes =
            index.boxes.get(item.questionId) ?? new Map<number, PaperRectMm>();
          boxes.set(map.page, item.boxMm);
          index.boxes.set(item.questionId, boxes);
        }
        if (item.style === 'image') index.image.add(item.questionId);
        if (isRecord(item.score))
          index.scored.set(item.questionId, [
            ...(index.scored.get(item.questionId) ?? []),
            item.score,
          ]);
        const blanks = cleanBlanks(item.blanks);
        if (blanks) index.blanks.set(item.questionId, blanks);
      } else if (
        item.kind === 'rubric' &&
        typeof map.page === 'number' &&
        Array.isArray(item.criteria)
      ) {
        const pages: RubricPrint =
          index.rubric.get(item.questionId) ??
          new Map<number, Map<string, Set<string>>>();
        const criteria = pages.get(map.page) ?? new Map<string, Set<string>>();
        for (const c of item.criteria as unknown[]) {
          if (!isRecord(c) || typeof c.criterionId !== 'string') continue;
          const levels = criteria.get(c.criterionId) ?? new Set<string>();
          for (const l of Array.isArray(c.levels) ? c.levels : []) {
            if (isRecord(l) && typeof l.levelId === 'string')
              levels.add(l.levelId);
          }
          criteria.set(c.criterionId, levels);
        }
        pages.set(map.page, criteria);
        index.rubric.set(item.questionId, pages);
      }
    }
  }
  return index;
}

const seatRoster = (batch: BatchDoc, seat: number): string | null => {
  const entry = batch.seats?.[String(seat)];
  return entry && typeof entry.rosterId === 'string' ? entry.rosterId : null;
};

const isSpare = (batch: BatchDoc, seat: number): boolean =>
  Array.isArray(batch.spareSeats) && batch.spareSeats.includes(seat);

const canonicalPinKey = (sheet: ImportPaperSheet): string =>
  `pin-${encodeResponseKeySegment(sheet.classPeriod)}-${quizPinKeySegment(sheet.pin)}`;

export async function handleImportPaperResponses(
  db: admin.firestore.Firestore,
  caller: ImportPaperCaller | null,
  raw: unknown,
  now: number,
  transcriptionGranted: () => Promise<boolean> = () => Promise.resolve(true),
  keptPagesGranted: () => Promise<boolean> = () => Promise.resolve(false)
): Promise<ImportPaperResponsesResult> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.studentRole || caller.anonymous)
    throw new HttpsError('permission-denied', 'Teacher account required.');
  const input = parseImportPaperResponsesInput(raw);

  await assertPaperSheetsEnabled(db);

  const userRef = db.collection('users').doc(caller.uid);
  const [assignmentSnap, sessionSnap, batchSnap] = await Promise.all([
    userRef.collection('quiz_assignments').doc(input.assignmentId).get(),
    db.collection('quiz_sessions').doc(input.assignmentId).get(),
    userRef.collection('paper_batches').doc(input.batchId).get(),
  ]);
  if (!assignmentSnap.exists || !sessionSnap.exists)
    throw new HttpsError('not-found', 'Assignment not found.');
  if (!batchSnap.exists)
    throw new HttpsError('not-found', 'Paper batch not found.');
  const session = await withQuizSessionContent(
    sessionSnap.ref,
    sessionSnap.data() ?? {}
  );
  if (session.teacherUid !== caller.uid)
    throw new HttpsError('permission-denied', 'Not the owner of this session.');
  const batch = (batchSnap.data() ?? {}) as BatchDoc;
  const batchV2 = batch.layoutVersion === 2;
  const printedLevel = printedLevelOf(batch);
  if (batchV2 && input.layoutVersion !== 2)
    throw new HttpsError(
      'failed-precondition',
      'Refresh Spartboard to import this batch.'
    );
  if (!batchV2 && input.layoutVersion === 2)
    invalid('This batch was not printed with a page map.');
  const assignment = assignmentSnap.data() ?? {};
  if (batch.quizId !== assignment.quizId)
    throw new HttpsError(
      'failed-precondition',
      'This batch was printed for a different quiz.'
    );
  const hybrid =
    assignment.writtenOnPaper === true &&
    assignment.paperBatchId === input.batchId;

  const publicQuestions: unknown[] = Array.isArray(session.publicQuestions)
    ? session.publicQuestions
    : [];
  const questionIds = new Set(
    publicQuestions
      .map((q: unknown) => (isRecord(q) ? q.id : undefined))
      .filter((id: unknown): id is string => typeof id === 'string')
  );
  const pointsById = new Map<string, number>();
  for (const q of publicQuestions) {
    if (isRecord(q) && typeof q.id === 'string')
      pointsById.set(
        q.id,
        typeof q.points === 'number' && Number.isFinite(q.points) ? q.points : 1
      );
  }
  const mapIndex = batchV2 ? indexPageMaps(batch.pageMaps) : null;
  const landscapePages = landscapePageNumbers(batch.pageMaps);

  const versionedIds = versionedQuestionIds(batch);
  const versionBySeat = new Map<number, SeatVersion>();
  for (const sheet of input.sheets) {
    if (
      batch.keySheetSeat === sheet.seat ||
      (Array.isArray(batch.keySheetSeats) &&
        batch.keySheetSeats.includes(sheet.seat))
    )
      invalid(`Seat ${sheet.seat} is the answer key, not a student.`);
    const version = seatVersion(batch, sheet.seat);
    if (version) {
      if (!version.servedQuestionIds.every((id) => questionIds.has(id)))
        invalid('A sheet references a question not in this session.');
      versionBySeat.set(sheet.seat, version);
    }
    const seatIndex = mapIndex ? seatMapIndex(mapIndex, version) : null;
    const printedRoster = seatRoster(batch, sheet.seat);
    if (printedRoster === null && !isSpare(batch, sheet.seat))
      invalid(`Seat ${sheet.seat} was not printed in this batch.`);
    if (printedRoster !== null && printedRoster !== sheet.rosterId)
      invalid(`Seat ${sheet.seat} belongs to a different roster.`);
    for (const a of sheet.answers) {
      if (!questionIds.has(a.questionId))
        invalid('A sheet references a question not in this session.');
      if (seatIndex && !seatIndex.mc.has(a.questionId))
        invalid('A bubble answer is not a bubble row on this batch.');
    }
    for (const box of sheet.written ?? []) {
      if (!questionIds.has(box.questionId))
        invalid('A sheet references a question not in this session.');
      if (!seatIndex?.written.get(box.questionId)?.includes(box.page))
        invalid('A written answer is not a box on that page of this batch.');
      if (seatIndex?.image.has(box.questionId)) box.noTranscript = true;
      if (box.score !== undefined) {
        const rows = seatIndex?.scored.get(box.questionId);
        if (!rows) invalid('A score is not a score row on this batch.');
        const points = pointsById.get(box.questionId) ?? 1;
        const printed = printedTotalOf(
          rows,
          points,
          versionedIds.has(box.questionId)
        );
        if (box.score > (printed ?? points)) delete box.score;
        else if (printed !== null) box.printedTotal = printed;
      }
      const blanks = seatIndex?.blanks.get(box.questionId);
      if (blanks) box.blanks = blanks;
      const cropSize = writtenCropPixelSize([
        ...(seatIndex?.boxes.get(box.questionId)?.values() ?? []),
      ]);
      if (cropSize) box.cropSize = cropSize;
    }
    for (const rubric of sheet.rubrics ?? []) {
      if (!questionIds.has(rubric.questionId))
        invalid('A sheet references a question not in this session.');
      const printed = seatIndex?.rubric
        .get(rubric.questionId)
        ?.get(rubric.page);
      if (!printed)
        invalid('A rubric is not a rubric page on that page of this batch.');
      for (const l of rubric.levels) {
        if (!printed.get(l.criterionId)?.has(l.levelId))
          invalid('A rubric level is not printed on that rubric page.');
      }
      rubric.printedCriteria = [...printed.keys()];
    }
  }

  const spareRosterIds = [
    ...new Set(
      input.sheets
        .filter((s) => seatRoster(batch, s.seat) === null)
        .map((s) => s.rosterId)
    ),
  ];
  const rosterSnaps = await mapLimited(spareRosterIds, READ_CONCURRENCY, (id) =>
    userRef.collection('rosters').doc(id).get()
  );
  rosterSnaps.forEach((snap, i) => {
    if (!snap.exists) invalid(`Roster ${spareRosterIds[i]} not found.`);
  });

  const indexSnaps = await mapLimited(input.sheets, READ_CONCURRENCY, (sheet) =>
    userRef
      .collection('rosters')
      .doc(sheet.rosterId)
      .collection('pin_index')
      .doc(pinIndexKey(sheet.classPeriod, sheet.pin))
      .get()
  );

  const responses = db
    .collection('quiz_sessions')
    .doc(input.assignmentId)
    .collection('responses');
  const legacyPinKeys = await mapLimited(
    input.sheets,
    READ_CONCURRENCY,
    async (sheet) => {
      const raw = `pin-${encodeResponseKeySegment(sheet.classPeriod)}-${encodeResponseKeySegment(sheet.pin)}`;
      if (raw === canonicalPinKey(sheet)) return null;
      return (await responses.doc(raw).get()).exists ? raw : null;
    }
  );
  const resolved = input.sheets.map((sheet, i) => {
    const entry = indexSnaps[i].exists ? (indexSnaps[i].data() ?? {}) : {};
    const pseudonym =
      typeof entry.pseudonym === 'string' && entry.pseudonym
        ? entry.pseudonym
        : null;
    const classId =
      pseudonym && typeof entry.classId === 'string' && entry.classId
        ? entry.classId
        : null;
    const responseKey = pseudonym ?? legacyPinKeys[i] ?? canonicalPinKey(sheet);
    return {
      sheet,
      responseKey,
      studentUid: pseudonym ?? responseKey,
      classId,
    };
  });

  const seatByKey = new Map<string, number>();
  for (const r of resolved) {
    const other = seatByKey.get(r.responseKey);
    if (other !== undefined)
      invalid(
        `Seats ${other} and ${r.sheet.seat} resolve to the same student.`
      );
    seatByKey.set(r.responseKey, r.sheet.seat);
  }

  const keptPagesOn = !!input.pages && (await keptPagesGranted());
  const keptPages =
    keptPagesOn && input.pages && input.scanId
      ? selectKeptPages(input.pages, {
          uid: caller.uid,
          scanId: input.scanId,
          seats: new Set(input.sheets.map((s) => s.seat)),
          keySheetSeat: batch.keySheetSeat,
        })
      : null;
  if (keptPages && input.scanId && keptPages.bySeat.size > 0) {
    await userRef
      .collection(PAPER_PAGE_SCANS)
      .doc(input.scanId)
      .set(
        {
          seats: Object.fromEntries(
            resolved
              .filter((r) => keptPages.bySeat.has(r.sheet.seat))
              .map((r) => [
                String(r.sheet.seat),
                { sessionId: input.assignmentId, responseKey: r.responseKey },
              ])
          ),
          updatedAt: now,
        },
        { merge: true }
      );
  }

  const inkPages = resolved.flatMap(({ sheet }) =>
    [
      ...new Set(
        (sheet.written ?? [])
          .filter((b) => b.state === 'ink' && !b.noTranscript)
          .map((b) => b.page)
      ),
    ]
      .sort((a, b) => a - b)
      .map((page) => `${sheet.seat}:${page}`)
  );
  const allowedPages = new Set<string>();
  const transcribe = inkPages.length > 0 && (await transcriptionGranted());
  if (transcribe) {
    const isAdmin = caller.email ? await isLiveAdmin(db, caller.email) : false;
    const quota = await readPaperHandwritingQuota(db, {
      uid: caller.uid,
      email: caller.email,
      isAdmin,
      nowMs: now,
    });
    const { allowed } = splitPagesByQuota(quota, inkPages.length);
    inkPages.slice(0, allowed).forEach((key) => allowedPages.add(key));
  }

  const questionById = new Map<string, Record<string, unknown>>();
  for (const q of publicQuestions) {
    if (isRecord(q) && typeof q.id === 'string') questionById.set(q.id, q);
  }

  const jobs = userRef.collection(PAPER_TRANSCRIPTION_JOBS);
  const outcomes = await mapLimited(resolved, SEAT_TX_CONCURRENCY, (r) =>
    db.runTransaction((tx) =>
      importSeat(tx, {
        ref: responses.doc(r.responseKey),
        gradeRef: quizGradeRef(
          db.collection('quiz_sessions').doc(input.assignmentId),
          r.responseKey
        ),
        classVisibility: session.scoreVisibility,
        printedLevel,
        jobs,
        resolved: r,
        batchId: input.batchId,
        sessionId: input.assignmentId,
        uid: caller.uid,
        scanId: input.scanId ?? null,
        allowedPages,
        servedQuestionIds:
          versionBySeat.get(r.sheet.seat)?.servedQuestionIds ??
          overrideSubset(assignment, r.studentUid, questionIds),
        hybrid,
        transcribe,
        pointsById,
        rubrics: studentRubrics(
          r.sheet.rubrics ?? [],
          questionById,
          assignment,
          r.studentUid,
          printedLevel
        ),
        keptPages: keptPages
          ? (keptPages.bySeat.get(r.sheet.seat) ?? [])
          : null,
        coveredPages: input.coveredPages
          ? (input.coveredPages.get(r.sheet.seat) ?? new Set<number>())
          : null,
        landscapePages,
        now,
      })
    )
  );

  const written: number[] = [];
  const collisions: ImportPaperCollision[] = [];
  const keptWritten: PaperWrittenImportResult['keptWritten'] = [];
  const keptScores: NonNullable<PaperWrittenImportResult['keptScores']> = [];
  const keptRubrics: NonNullable<PaperWrittenImportResult['keptRubrics']> = [];
  const skippedRubrics: NonNullable<
    PaperWrittenImportResult['skippedRubrics']
  > = [];
  let jobsCreated = 0;
  let pagesQueued = 0;
  let pagesOverQuota = 0;
  let pagesRecorded = 0;
  let anyWritten = false;
  for (const o of outcomes) {
    if (o.collision) {
      collisions.push(o.collision);
      continue;
    }
    written.push(o.seat);
    keptWritten.push(
      ...o.kept.map((questionId) => ({ seat: o.seat, questionId }))
    );
    keptScores.push(...o.keptScores.map((k) => ({ seat: o.seat, ...k })));
    keptRubrics.push(...o.keptRubrics.map((k) => ({ seat: o.seat, ...k })));
    skippedRubrics.push(
      ...o.skippedRubrics.map((k) => ({ seat: o.seat, ...k }))
    );
    jobsCreated += o.jobs;
    pagesQueued += o.queued;
    pagesOverQuota += o.overQuota;
    pagesRecorded += o.pagesRecorded;
    anyWritten ||= o.hasWritten;
  }
  if (written.length > 0) {
    const scanned = hybrid
      ? (
          await responses
            .where('paperWrittenBatchId', '==', input.batchId)
            .count()
            .get()
        ).data().count
      : null;
    await userRef
      .collection('quiz_assignments')
      .doc(input.assignmentId)
      .set(
        {
          ...(hybrid ? {} : { hasPaperResponses: true }),
          ...(anyWritten ? { hasPaperWritten: true } : {}),
          ...(scanned !== null ? { paperWrittenScanned: scanned } : {}),
        },
        { merge: true }
      );
  }

  const kept = keptPagesOn
    ? {
        keptPages: {
          recorded: pagesRecorded,
          dropped: keptPages?.dropped ?? input.pages?.length ?? 0,
        },
      }
    : {};
  if (input.layoutVersion !== 2) return { written, collisions, ...kept };
  return {
    written,
    collisions,
    ...kept,
    keptWritten,
    ...(keptScores.length > 0 ? { keptScores } : {}),
    ...(keptRubrics.length > 0 ? { keptRubrics } : {}),
    ...(skippedRubrics.length > 0 ? { skippedRubrics } : {}),
    jobsCreated,
    pagesQueued,
    pagesOverQuota,
  };
}

interface SeatContext {
  ref: admin.firestore.DocumentReference;
  gradeRef: admin.firestore.DocumentReference;
  classVisibility: unknown;
  printedLevel?: ServedModificationLevel | null;
  jobs: admin.firestore.CollectionReference;
  resolved: {
    sheet: ImportPaperSheet;
    responseKey: string;
    studentUid: string;
    classId: string | null;
  };
  batchId: string;
  sessionId: string;
  uid: string;
  scanId: string | null;
  allowedPages: ReadonlySet<string>;
  servedQuestionIds: string[] | null;
  hybrid: boolean;
  transcribe: boolean;
  pointsById: ReadonlyMap<string, number>;
  rubrics: Map<string, StudentRubric | null>;
  keptPages: KeptPage[] | null;
  coveredPages: ReadonlySet<number> | null;
  landscapePages: ReadonlySet<number>;
  now: number;
}

interface SeatOutcome {
  seat: number;
  collision: ImportPaperCollision | null;
  kept: string[];
  keptScores: { questionId: string; score: number; reason?: 'scaled' }[];
  keptRubrics: { questionId: string }[];
  skippedRubrics: { questionId: string; criterionId: string }[];
  jobs: number;
  queued: number;
  overQuota: number;
  hasWritten: boolean;
  pagesRecorded: number;
}

type AnswerEntry = Record<string, unknown> & { questionId?: unknown };

const DEVICE_ATTEMPT_FIELDS = [
  'unlocked',
  'unlockedAt',
  'autoSubmitted',
  'tabSwitchWarnings',
  'tabExits',
  'inputSignals',
  'dictated',
  'resultsTabWarnings',
  'resultsLockedOut',
  'resultsLockedOutAt',
  'servedQuestionIds',
  'handRaisedAt',
  'stimulusPlays',
  'stimulusErrors',
  'preSyncVersion',
  'supportRun',
] as const;

function hybridResponseFields(
  ctx: SeatContext,
  existing: admin.firestore.DocumentData | null,
  answers: AnswerEntry[]
): Record<string, unknown> {
  const { sheet, studentUid, classId } = ctx.resolved;
  const paper = {
    answers,
    paperWrittenBatchId: ctx.batchId,
    paperWrittenSeat: sheet.seat,
  };
  if (existing) return paper;
  return {
    studentUid,
    pin: sheet.pin,
    ...(sheet.classPeriod ? { classPeriod: sheet.classPeriod } : {}),
    ...(classId ? { classId } : {}),
    joinedAt: ctx.now,
    status: 'joined',
    score: null,
    submittedAt: null,
    completedAttempts: 0,
    preSyncVersion: 0,
    ...paper,
  };
}

const keepsArchiveEntry = (entry: Record<string, unknown>): boolean =>
  typeof entry.driveFileId === 'string' ||
  typeof entry.orphanedDriveFileId === 'string' ||
  entry.archiveStatus === 'deleting' ||
  entry.archiveStatus === 'deleted' ||
  entry.archiveStatus === 'delete-failed';

async function keptPageFields(
  existing: admin.firestore.DocumentData | null,
  pages: readonly KeptPage[],
  scanId: string | null,
  covered: ReadonlySet<number> | null = null,
  landscape: ReadonlySet<number> = new Set()
): Promise<Record<string, unknown>> {
  const prior: Record<string, unknown>[] = Array.isArray(existing?.paperPages)
    ? (existing.paperPages as unknown[]).filter(isRecord)
    : [];
  if (prior.length === 0 && (pages.length === 0 || !scanId)) return {};
  const fresh = scanId
    ? pages.map((p) => ({
        id: paperPageArtifactId(scanId, p.page),
        slot: 'primary',
        kind: 'paper-page',
        storagePath: p.storagePath,
        mimeType: p.mimeType,
        uploadState: 'uploaded',
        ...(landscape.has(p.page) ? LANDSCAPE_KEPT_PAGE_PIXEL_SIZE : {}),
      }))
    : [];
  const replaced = new Set([...(covered ?? []), ...pages.map((p) => p.page)]);
  const kept = covered
    ? prior.filter((a) => {
        const n = typeof a.id === 'string' ? paperPageNumberOf(a.id) : null;
        return n !== null && !replaced.has(n);
      })
    : [];
  const pageOf = (a: Record<string, unknown>) =>
    (typeof a.id === 'string' ? paperPageNumberOf(a.id) : null) ?? 0;
  const next = [...kept, ...fresh].sort((a, b) => pageOf(a) - pageOf(b));
  const nextIds = new Set(next.map((a) => a.id));
  const archive: Record<string, Record<string, unknown>> = {};
  if (isRecord(existing?.artifactArchive)) {
    for (const [id, entry] of Object.entries(existing.artifactArchive)) {
      if (isRecord(entry)) archive[id] = entry;
    }
  }
  const cleared: string[] = [];
  for (const a of prior) {
    if (typeof a.id !== 'string' || nextIds.has(a.id)) continue;
    const entry = archive[a.id];
    if (!entry || keepsArchiveEntry(entry)) continue;
    delete archive[a.id];
    cleared.push(a.id);
  }
  const deleteField = admin.firestore.FieldValue.delete();
  const { computeHasStuckArchive } = cleared.length
    ? await import('./quizMediaArchive')
    : { computeHasStuckArchive: null };
  return {
    paperPages: next.length > 0 ? next : deleteField,
    ...(computeHasStuckArchive
      ? {
          artifactArchive: Object.fromEntries(
            cleared.map((id) => [id, deleteField])
          ),
          hasStuckArchive: computeHasStuckArchive(archive),
        }
      : {}),
  };
}

export interface StudentRubric {
  criteria: { id: string; levels: Map<string, number> }[];
  toScore: ToScore;
}

function toStudentRubric(raw: unknown): StudentRubric | null {
  if (!isRecord(raw) || !Array.isArray(raw.criteria)) return null;
  const criteria: StudentRubric['criteria'] = [];
  for (const c of raw.criteria as unknown[]) {
    if (!isRecord(c) || typeof c.id !== 'string' || !Array.isArray(c.levels))
      continue;
    const levels = new Map<string, number>();
    for (const l of c.levels as unknown[]) {
      if (
        isRecord(l) &&
        typeof l.id === 'string' &&
        typeof l.points === 'number' &&
        Number.isFinite(l.points) &&
        l.points >= 0
      )
        levels.set(l.id, l.points);
    }
    criteria.push({ id: c.id, levels });
  }
  return criteria.length > 0
    ? { criteria, toScore: (n) => rubricScoreToScoreOf(raw, n) }
    : null;
}

export function studentRubrics(
  rubrics: readonly ParsedRubric[],
  questionById: ReadonlyMap<string, Record<string, unknown>>,
  assignment: Record<string, unknown>,
  studentUid: string,
  printedLevel: ServedModificationLevel | null = null
): Map<string, StudentRubric | null> {
  const out = new Map<string, StudentRubric | null>();
  const overrides = isRecord(assignment.overridesByStudentUid)
    ? assignment.overridesByStudentUid[studentUid]
    : undefined;
  const own = isRecord(overrides) ? overrides : null;
  const byQuestion = isRecord(own?.rubricOverrideByQuestion)
    ? own.rubricOverrideByQuestion
    : {};
  for (const { questionId } of rubrics) {
    if (out.has(questionId)) continue;
    const question = questionById.get(questionId);
    const override = byQuestion[questionId];
    const base = question?.rubricSnapshot;
    const level = printedLevel ?? modificationLevelOf(own);
    const modified =
      level !== 0 && question
        ? modifiedPartsFor(question as LevelledQuestion, level).rubricSnapshot
        : undefined;
    const rubric =
      override === 'points'
        ? null
        : override !== undefined
          ? override
          : isRecord(base) && isRecord(modified)
            ? modified
            : base;
    out.set(questionId, toStudentRubric(rubric));
  }
  return out;
}

function applyRubricPages(
  pages: readonly ParsedRubric[],
  grading: Record<string, unknown>,
  paperGrades: Record<string, Record<string, unknown>>,
  ctx: SeatContext,
  outcome: SeatOutcome,
  scanId: string
): void {
  const byQuestion = new Map<string, ParsedRubric[]>();
  for (const p of pages)
    byQuestion.set(p.questionId, [...(byQuestion.get(p.questionId) ?? []), p]);
  for (const [questionId, entries] of byQuestion) {
    const stored = grading[questionId];
    const prev = paperGrades[questionId] ?? (isRecord(stored) ? stored : null);
    const prevPaper = readPaperRubric(prev?.paperRubric);
    if (prevPaper?.scanId === scanId) continue;
    const rubric = ctx.rubrics.get(questionId) ?? null;
    const bubbled = new Map<string, string>();
    for (const e of entries) {
      for (const l of e.levels) {
        if (
          rubric?.criteria
            .find((c) => c.id === l.criterionId)
            ?.levels.has(l.levelId)
        )
          bubbled.set(l.criterionId, l.levelId);
        else
          outcome.skippedRubrics.push({
            questionId,
            criterionId: l.criterionId,
          });
      }
    }
    if (!rubric || bubbled.size === 0) continue;
    const covered = new Set(entries.flatMap((e) => e.printedCriteria ?? []));
    for (const l of prevPaper?.levels ?? []) {
      if (covered.has(l.criterionId) || bubbled.has(l.criterionId)) continue;
      const known = rubric.criteria
        .find((c) => c.id === l.criterionId)
        ?.levels.has(l.levelId);
      if (known) bubbled.set(l.criterionId, l.levelId);
    }
    const levels: RubricLevelPick[] = rubric.criteria
      .filter((c) => bubbled.has(c.id))
      .map((c) => ({
        criterionId: c.id,
        levelId: bubbled.get(c.id) as string,
      }));
    const paperRubric = { scanId, levels };
    const maxPoints = ctx.pointsById.get(questionId) ?? 1;
    const overridden =
      prev !== null &&
      (prevPaper === null
        ? prev.rubricScores !== undefined ||
          !isImportOnlyGrade(prev, maxPoints, rubric.toScore)
        : !paperOwnsRubric(prev, prevPaper.levels, maxPoints, rubric.toScore));
    if (overridden) {
      paperGrades[questionId] = { ...prev, paperRubric };
      if (!rubricScoresMatch(prev.rubricScores, levels))
        outcome.keptRubrics.push({ questionId });
      continue;
    }
    const rubricScores = levels.map((l) => ({
      ...l,
      points: rubric.criteria
        .find((c) => c.id === l.criterionId)
        ?.levels.get(l.levelId) as number,
    }));
    const base = { ...(prev ?? {}) };
    delete base.paperScore;
    delete base.pointsMax;
    delete base.scaledFrom;
    paperGrades[questionId] = {
      ...base,
      rubricScores,
      pointsAwarded: rubricTotal(rubricScores, maxPoints, rubric.toScore),
      gradedBy: ctx.uid,
      gradedAt: ctx.now,
      paperRubric,
    };
  }
}

async function importSeat(
  tx: admin.firestore.Transaction,
  ctx: SeatContext
): Promise<SeatOutcome> {
  const { sheet, responseKey, studentUid, classId } = ctx.resolved;
  const outcome: SeatOutcome = {
    seat: sheet.seat,
    collision: null,
    kept: [],
    keptScores: [],
    keptRubrics: [],
    skippedRubrics: [],
    jobs: 0,
    queued: 0,
    overQuota: 0,
    hasWritten: (sheet.written ?? []).length > 0,
    pagesRecorded: 0,
  };
  const snap = await tx.get(ctx.ref);
  const existing = snap.exists ? (snap.data() ?? {}) : null;
  if (
    !ctx.hybrid &&
    existing &&
    existing.paperBatchId !== ctx.batchId &&
    !sheet.replaceExisting
  ) {
    outcome.collision = {
      seat: sheet.seat,
      responseKey,
      fromOtherBatch: typeof existing.paperBatchId === 'string',
      existingSubmittedAt:
        typeof existing.submittedAt === 'number' ? existing.submittedAt : null,
    };
    return outcome;
  }

  const revivedIds = revivedPickIds(existing);
  const prior: AnswerEntry[] = (
    Array.isArray(existing?.answers)
      ? (existing.answers as unknown[]).filter(isRecord)
      : []
  ).map((e) =>
    typeof e.questionId === 'string' && revivedIds.has(e.questionId)
      ? { ...e, unresponded: 'passed' }
      : e
  );
  const grading = isRecord(existing?.grading) ? existing.grading : {};
  const paperGrades: Record<string, Record<string, unknown>> = {};
  const written = sheet.written ?? [];
  const privateRef = (questionId: string) =>
    ctx.ref.collection(PAPER_PRIVATE_SUBCOLLECTION).doc(questionId);
  const privateSnaps =
    written.length > 0
      ? await tx.getAll(...written.map((b) => privateRef(b.questionId)))
      : [];

  const replaced = new Set<string>(sheet.answers.map((a) => a.questionId));
  const fresh: AnswerEntry[] = sheet.answers.map((a) => ({
    questionId: a.questionId,
    answer: a.unresponded ? '' : a.answer,
    answeredAt: ctx.now,
    status: 'submitted',
    ...(a.unresponded ? { unresponded: a.unresponded } : {}),
  }));
  const privateWrites: Array<{
    questionId: string;
    data: object;
    merge: boolean;
  }> = [];
  const jobBoxes = new Map<number, PaperTranscriptionJob['boxes']>();
  const inkPages = new Set<number>();
  const scanId = ctx.scanId;
  written.forEach((box, i) => {
    if (!scanId) return;
    const priorEntries = prior.filter((e) => e.questionId === box.questionId);
    if (priorEntries.some((e) => e.paperScanId === scanId)) return;
    const privateData = privateSnaps[i]?.exists ? privateSnaps[i].data() : null;
    const grade = grading[box.questionId];
    const graded =
      grade != null &&
      !isImportOnlyGrade(
        grade,
        ctx.pointsById.get(box.questionId) ?? 1,
        ctx.rubrics.get(box.questionId)?.toScore
      );
    const edited = typeof privateData?.editedAt === 'number';
    if (box.score !== undefined) {
      const max = ctx.pointsById.get(box.questionId) ?? 1;
      const bubbled =
        box.printedTotal !== undefined
          ? { points: box.score, max: box.printedTotal }
          : null;
      const score =
        bubbled && bubbled.max !== max ? scalePoints(bubbled, max) : box.score;
      const paperScore = {
        scanId,
        score,
        ...(bubbled ? { max, bubbled } : {}),
      };
      const prev = isRecord(grade) ? grade : null;
      const prevPaper = isRecord(prev?.paperScore) ? prev.paperScore : null;
      const overridden =
        prev !== null &&
        (prevPaper === null || prev.pointsAwarded !== prevPaper.score);
      const scaledFrom = isRecord(prev?.scaledFrom) ? prev.scaledFrom : null;
      const setByHand =
        overridden &&
        !(prevPaper && scaledFrom && scaledFrom.points === prevPaper.score);
      const keptScore = {
        questionId: box.questionId,
        score,
        ...(setByHand ? {} : { reason: 'scaled' as const }),
      };
      if (!bubbled && (typeof prevPaper?.max === 'number' || scaledFrom)) {
        outcome.keptScores.push(keptScore);
      } else if (!overridden) {
        const base = { ...(prev ?? {}) };
        delete base.pointsMax;
        delete base.scaledFrom;
        paperGrades[box.questionId] = {
          ...base,
          pointsAwarded: score,
          ...(bubbled ? { pointsMax: max } : {}),
          ...(bubbled && bubbled.max !== max && score > 0
            ? { scaledFrom: bubbled }
            : {}),
          gradedBy: ctx.uid,
          gradedAt: ctx.now,
          paperScore,
        };
      } else {
        paperGrades[box.questionId] = { ...prev, paperScore };
        if (prev.pointsAwarded !== score) outcome.keptScores.push(keptScore);
      }
    }
    if (graded || edited) {
      outcome.kept.push(box.questionId);
      if (privateData)
        privateWrites.push({
          questionId: box.questionId,
          data: {
            newerScan: {
              scanId,
              page: box.page,
              state: box.state,
              seat: sheet.seat,
              ...(box.blanks ? { blanks: box.blanks } : {}),
              ...(box.cropSize ? { cropSize: box.cropSize } : {}),
            },
            updatedAt: ctx.now,
          },
          merge: true,
        });
      return;
    }
    const storagePath = paperCropStoragePath(
      ctx.uid,
      scanId,
      sheet.seat,
      box.questionId
    );
    replaced.add(box.questionId);
    fresh.push({
      questionId: box.questionId,
      answer: '',
      answeredAt: ctx.now,
      status: 'submitted',
      paperScanId: scanId,
      paperTranscript: box.noTranscript
        ? 'image'
        : box.state === 'blank'
          ? 'blank'
          : 'pending',
      artifacts: [
        {
          id: `hw_${scanId}_${box.questionId}`,
          slot: 'primary',
          kind: 'handwriting',
          storagePath,
          mimeType: box.mimeType,
          uploadState: 'uploaded',
          ...box.cropSize,
        },
      ],
    });
    const privateDoc: PaperPrivateAnswer = {
      scanId,
      seat: sheet.seat,
      status: box.noTranscript
        ? 'image'
        : box.state === 'blank'
          ? 'blank'
          : 'pending',
      ...(box.noTranscript ? { noTranscript: true as const } : {}),
      attempts: 0,
      charged: false,
      updatedAt: ctx.now,
    };
    privateWrites.push({
      questionId: box.questionId,
      data: privateDoc,
      merge: false,
    });
    const boxes = jobBoxes.get(box.page) ?? [];
    boxes.push({
      questionId: box.questionId,
      storagePath,
      ...(box.blanks ? { blanks: box.blanks } : {}),
    });
    jobBoxes.set(box.page, boxes);
    if (box.state === 'ink' && !box.noTranscript) inkPages.add(box.page);
  });

  if (scanId)
    applyRubricPages(
      sheet.rubrics ?? [],
      grading,
      paperGrades,
      ctx,
      outcome,
      scanId
    );

  const answers = [
    ...prior.filter(
      (e) => typeof e.questionId !== 'string' || !replaced.has(e.questionId)
    ),
    ...fresh,
  ];
  const pageFields = await keptPageFields(
    existing,
    ctx.keptPages ?? [],
    ctx.keptPages ? scanId : null,
    ctx.coveredPages,
    ctx.landscapePages
  );
  outcome.pagesRecorded = ctx.keptPages?.length ?? 0;
  const gradeFields =
    Object.keys(paperGrades).length > 0
      ? { grading: { ...grading, ...paperGrades } }
      : {};
  const heldRun = finalizedSupportRun(existing?.supportRun, ctx.now);
  const responsePatch: Record<string, unknown> = ctx.hybrid
    ? {
        ...hybridResponseFields(ctx, existing, answers),
        ...pageFields,
        ...gradeFields,
        countedChoices: admin.firestore.FieldValue.delete(),
      }
    : {
        ...pageFields,
        ...gradeFields,
        countedChoices: admin.firestore.FieldValue.delete(),
        studentUid,
        pin: sheet.pin,
        ...(sheet.classPeriod ? { classPeriod: sheet.classPeriod } : {}),
        ...(classId ? { classId } : {}),
        joinedAt:
          typeof existing?.joinedAt === 'number' ? existing.joinedAt : ctx.now,
        submittedAt: ctx.now,
        ...(heldRun
          ? {
              supportRun: {
                ...heldRun,
                pausedAt: admin.firestore.FieldValue.delete(),
              },
            }
          : {}),
        status: 'completed',
        score: null,
        answers,
        completedAttempts: 1,
        paperBatchId: ctx.batchId,
        paperSeat: sheet.seat,
        modificationLevel:
          ctx.printedLevel ?? admin.firestore.FieldValue.delete(),
        lastWriteAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(existing && existing.paperBatchId !== ctx.batchId
          ? Object.fromEntries(
              DEVICE_ATTEMPT_FIELDS.map((f) => [
                f,
                admin.firestore.FieldValue.delete(),
              ])
            )
          : {}),
        paperWrittenBatchId: admin.firestore.FieldValue.delete(),
        paperWrittenSeat: admin.firestore.FieldValue.delete(),
        ...(ctx.servedQuestionIds
          ? { servedQuestionIds: ctx.servedQuestionIds }
          : {}),
      };
  tx.set(
    ctx.ref,
    {
      ...responsePatch,
      scoreClearedBy: admin.firestore.FieldValue.delete(),
    },
    { merge: true }
  );
  if (!ctx.hybrid || !existing || Object.keys(gradeFields).length > 0)
    tx.set(
      ctx.gradeRef,
      quizGradeDoc(
        { ...(existing ?? {}), ...responsePatch },
        ctx.classVisibility,
        ctx.now
      )
    );
  for (const w of privateWrites) {
    if (w.merge) tx.set(privateRef(w.questionId), w.data, { merge: true });
    else tx.set(privateRef(w.questionId), w.data);
  }
  for (const [page, boxes] of [...jobBoxes].sort((a, b) => a[0] - b[0])) {
    if (!scanId) break;
    const job: PaperTranscriptionJob = {
      sessionId: ctx.sessionId,
      responseKey,
      scanId,
      page,
      boxes,
      status: 'queued',
      attempt: 0,
      charged: false,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    tx.create(
      ctx.jobs.doc(paperTranscriptionJobId(scanId, sheet.seat, page, 0)),
      job
    );
    outcome.jobs += 1;
    if (!inkPages.has(page) || !ctx.transcribe) continue;
    if (ctx.allowedPages.has(`${sheet.seat}:${page}`)) outcome.queued += 1;
    else outcome.overQuota += 1;
  }
  return outcome;
}

export interface PublishPaperResultsResult {
  pointersWritten: number;
  unlinked: number;
  unplaced: number;
  noPinRecord?: PaperNoPinRecord[];
  foreign?: number;
}

export interface PaperNoPinRecord {
  studentUid: string;
  classId: string;
  pin: string;
  classPeriod: string;
}

const PIN_INDEX_IN_LIMIT = 30;

async function knownPseudonymClasses(
  userRef: admin.firestore.DocumentReference,
  uids: string[]
): Promise<{ classes: Set<string>; students: Set<string> }> {
  const known = { classes: new Set<string>(), students: new Set<string>() };
  if (uids.length === 0) return known;
  const rosters = await userRef.collection('rosters').select().get();
  const chunks: string[][] = [];
  for (let i = 0; i < uids.length; i += PIN_INDEX_IN_LIMIT)
    chunks.push(uids.slice(i, i + PIN_INDEX_IN_LIMIT));
  const queries = rosters.docs.flatMap((roster) =>
    chunks.map((chunk) => ({ roster, chunk }))
  );
  const snaps = await mapLimited(
    queries,
    READ_CONCURRENCY,
    ({ roster, chunk }) =>
      roster.ref.collection('pin_index').where('pseudonym', 'in', chunk).get()
  );
  for (const snap of snaps) {
    for (const d of snap.docs) {
      const e = d.data() ?? {};
      if (typeof e.pseudonym !== 'string') continue;
      known.students.add(e.pseudonym);
      if (typeof e.classId === 'string')
        known.classes.add(`${e.pseudonym}\u0000${e.classId}`);
    }
  }
  return known;
}

export async function handlePublishPaperResults(
  db: admin.firestore.Firestore,
  caller: ImportPaperCaller | null,
  raw: unknown,
  now: number
): Promise<PublishPaperResultsResult> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.studentRole || caller.anonymous)
    throw new HttpsError('permission-denied', 'Teacher account required.');
  const data = isRecord(raw) ? raw : {};
  const assignmentId = parseId(data.assignmentId, 'assignmentId');

  await assertPaperSheetsEnabled(db);

  const userRef = db.collection('users').doc(caller.uid);
  const [assignmentSnap, sessionSnap] = await Promise.all([
    userRef.collection('quiz_assignments').doc(assignmentId).get(),
    db.collection('quiz_sessions').doc(assignmentId).get(),
  ]);
  if (!assignmentSnap.exists || !sessionSnap.exists)
    throw new HttpsError('not-found', 'Assignment not found.');
  const session = sessionSnap.data() ?? {};
  if (session.teacherUid !== caller.uid)
    throw new HttpsError('permission-denied', 'Not the owner of this session.');
  const recordKeyClaim = await assertPointerKeyUnclaimed(
    db,
    caller.uid,
    assignmentId,
    sessionSnap
  );

  const responses = await db
    .collection('quiz_sessions')
    .doc(assignmentId)
    .collection('responses')
    .where('paperBatchId', '>', '')
    .get();
  const linked: PaperNoPinRecord[] = [];
  let unlinked = 0;
  let unplaced = 0;
  for (const d of responses.docs) {
    const r = d.data() ?? {};
    const uid = typeof r.studentUid === 'string' ? r.studentUid : '';
    const classId = typeof r.classId === 'string' ? r.classId : '';
    if (!uid || uid.startsWith('pin-')) {
      unlinked += 1;
      continue;
    }
    if (!classId) {
      unplaced += 1;
      continue;
    }
    linked.push({
      studentUid: uid,
      classId,
      pin: typeof r.pin === 'string' ? r.pin : '',
      classPeriod: typeof r.classPeriod === 'string' ? r.classPeriod : '',
    });
  }

  const known = await knownPseudonymClasses(userRef, [
    ...new Set(linked.map((t) => t.studentUid)),
  ]);
  const noPinRecord: PaperNoPinRecord[] = [];
  const verified = linked.filter((t) => {
    if (known.classes.has(`${t.studentUid}\u0000${t.classId}`)) return true;
    unplaced += 1;
    if (!known.students.has(t.studentUid)) noPinRecord.push(t);
    return false;
  });

  const pointerRef = (uid: string) =>
    db
      .collection('student_assignments')
      .doc(uid)
      .collection('items')
      .doc(assignmentId);
  const existing = await mapLimited(verified, READ_CONCURRENCY, (t) =>
    pointerRef(t.studentUid).get()
  );

  let writes = db.batch();
  let pending = 0;
  const classIds = Array.isArray(session.classIds) ? session.classIds : [];
  if (session.status === 'paused' && classIds.length === 0) {
    writes.set(
      db.collection('quiz_sessions').doc(assignmentId),
      {
        status: 'ended',
        endedAt: now,
        autoProgressAt: null,
        revealedAnswers: admin.firestore.FieldValue.delete(),
      },
      { merge: true }
    );
    writes.set(
      userRef.collection('quiz_assignments').doc(assignmentId),
      { status: 'inactive', updatedAt: now, closedAt: now },
      { merge: true }
    );
    pending += 2;
  }
  let pointersWritten = 0;
  let foreign = 0;
  for (let i = 0; i < verified.length; i += 1) {
    const { studentUid: uid, classId } = verified[i];
    const prior = existing[i].exists ? (existing[i].data() ?? {}) : null;
    if (prior && (prior.teacherUid !== caller.uid || prior.kind !== 'quiz')) {
      foreign += 1;
      continue;
    }
    writes.set(
      pointerRef(uid),
      {
        kind: 'quiz',
        sessionId: assignmentId,
        teacherUid: caller.uid,
        classId,
        createdAt: typeof prior?.createdAt === 'number' ? prior.createdAt : now,
        updatedAt: now,
      },
      { merge: true }
    );
    pending += 1;
    pointersWritten += 1;
    if (pending >= WRITE_CHUNK) {
      await writes.commit();
      writes = db.batch();
      pending = 0;
    }
  }
  if (pending > 0) await writes.commit();
  if (recordKeyClaim) await recordKeyClaim();

  return {
    pointersWritten,
    unlinked,
    unplaced,
    ...(noPinRecord.length > 0 ? { noPinRecord } : {}),
    ...(foreign > 0 ? { foreign } : {}),
  };
}

export const publishPaperResultsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const caller: ImportPaperCaller | null = request.auth
      ? {
          uid: request.auth.uid,
          studentRole: request.auth.token.studentRole === true,
          anonymous:
            request.auth.token.firebase?.sign_in_provider === 'anonymous',
        }
      : null;
    return handlePublishPaperResults(
      admin.firestore(),
      caller,
      request.data,
      Date.now()
    );
  }
);

export const importPaperResponsesV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (request.auth) {
      const { assertAiTeacherCaller } = await import('./aiCallerGate');
      await assertAiTeacherCaller(admin.firestore(), request.auth.token);
    }
    const caller: ImportPaperCaller | null = request.auth
      ? {
          uid: request.auth.uid,
          studentRole: request.auth.token.studentRole === true,
          anonymous:
            request.auth.token.firebase?.sign_in_provider === 'anonymous',
          email:
            request.auth.token.email_verified === true &&
            typeof request.auth.token.email === 'string'
              ? request.auth.token.email.toLowerCase()
              : null,
        }
      : null;
    return handleImportPaperResponses(
      admin.firestore(),
      caller,
      request.data,
      Date.now(),
      async () => {
        if (!caller) return false;
        const { isGlobalFeatureGranted } = await import('./featureGrant');
        return isGlobalFeatureGranted(
          admin.firestore(),
          PAPER_HANDWRITING_AI_FEATURE,
          caller.email ?? null,
          caller.uid
        );
      },
      async () => {
        if (!caller) return false;
        const { isGlobalFeatureGranted } = await import('./featureGrant');
        return isGlobalFeatureGranted(
          admin.firestore(),
          PAPER_KEPT_PAGES_FEATURE,
          caller.email ?? null,
          caller.uid
        );
      }
    );
  }
);
