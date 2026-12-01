import type {
  PaperBoxPages,
  PaperBoxSize,
  PaperBoxStyle,
  PaperSheetStimulus,
  QuizQuestion,
  QuizStimulus,
  PaperPrivateAnswer,
  PaperPrivateStatus,
  PaperTranscriptState,
  QuizResponse,
  QuizResponseAnswer,
  ResponseArtifact,
  WrittenReturnMode,
} from '@/types';

/** Contracts for handwritten paper answers; see docs/plans/shipped/QUIZ_PAPER_HANDWRITTEN_RESPONSES.md §3. */
export const PAPER_HANDWRITTEN_FEATURE = 'paper-handwritten-responses';
/** Off: inked boxes import as `image` and teachers grade the crop. */
export const PAPER_HANDWRITING_AI_FEATURE = 'paper-handwriting-ai';

/** Written lines ruled in each named box size; a line is one 8 mm grid row. L is kept for quizzes saved before custom sizes. */
export const PAPER_BOX_LINES: Readonly<
  Record<Exclude<PaperBoxSize, 'full' | PaperBoxPages | number>, number>
> = {
  S: 3,
  M: 8,
  L: 12,
};
/** Lines on a Full box, which takes a page of its own. */
export const PAPER_FULL_PAGE_LINES = 24;
export const PAPER_WRITTEN_LINE_MM = 8;
/** Rough handwriting density used to size a box from `maxWords`. */
export const PAPER_WORDS_PER_LINE = 10;
export const DEFAULT_PAPER_BOX_SIZE: PaperBoxSize = 'M';
/** Custom line counts a teacher can pick; a full page is 24. */
export const PAPER_CUSTOM_MIN_LINES = 1;
export const PAPER_CUSTOM_MAX_LINES = PAPER_FULL_PAGE_LINES;

/** Pages a teacher can transcribe per day unless an admin sets another limit. */
export const PAPER_HANDWRITTEN_DEFAULT_DAILY_LIMIT = 300;
export const PAPER_WRITTEN_CROP_PREFIX = 'paper_written_crops';
export const PAPER_WRITTEN_CROP_MIME = 'image/webp';
export const PAPER_KEPT_PAGES_FEATURE = 'paper-kept-pages';
export const PAPER_IMAGE_MARKUP_FEATURE = 'paper-image-markup';
export const PAPER_PAGE_PREFIX = 'paper_pages';
export const PAPER_PAGE_CALLABLE = 'getPaperPageV1';
/** Kept pages are stored straightened at this resolution, so a pixel is `mm * 150 / 25.4` (K16). */
export const PAPER_KEPT_PAGE_DPI = 150;
export const DEFAULT_WRITTEN_RETURN_MODE: WrittenReturnMode = 'handwriting';

/** Lets a written answer run past one page. */
export const PAPER_MULTI_PAGE_FEATURE = 'paper-multi-page-answers';
export const PAPER_PRINT_PREVIEW_FEATURE = 'paper-print-preview';
/** Score bubbles under written boxes (QUIZ_PAPER_SCORE_BUBBLES.md). */
export const PAPER_SCORE_BUBBLES_FEATURE = 'paper-score-bubbles';
/** Rubric pages with level bubbles at the end of each sheet (QUIZ_PAPER_RUBRIC_PAGES.md). */
export const PAPER_RUBRIC_PAGES_FEATURE = 'paper-rubric-pages';
/** Prints one student's paper copy from the live monitor's row menu. */
export const PAPER_STUDENT_COPY_FEATURE = 'paper-student-copy';
/** Most whole pages one written answer can take. */
export const PAPER_MAX_BOX_PAGES = 4;

const BOX_PAGES: Readonly<Record<PaperBoxPages, number>> = {
  'pages-2': 2,
  'pages-3': 3,
  'pages-4': 4,
};

const isBoxPages = (value: unknown): value is PaperBoxPages =>
  typeof value === 'string' && value in BOX_PAGES;

/** Lines in a box, or on each page of a page-sized one. */
export function paperBoxLines(size: PaperBoxSize): number {
  if (typeof size === 'number') return size;
  if (size === 'full' || isBoxPages(size)) return PAPER_FULL_PAGE_LINES;
  return PAPER_BOX_LINES[size];
}

/** Whole pages a box takes; 0 for a box that shares its page. */
export function paperBoxPages(size: PaperBoxSize): number {
  if (isBoxPages(size)) return BOX_PAGES[size];
  return paperBoxLines(size) >= PAPER_FULL_PAGE_LINES ? 1 : 0;
}

/** The box size for `pages` whole pages, from 1 to `PAPER_MAX_BOX_PAGES`. */
export function paperBoxSizeForPages(pages: number): PaperBoxSize {
  const n = Math.max(1, Math.min(PAPER_MAX_BOX_PAGES, Math.round(pages)));
  return n === 1 ? 'full' : (`pages-${n}` as PaperBoxPages);
}

/** Orders sizes by room to write: lines first, then whole pages. */
export function paperBoxRoom(size: PaperBoxSize): number {
  const pages = paperBoxPages(size);
  return pages > 1 ? pages * PAPER_FULL_PAGE_LINES : paperBoxLines(size);
}

/** A Full box, or a custom one as tall as a page, takes a page of its own. */
export function isFullPageBox(size: PaperBoxSize): boolean {
  return paperBoxPages(size) > 0;
}

/** Smallest box that fits `maxWords` at about ten words a line; M when no limit is set. */
export function defaultPaperBoxSize(maxWords?: number): PaperBoxSize {
  if (!maxWords || !Number.isFinite(maxWords) || maxWords <= 0) {
    return DEFAULT_PAPER_BOX_SIZE;
  }
  const lines = Math.ceil(maxWords / PAPER_WORDS_PER_LINE);
  if (lines <= PAPER_BOX_LINES.S) return 'S';
  if (lines <= PAPER_BOX_LINES.M) return 'M';
  if (lines <= PAPER_BOX_LINES.L) return 'L';
  return 'full';
}

/** The box a free-response question prints with: its saved size, else one sized from its word limit. */
export function paperBoxSizeOf(
  question: Pick<QuizQuestion, 'paperBoxSize' | 'maxWords'>
): PaperBoxSize {
  return isPaperBoxSize(question.paperBoxSize)
    ? question.paperBoxSize
    : defaultPaperBoxSize(question.maxWords);
}

/** Questions with the print dialog's box sizes applied; untouched when there are none. */
export function withPaperBoxSizes<T extends { questions: QuizQuestion[] }>(
  holder: T,
  sizes: Readonly<Record<string, PaperBoxSize>>
): T {
  if (Object.keys(sizes).length === 0) return holder;
  return {
    ...holder,
    questions: holder.questions.map((q) =>
      sizes[q.id] ? { ...q, paperBoxSize: sizes[q.id] } : q
    ),
  };
}

export function isPaperBoxStyle(value: unknown): value is PaperBoxStyle {
  return (
    value === 'lines' ||
    value === 'blank' ||
    value === 'graph' ||
    value === 'coordinate' ||
    value === 'image'
  );
}

/** What a free-response box prints inside it; lines unless a valid style is saved. */
export function paperBoxStyleOf(
  question: Pick<QuizQuestion, 'paperBoxStyle' | 'paperBoxImage'>
): PaperBoxStyle {
  if (!isPaperBoxStyle(question.paperBoxStyle)) return 'lines';
  // An image box with no image left to print falls back to lines.
  if (question.paperBoxStyle === 'image' && !hasPaperBoxImage(question))
    return 'lines';
  return question.paperBoxStyle;
}

/** The question carries an image an `'image'` box can print. */
export function hasPaperBoxImage(
  question: Pick<QuizQuestion, 'paperBoxImage'>
): boolean {
  const img = question.paperBoxImage;
  return (
    !!img &&
    img.source === 'image' &&
    (!!img.driveFileId || !!img.url) &&
    !!img.id
  );
}

/** A box style picked in the print dialog; an image style carries its image. */
export interface PaperBoxStylePick {
  style: PaperBoxStyle;
  image?: PaperSheetStimulus;
}

/** Questions with the print dialog's box styles applied; lines drops the key, and only an image box keeps an image. */
export function withPaperBoxStyles<T extends { questions: QuizQuestion[] }>(
  holder: T,
  styles: Readonly<Record<string, PaperBoxStylePick>>
): T {
  if (Object.keys(styles).length === 0) return holder;
  return {
    ...holder,
    questions: holder.questions.map((q) => {
      const pick = styles[q.id];
      if (!pick) return q;
      const { paperBoxStyle: _style, paperBoxImage: _image, ...rest } = q;
      return {
        ...rest,
        ...(pick.style !== 'lines' ? { paperBoxStyle: pick.style } : {}),
        ...(pick.style === 'image' && pick.image
          ? { paperBoxImage: pick.image }
          : {}),
      };
    }),
  };
}

/** Box sizes and styles that differ from what each question already prints with, on the quiz's own questions. */
export function changedPaperBoxSetup(
  questions: readonly QuizQuestion[],
  sizes: Readonly<Record<string, PaperBoxSize>>,
  styles: Readonly<Record<string, PaperBoxStylePick>>
): {
  boxSizes: Record<string, PaperBoxSize>;
  boxStyles: Record<string, PaperBoxStylePick>;
} {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return {
    boxSizes: Object.fromEntries(
      Object.entries(sizes).filter(([id, size]) => {
        const q = byId.get(id);
        return !!q && paperBoxRoom(paperBoxSizeOf(q)) !== paperBoxRoom(size);
      })
    ),
    boxStyles: Object.fromEntries(
      Object.entries(styles).filter(([id, pick]) => {
        const q = byId.get(id);
        return (
          !!q &&
          (paperBoxStyleOf(q) !== pick.style ||
            (pick.style === 'image' && q.paperBoxImage?.id !== pick.image?.id))
        );
      })
    ),
  };
}

/** The quiz's own images, as a custom image box prints them. */
export function paperBoxImageChoices(
  stimuli: readonly QuizStimulus[]
): PaperSheetStimulus[] {
  return stimuli.flatMap((s) =>
    s.type === 'image' && (s.driveFileId || s.url)
      ? [
          {
            id: s.id,
            label: s.label,
            source: 'image' as const,
            ...(s.driveFileId ? { driveFileId: s.driveFileId } : {}),
            ...(s.url ? { url: s.url } : {}),
          },
        ]
      : []
  );
}

export function isPaperBoxSize(value: unknown): value is PaperBoxSize {
  if (typeof value === 'number') {
    return (
      Number.isInteger(value) &&
      value >= PAPER_CUSTOM_MIN_LINES &&
      value <= PAPER_CUSTOM_MAX_LINES
    );
  }
  return (
    value === 'S' ||
    value === 'M' ||
    value === 'L' ||
    value === 'full' ||
    isBoxPages(value)
  );
}

/** `paper_written_crops/{uid}/{scanId}/{seat}/{questionId}.webp` */
export function paperCropStoragePath(
  uid: string,
  scanId: string,
  seat: number,
  questionId: string
): string {
  return `${PAPER_WRITTEN_CROP_PREFIX}/${uid}/${scanId}/${seat}/${questionId}.webp`;
}

/** `paper_pages/{uid}/{scanId}/{seat}/{page}.webp` (PNG fallback keeps the name, as crops do). */
export function paperPageStoragePath(
  uid: string,
  scanId: string,
  seat: number,
  page: number
): string {
  return `${PAPER_PAGE_PREFIX}/${uid}/${scanId}/${seat}/${page}.webp`;
}

/** Artifact id of a kept page on its response: `pg_{scanId}_{page}`. */
export function paperPageArtifactId(scanId: string, page: number): string {
  return `pg_${scanId}_${page}`;
}

/** Client mirror of `PaperKeptPagePayload` (functions/src/paperWrittenTypes.ts). */
export interface PaperKeptPagePayload {
  seat: number;
  /** Printed sheet page number, as read from the page's marker. */
  page: number;
  storagePath: string;
  /** The uploaded page's type; absent means WebP. */
  mimeType?: 'image/webp' | 'image/png';
}

/** Request field `importPaperResponsesV1` accepts beside `sheets`; absent imports as before kept pages. */
export interface PaperKeptPagesRequestField {
  pages?: PaperKeptPagePayload[];
  /** Page numbers each seat's sheet covered, by seat; pages not listed keep their earlier copy. */
  coveredPages?: Record<number, number[]>;
}

/** `getPaperPageV1` request: one kept page of one response, for the session teacher or the student it belongs to. */
export interface GetPaperPageRequest {
  sessionId: string;
  responseKey: string;
  page: number;
}

export type PaperPageUnavailableReason =
  'no-page' | 'missing' | 'archiving' | 'deleted' | 'failed' | 'too-large';

export type GetPaperPageResponse =
  | {
      status: 'ready';
      mimeType: 'image/webp' | 'image/png';
      /** Base64 image bytes. */
      data: string;
      source: 'storage' | 'drive';
    }
  | { status: 'not-available'; reason: PaperPageUnavailableReason };

export type GetPaperPageCall = (
  req: GetPaperPageRequest
) => Promise<GetPaperPageResponse>;

/** Sheet page number from a kept page's id; null when it is not one. */
export function paperPageNumberOf(artifactId: string): number | null {
  const m = /^pg_[A-Za-z0-9-]{1,64}_(\d{1,2})$/.exec(artifactId);
  return m ? Number(m[1]) : null;
}

/** The response's kept page for a sheet page, or null; `paperPages` holds only the latest scan's page per number. */
export function keptPageArtifact(
  response: Pick<QuizResponse, 'paperPages'>,
  page: number
): ResponseArtifact | null {
  return (
    (response.paperPages ?? []).find(
      (a) => a.kind === 'paper-page' && paperPageNumberOf(a.id) === page
    ) ?? null
  );
}

/** `{scanId}_{seat}_{page}_{attempt}`; a retry mints a new id so the create trigger fires. */
export function paperTranscriptionJobId(
  scanId: string,
  seat: number,
  page: number,
  attempt: number
): string {
  return `${scanId}_${seat}_${page}_${attempt}`;
}

/** Failures and quota stops read publicly as still pending. */
export function publicTranscriptState(
  status: PaperPrivateStatus
): PaperTranscriptState {
  if (status === 'done') return 'done';
  if (status === 'blank') return 'blank';
  if (status === 'image') return 'image';
  return 'pending';
}

const PRIVATE_TRANSITIONS: Readonly<
  Record<PaperPrivateStatus, readonly PaperPrivateStatus[]>
> = {
  pending: ['done', 'failed', 'over-quota', 'image'],
  failed: ['pending'],
  'over-quota': ['pending'],
  blank: ['pending'],
  done: [],
  image: [],
};

/** Allowed status moves within one scan; a new `scanId` replaces the doc outright. */
export function canTransitionPaperPrivate(
  from: PaperPrivateStatus,
  to: PaperPrivateStatus
): boolean {
  return PRIVATE_TRANSITIONS[from].includes(to);
}

/** An answer's `paperTranscript` for grading; on FIB it counts only on a server-imported scan of a paper response. */
export function gradingPaperTranscript(
  question: Pick<QuizQuestion, 'type'>,
  response:
    Pick<QuizResponse, 'paperBatchId' | 'paperWrittenBatchId'> | undefined,
  answer:
    Pick<QuizResponseAnswer, 'paperTranscript' | 'paperScanId'> | undefined
): PaperTranscriptState | undefined {
  const state = answer?.paperTranscript;
  if (question.type !== 'FIB') return state;
  return (response?.paperBatchId || response?.paperWrittenBatchId) &&
    typeof answer?.paperScanId === 'string'
    ? state
    : undefined;
}

/** A paper fill-in-the-blank box not read yet, so the teacher marks it from the picture. */
export function isPaperFibOwed(
  answer: Pick<QuizResponseAnswer, 'paperTranscript'>
): boolean {
  return (
    answer.paperTranscript === 'pending' || answer.paperTranscript === 'image'
  );
}

export function isPaperWrittenAnswer(
  answer: Pick<QuizResponseAnswer, 'paperTranscript' | 'artifacts'>
): boolean {
  return (
    answer.paperTranscript !== undefined ||
    (answer.artifacts ?? []).some((a) => a.kind === 'handwriting')
  );
}

/** A pending transcript, or a crop imported without one, is awaiting grade, never a 0. */
export function isPaperTranscriptPending(
  answer: Pick<QuizResponseAnswer, 'paperTranscript'>
): boolean {
  return (
    answer.paperTranscript === 'pending' || answer.paperTranscript === 'image'
  );
}

export function handwritingArtifact(
  answer: Pick<QuizResponseAnswer, 'artifacts'>
): ResponseArtifact | null {
  return (answer.artifacts ?? []).find((a) => a.kind === 'handwriting') ?? null;
}

export type PaperWrittenPlaceholder = 'transcribing' | 'blank';

export interface PaperWrittenView {
  /** Render the handwriting crop. */
  showCrop: boolean;
  crop: ResponseArtifact | null;
  /** The mode asks for handwriting but no crop exists. */
  cropUnavailable: boolean;
  /** Sanitized HTML to render as the typed answer; null renders none. */
  transcript: string | null;
  /** Shown in the typed-answer slot while no transcript can render. */
  placeholder: PaperWrittenPlaceholder | null;
}

/** What to render for one written answer in a given return mode. */
export function paperWrittenView(
  answer: Pick<QuizResponseAnswer, 'answer' | 'paperTranscript' | 'artifacts'>,
  privateDoc: Pick<PaperPrivateAnswer, 'status'> | null,
  mode: WrittenReturnMode
): PaperWrittenView {
  const crop = handwritingArtifact(answer);
  if (!isPaperWrittenAnswer(answer)) {
    return {
      showCrop: false,
      crop: null,
      cropUnavailable: false,
      transcript: answer.answer,
      placeholder: null,
    };
  }
  const state: PaperTranscriptState = privateDoc
    ? publicTranscriptState(privateDoc.status)
    : (answer.paperTranscript ?? 'pending');
  const wantsCrop = mode !== 'typed';
  const wantsText = mode !== 'handwriting';

  let transcript: string | null = null;
  let placeholder: PaperWrittenPlaceholder | null = null;
  if (wantsText) {
    if (state === 'pending') placeholder = 'transcribing';
    else if (state === 'blank') placeholder = 'blank';
    else transcript = answer.answer;
  }
  return {
    showCrop: wantsCrop && crop !== null,
    crop: wantsCrop ? crop : null,
    cropUnavailable: wantsCrop && crop === null,
    transcript,
    placeholder,
  };
}

/** A multi-blank stem with each blank lettered to match its write-in line: "___ (a)". */
export function letteredBlanks(text: string): string {
  const runs = (text ?? '').match(/_{2,}/g)?.length ?? 0;
  if (runs < 2) return text;
  let i = 0;
  return text.replace(
    /_{2,}/g,
    (run) => `${run} (${String.fromCharCode(97 + i++)})`
  );
}
