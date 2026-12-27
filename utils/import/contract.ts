export const UNIVERSAL_IMPORT_FEATURE = 'universal-import';
export const IMPORT_SEND_FEATURE = 'import-extension-send';
export const IMPORT_DROP_FEATURE = 'import-board-drop';

export const IMPORT_INBOX_PARAM = 'importInbox';

export const IMPORT_INBOX_EVENT = 'spartboard:import-inbox';

export const IMPORT_INBOX_COLLECTION = 'import_inbox';
export const IMPORT_INBOX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const IMPORT_MAX_INBOX_ITEMS = 200;

export const IMPORT_READER_FAILURES_COLLECTION = 'import_reader_failures';
export const IMPORT_READER_FAILURE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const LMS_EXPORT_PLATFORM = 'lms-export';
export const LMS_EXPORT_FAILURE_REASONS = {
  'not-an-export': 'The file isn’t an LMS export.',
  'no-questions': 'No questions were found in the export.',
} as const;
export type LmsExportFailureReason = keyof typeof LMS_EXPORT_FAILURE_REASONS;

export const IMPORT_SEND_BLOCK_LIST_DOC = 'import_send_block_list';
export const IMPORT_MAX_BLOCK_PATTERNS = 200;
export const IMPORT_MAX_BLOCK_PATTERN_CHARS = 300;

export const MAX_AI_CONVERSIONS_PER_IMPORT = 25;

export const IMPORT_MAX_URL_CHARS = 2048;
export const IMPORT_MAX_TITLE_CHARS = 500;
export const IMPORT_MAX_BLOCKS = 2000;
export const IMPORT_MAX_BLOCK_CHARS = 20_000;
export const IMPORT_MAX_TEXT_CHARS = 400_000;
export const IMPORT_MAX_TABLE_ROWS = 500;
export const IMPORT_MAX_TABLE_CELLS = 20;
export const IMPORT_MAX_IMAGES = 200;
export const IMPORT_MAX_REASON_CHARS = 500;

export const IMPORT_PLATFORM_ID = /^[a-z0-9-]{1,40}$/;
export const GENERIC_PLATFORM = 'generic';
export const GOOGLE_FORMS_PLATFORM = 'google-forms';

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

export type ImportBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph' | 'listItem' | 'quote'; text: string }
  | { type: 'table'; rows: { cells: string[] }[] };

export interface ImportImage {
  url: string;
  alt?: string;
}

export interface ImportReaderFailure {
  platform: string;
  reason: string;
}

export const IMPORT_MAX_VIDEO_STOPS = 200;
export const IMPORT_MAX_VIDEO_CHOICES = 12;
export const IMPORT_MAX_VIDEO_TEXT_CHARS = 2000;
export const IMPORT_MAX_VIDEO_SECONDS = 24 * 60 * 60;
export const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export interface ImportVideoChoice {
  text: string;
  correct: boolean;
}

export type ImportVideoStop = (
  | { kind: 'choice'; time: number; text: string; choices: ImportVideoChoice[] }
  | { kind: 'open' | 'note'; time: number; text: string }
) & {
  image?: string;
};

export const IMPORT_VIDEO_LEFT_OUT = [
  'question',
  'voiceover',
  'feedback',
  'choicePicture',
  'cut',
  'overLimit',
] as const;
export type ImportVideoLeftOut = (typeof IMPORT_VIDEO_LEFT_OUT)[number];

export interface ImportVideoLesson {
  youtubeId: string;
  start?: number;
  end?: number;
  stops: ImportVideoStop[];
  leftOut?: Partial<Record<ImportVideoLeftOut, number>>;
}

export const IMPORT_MAX_CARDS = 2000;
export const IMPORT_MAX_CARD_TEXT_CHARS = 2000;
export const IMPORT_CARD_LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,3}$/;

export const IMPORT_CARDS_LEFT_OUT = ['picture', 'audio', 'diagram'] as const;
export type ImportCardsLeftOut = (typeof IMPORT_CARDS_LEFT_OUT)[number];

export interface ImportCardSet {
  cards: { term: string; definition: string }[];
  termLanguage?: string;
  definitionLanguage?: string;
  leftOut?: Partial<Record<ImportCardsLeftOut, number>>;
}

export const IMPORT_MAX_FORM_ITEMS = 300;
export const IMPORT_MAX_FORM_OPTIONS = 60;
export const IMPORT_MAX_FORM_TEXT_CHARS = 5000;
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

export interface ImportFormOption {
  text: string;
  image?: string;
}

export interface ImportFormQuestion {
  kind: ImportFormQuestionKind;
  text: string;
  description?: string;
  options?: ImportFormOption[];
  rows?: string[];
  low?: number;
  high?: number;
  lowLabel?: string;
  highLabel?: string;
  correct?: string[];
  points?: number;
  image?: string;
}

export type ImportFormItem =
  ImportFormQuestion | { kind: 'image'; text: string; image: string };

export const IMPORT_FORM_LEFT_OUT = [
  'date',
  'time',
  'fileUpload',
  'video',
  'picture',
] as const;
export type ImportFormLeftOut = (typeof IMPORT_FORM_LEFT_OUT)[number];

export interface ImportForm {
  formId?: string;
  items: ImportFormItem[];
  leftOut?: Partial<Record<ImportFormLeftOut, number>>;
}

export const SCHOOLOGY_PLATFORM = 'schoology';

export const IMPORT_MAX_RUBRIC_CRITERIA = 50;
export const IMPORT_MAX_RUBRIC_LEVELS = 12;
export const IMPORT_MAX_RUBRIC_TEXT_CHARS = 5000;

export interface ImportRubricLevel {
  label: string;
  points: number | null;
  description?: string;
}

export interface ImportRubric {
  description?: string;
  criteria: {
    name: string;
    description?: string;
    levels: ImportRubricLevel[];
  }[];
}

export const IMPORT_MAX_DISCUSSION_CHARS = 20_000;

export interface ImportDiscussion {
  prompt: string;
}

export interface ImportSendRequest {
  url: string;
  title: string;
  platform: string;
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

export interface ImportInboxItem extends Omit<
  ImportSendRequest,
  'readerFailure'
> {
  id: string;
  receivedAt: number;
}

export interface ImportStatusReply {
  enabled: boolean;
  hasAccount: boolean;
  blockPatterns: string[];
}

export interface ImportSendReply {
  id: string;
  blocks: number;
  images: number;
}

export interface ImportAttribution {
  sourceUrl: string;
  sourceTitle: string;
  platform?: string;
  importedAt: number;
}
