export type PaperGrid = 1 | 2 | 'questions';

export type PaperRowGroup = 'all' | 'match' | 'order' | 'blank';

export interface PaperPointMm {
  x: number;
  y: number;
}

export interface PaperRectMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PaperPageItem =
  | {
      kind: 'mc';
      questionId: string;
      sheetRow: number;
      label: string;
      originMm: PaperPointMm;
      choices?: number;
      group?: PaperRowGroup;
      part?: number;
      across?: true;
      wrap?: number;
      headTopMm?: number;
      stemMm?: number;
      sectionTopMm?: number;
    }
  | {
      kind: 'written';
      questionId: string;
      label: string;
      headerMm: PaperRectMm;
      boxMm: PaperRectMm;
      lines: number;
      style?: PaperBoxStyle;
      blanks?: number;
      continued?: true;
      sectionTopMm?: number;
      score?: PaperScoreRow;
    }
  | {
      kind: 'rubric';
      questionId: string;
      label: string;
      tableMm: PaperRectMm;
      headerMm: number;
      criteriaColMm: number;
      textPt: number;
      criteria: PaperRubricCriterionItem[];
      continued?: true;
    };

export interface PaperRubricCriterionItem {
  criterionId: string;
  rowMm: PaperRectMm;
  levels: {
    levelId: string;
    points: number;
    cellMm?: PaperRectMm;
    centerMm: PaperPointMm;
  }[];
}

export interface PaperScoreRow {
  originMm: PaperPointMm;
  tens: number;
  ones: number;
  wrap?: number;
  points?: number;
}

export interface PaperPageMap {
  page: number;
  grid: PaperGrid;
  items: PaperPageItem[];
  prompt?: string;
  orientation?: 'landscape';
}

export type PaperBoxSize = 'S' | 'M' | 'L' | 'full' | PaperBoxPages | number;
export type PaperBoxPages = 'pages-2' | 'pages-3' | 'pages-4';
export type PaperBoxStyle =
  'lines' | 'blank' | 'graph' | 'coordinate' | 'image';
export type PaperPrivateStatus =
  'pending' | 'done' | 'failed' | 'blank' | 'over-quota' | 'image';

export interface PaperPrivateAnswer {
  scanId: string;
  seat?: number;
  status: PaperPrivateStatus;
  rawTranscript?: string;
  uncertainSpans?: { start: number; end: number }[];
  illegibleCount?: number;
  attempts: number;
  lastError?: string;
  charged: boolean;
  editedBy?: string;
  editedAt?: number;
  newerScan?: {
    scanId: string;
    page: number;
    state: 'ink' | 'blank';
    seat?: number;
    blanks?: number;
    cropSize?: { width: number; height: number };
  };
  noTranscript?: true;
  updatedAt: number;
}

export type PaperTranscriptionJobStatus =
  'queued' | 'running' | 'done' | 'failed' | 'over-quota' | 'superseded';

export interface PaperTranscriptionJob {
  sessionId: string;
  responseKey: string;
  scanId: string;
  page: number;
  boxes: { questionId: string; storagePath: string; blanks?: number }[];
  status: PaperTranscriptionJobStatus;
  attempt: number;
  leaseUntil?: number;
  charged: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PaperWrittenPayloadBox {
  questionId: string;
  page: number;
  state: 'ink' | 'blank';
  storagePath: string;
  score?: number;
}

export interface PaperRubricPayload {
  questionId: string;
  page: number;
  levels: { criterionId: string; levelId: string }[];
}

export interface PaperWrittenImportResult {
  keptWritten: { seat: number; questionId: string }[];
  keptScores?: {
    seat: number;
    questionId: string;
    score: number;
    reason?: 'scaled';
  }[];
  keptRubrics?: { seat: number; questionId: string }[];
  skippedRubrics?: { seat: number; questionId: string; criterionId: string }[];
  jobsCreated: number;
  pagesQueued: number;
  pagesOverQuota: number;
}

export type PaperPageUnavailableReason =
  'no-page' | 'missing' | 'archiving' | 'deleted' | 'failed' | 'too-large';

export type GetPaperPageResponse =
  | {
      status: 'ready';
      mimeType: 'image/webp' | 'image/png';
      data: string;
      source: 'storage' | 'drive';
    }
  | { status: 'not-available'; reason: PaperPageUnavailableReason };

export const PAPER_HANDWRITTEN_FEATURE = 'paper-handwritten-responses';
export const PAPER_KEPT_PAGES_FEATURE = 'paper-kept-pages';
export const PAPER_SCORE_BUBBLES_FEATURE = 'paper-score-bubbles';
export const PAPER_RUBRIC_PAGES_FEATURE = 'paper-rubric-pages';
export const PAPER_COPY_BUBBLES_FEATURE = 'paper-teammate-copy-bubbles';
export const PAPER_PAGES_STUDENT_VIEW_FEATURE = 'paper-pages-student-view';
export const PAPER_PAGE_PREFIX = 'paper_pages';
export const PAPER_PAGE_SCANS = 'paper_page_scans';
export const PAPER_HANDWRITING_AI_FEATURE = 'paper-handwriting-ai';
export const PAPER_HANDWRITTEN_DEFAULT_DAILY_LIMIT = 300;
export const PAPER_WRITTEN_CROP_PREFIX = 'paper_written_crops';
export const PAPER_TRANSCRIPTION_JOBS = 'paper_transcription_jobs';
export const PAPER_PRIVATE_SUBCOLLECTION = 'paperPrivate';

export function serverSeat(...candidates: unknown[]): number | null {
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isInteger(c) && c >= 1) return c;
  }
  return null;
}

export function paperCropStoragePath(
  uid: string,
  scanId: string,
  seat: number,
  questionId: string
): string {
  return `${PAPER_WRITTEN_CROP_PREFIX}/${uid}/${scanId}/${seat}/${questionId}.webp`;
}

export function paperPageStoragePath(
  uid: string,
  scanId: string,
  seat: number,
  page: number
): string {
  return `${PAPER_PAGE_PREFIX}/${uid}/${scanId}/${seat}/${page}.webp`;
}

export function paperPageArtifactId(scanId: string, page: number): string {
  return `pg_${scanId}_${page}`;
}

export function paperPageNumberOf(artifactId: string): number | null {
  const m = /^pg_[A-Za-z0-9-]{1,64}_(\d{1,2})$/.exec(artifactId);
  return m ? Number(m[1]) : null;
}

export function paperTranscriptionJobId(
  scanId: string,
  seat: number,
  page: number,
  attempt: number
): string {
  return `${scanId}_${seat}_${page}_${attempt}`;
}

export const MAX_FIB_BLANKS = 50;

export function cleanBlanks(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1)
    return undefined;
  return Math.min(raw, MAX_FIB_BLANKS);
}

const PRINTED_SCAN_DPI = 150;
const WRITTEN_CROP_MARGIN_MM = 2;
const LANDSCAPE_PAGE_MM = { w: 279.4, h: 215.9 };

const scanPixels = (mm: number) =>
  Math.max(1, Math.round((mm * PRINTED_SCAN_DPI) / 25.4));

export function writtenCropPixelSize(
  boxes: readonly PaperRectMm[]
): { width: number; height: number } | undefined {
  if (boxes.length === 0) return undefined;
  const margin = WRITTEN_CROP_MARGIN_MM * 2;
  const width = Math.max(...boxes.map((b) => scanPixels(b.w + margin)));
  const height = boxes.reduce((sum, b) => sum + scanPixels(b.h + margin), 0);
  return Number.isFinite(width + height) ? { width, height } : undefined;
}

export const LANDSCAPE_KEPT_PAGE_PIXEL_SIZE = {
  width: scanPixels(LANDSCAPE_PAGE_MM.w),
  height: scanPixels(LANDSCAPE_PAGE_MM.h),
};
