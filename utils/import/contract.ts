// Import shared contract (docs/plans/IMPORT.md); copied into functions/src/import/shared.gen.ts.

/** D29 preview flag gating Import, drop-to-import and the any-page Send. */
export const UNIVERSAL_IMPORT_FEATURE = 'universal-import';
/** Per-entry rollout flags, each ANDed with UNIVERSAL_IMPORT_FEATURE: the extension Send and a drop onto a board. */
export const IMPORT_SEND_FEATURE = 'import-extension-send';
export const IMPORT_DROP_FEATURE = 'import-board-drop';

/** The URL parameter a new SpartBoard tab opens with after a Send. */
export const IMPORT_INBOX_PARAM = 'importInbox';

/** The event the extension fires in an already-open SpartBoard tab after a Send; cancelled when heard. */
export const IMPORT_INBOX_EVENT = 'spartboard:import-inbox';

/** `users/{uid}/import_inbox/{id}`: server-written Sends; the owner reads, then deletes. */
export const IMPORT_INBOX_COLLECTION = 'import_inbox';
export const IMPORT_INBOX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const IMPORT_MAX_INBOX_ITEMS = 200;

/** D18 `import_reader_failures/{id}`: server-written, admins read. */
export const IMPORT_READER_FAILURES_COLLECTION = 'import_reader_failures';
export const IMPORT_READER_FAILURE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** D16 `admin_settings/{id}`: `{ patterns: string[], updatedAt, updatedBy }`; missing means the defaults. */
export const IMPORT_SEND_BLOCK_LIST_DOC = 'import_send_block_list';
export const IMPORT_MAX_BLOCK_PATTERNS = 200;
export const IMPORT_MAX_BLOCK_PATTERN_CHARS = 300;

/** D28: AI Conversions queued per import before the teacher has to continue. */
export const MAX_AI_CONVERSIONS_PER_IMPORT = 25;

// Send caps, checked by the server.
export const IMPORT_MAX_URL_CHARS = 2048;
export const IMPORT_MAX_TITLE_CHARS = 500;
export const IMPORT_MAX_BLOCKS = 2000;
export const IMPORT_MAX_BLOCK_CHARS = 20_000;
export const IMPORT_MAX_TEXT_CHARS = 400_000;
export const IMPORT_MAX_TABLE_ROWS = 500;
export const IMPORT_MAX_TABLE_CELLS = 20;
export const IMPORT_MAX_IMAGES = 200;
export const IMPORT_MAX_REASON_CHARS = 500;

/** Platform reader id: `generic` for the article read, else the reader's id (`schoology`, `google-forms`, ...). */
export const IMPORT_PLATFORM_ID = /^[a-z0-9-]{1,40}$/;
export const GENERIC_PLATFORM = 'generic';
export const GOOGLE_FORMS_PLATFORM = 'google-forms';

/** Everything Import can turn a Source into (D2). */
export type ImportTarget =
  | 'quiz'
  | 'questionBank'
  | 'flashcards'
  | 'notebook'
  | 'guidedLearning'
  | 'activityWall'
  | 'board'
  | 'videoActivity'
  | 'miniApp'
  | 'rubric'
  | 'poll'
  | 'embed'
  | 'pdf'
  | 'links'
  | 'sticker';

export const IMPORT_TARGETS: readonly ImportTarget[] = [
  'quiz',
  'questionBank',
  'flashcards',
  'notebook',
  'guidedLearning',
  'activityWall',
  'board',
  'videoActivity',
  'miniApp',
  'rubric',
  'poll',
  'embed',
  'pdf',
  'links',
  'sticker',
];

/** Plain text only, never HTML; a table's rows are maps because Firestore has no nested arrays. */
export type ImportBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph' | 'listItem' | 'quote'; text: string }
  | { type: 'table'; rows: { cells: string[] }[] };

/** Untrusted: any server fetch of `url` must go through the SSRF guards (`ssrfGuard.ts`). */
export interface ImportImage {
  url: string;
  alt?: string;
}

/** D18: the Platform reader that fell back to the generic read, and why. */
export interface ImportReaderFailure {
  platform: string;
  reason: string;
}

// D32 video lesson caps, checked by the server.
export const IMPORT_MAX_VIDEO_STOPS = 200;
export const IMPORT_MAX_VIDEO_CHOICES = 12;
export const IMPORT_MAX_VIDEO_TEXT_CHARS = 2000;
export const IMPORT_MAX_VIDEO_SECONDS = 24 * 60 * 60;
export const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** `correct` is false on every choice when the source didn't share its key. */
export interface ImportVideoChoice {
  text: string;
  correct: boolean;
}

/** One timed stop in a video lesson; plain text only, `time` in seconds of the whole video. */
export type ImportVideoStop = (
  | { kind: 'choice'; time: number; text: string; choices: ImportVideoChoice[] }
  | { kind: 'open' | 'note'; time: number; text: string }
) & {
  /** Untrusted https picture from the prompt; copied through `fetchImportImage`, never shown as is. */
  image?: string;
};

/** What a reader couldn't bring over, counted so the editor can say so (D32, D33). */
export const IMPORT_VIDEO_LEFT_OUT = [
  'question',
  'voiceover',
  'feedback',
  'choicePicture',
  'cut',
] as const;
export type ImportVideoLeftOut = (typeof IMPORT_VIDEO_LEFT_OUT)[number];

/** A YouTube video lesson a Platform reader found (D30-D33), trimmed to `start`/`end`. */
export interface ImportVideoLesson {
  youtubeId: string;
  start?: number;
  end?: number;
  stops: ImportVideoStop[];
  /** Counts above zero only; absent when everything came over. */
  leftOut?: Partial<Record<ImportVideoLeftOut, number>>;
}

// D38 card set caps, checked by the server; Flashcards clips further on review.
export const IMPORT_MAX_CARDS = 2000;
export const IMPORT_MAX_CARD_TEXT_CHARS = 2000;
/** A side's language as the source named it (`en`, `zh-CN`); the app maps it to a Flashcards language. */
export const IMPORT_CARD_LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,3}$/;

/** What a card reader couldn't bring over, counted so the review can say so (D38). */
export const IMPORT_CARDS_LEFT_OUT = ['picture', 'audio', 'diagram'] as const;
export type ImportCardsLeftOut = (typeof IMPORT_CARDS_LEFT_OUT)[number];

/** A term and definition set a Platform reader found (D38); plain text only. */
export interface ImportCardSet {
  cards: { term: string; definition: string }[];
  termLanguage?: string;
  definitionLanguage?: string;
  /** Counts above zero only; absent when everything came over. */
  leftOut?: Partial<Record<ImportCardsLeftOut, number>>;
}

// Google Forms caps, checked by the server.
export const IMPORT_MAX_FORM_ITEMS = 300;
export const IMPORT_MAX_FORM_OPTIONS = 60;
export const IMPORT_MAX_FORM_TEXT_CHARS = 5000;
/** A form's editor id (`/forms/d/<id>/edit`), which the Forms API reads. */
export const GOOGLE_FORM_ID = /^[A-Za-z0-9_-]{20,120}$/;

export const IMPORT_FORM_QUESTION_KINDS = [
  'choice',
  'checkbox',
  'dropdown',
  'short',
  'paragraph',
  'scale',
  'rating',
  'grid',
  'checkboxGrid',
] as const;
export type ImportFormQuestionKind =
  (typeof IMPORT_FORM_QUESTION_KINDS)[number];

/** Untrusted https pictures; copied through `fetchImportImage`, never shown as is. */
export interface ImportFormOption {
  text: string;
  image?: string;
}

/** One form question; plain text only. `correct` and `points` come only from a reader that saw the key. */
export interface ImportFormQuestion {
  kind: ImportFormQuestionKind;
  text: string;
  description?: string;
  /** Choices, or a grid's columns. */
  options?: ImportFormOption[];
  /** A grid's rows. */
  rows?: string[];
  /** Scale and rating ends. */
  low?: number;
  high?: number;
  lowLabel?: string;
  highLabel?: string;
  /** Correct choice texts or accepted short answers; a grid has one per row, a checkbox row's joined by `|`. */
  correct?: string[];
  points?: number;
  image?: string;
}

export type ImportFormItem =
  ImportFormQuestion | { kind: 'image'; text: string; image: string };

/** What a form reader couldn't bring over, counted so the review can say so. */
export const IMPORT_FORM_LEFT_OUT = [
  'date',
  'time',
  'fileUpload',
  'video',
  'picture',
] as const;
export type ImportFormLeftOut = (typeof IMPORT_FORM_LEFT_OUT)[number];

/** A Google Form a Platform reader found. */
export interface ImportForm {
  /** Sent from the form's editor, so the app can read its key through the Forms API. */
  formId?: string;
  items: ImportFormItem[];
  /** Counts above zero only; absent when everything came over. */
  leftOut?: Partial<Record<ImportFormLeftOut, number>>;
}

/** Platform id of the Schoology readers. */
export const SCHOOLOGY_PLATFORM = 'schoology';

// Schoology rubric caps (D22), checked by the server; the review trims to SpartBoard's own rubric limits.
export const IMPORT_MAX_RUBRIC_CRITERIA = 50;
export const IMPORT_MAX_RUBRIC_LEVELS = 12;
export const IMPORT_MAX_RUBRIC_TEXT_CHARS = 5000;

/** One rating as the source lists it; `points` is null when the source shows none. */
export interface ImportRubricLevel {
  label: string;
  points: number | null;
  description?: string;
}

/** A rubric a Platform reader found (D22), levels in the source's order; plain text only. */
export interface ImportRubric {
  description?: string;
  criteria: {
    name: string;
    description?: string;
    levels: ImportRubricLevel[];
  }[];
}

export const IMPORT_MAX_DISCUSSION_CHARS = 20_000;

/** A discussion's prompt (D10); never the posts under it. */
export interface ImportDiscussion {
  prompt: string;
}

/** Body of `importInboxV1` (D14). */
export interface ImportSendRequest {
  url: string;
  title: string;
  platform: string;
  /** True when the teacher had text selected and only the selection was read. */
  selectionOnly: boolean;
  blocks: ImportBlock[];
  images: ImportImage[];
  readerFailure?: ImportReaderFailure;
  video?: ImportVideoLesson;
  cards?: ImportCardSet;
  form?: ImportForm;
  rubric?: ImportRubric;
  discussion?: ImportDiscussion;
}

/** A stored Send, `users/{uid}/import_inbox/{id}`; `expireAt` (a Timestamp) drives the TTL. */
export interface ImportInboxItem extends Omit<
  ImportSendRequest,
  'readerFailure'
> {
  id: string;
  receivedAt: number;
}

/** `importStatusV1` reply: whether the extension shows Send, and where it must not. */
export interface ImportStatusReply {
  enabled: boolean;
  hasAccount: boolean;
  /** Empty when `enabled` is false. */
  blockPatterns: string[];
}

/** `importInboxV1` reply. */
export interface ImportSendReply {
  id: string;
  blocks: number;
  images: number;
}

/** D7: stored as `importedFrom` on a Library item made by Import; teacher only. */
export interface ImportAttribution {
  sourceUrl: string;
  sourceTitle: string;
  platform?: string;
  importedAt: number;
}
