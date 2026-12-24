// Generated from utils/import/ by tests/importSharedCopy.test.ts; rerun it with UPDATE_IMPORT_SHARED_COPY=1.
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

export const DEFAULT_SEND_BLOCK_PATTERNS: readonly string[] = [
  '*.infinitecampus.org',
  '*.schoology.com/course/*/gradebook*',
  '*.schoology.com/course/*/student_grades*',
  '*.schoology.com/course/*/members*',
  '*.schoology.com/course/*/attendance*',
  '*.schoology.com/course/*/mastery*',
  '*.schoology.com/grades*',
  '*.schoology.com/*submissions*',
  '*.schoology.com/*assessment_results*',
  '*.schoology.com/*dropbox*',
  '*.schoology.com/user/*',
  '*.schoology.com/enrollments*',
];

const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const PATH = /^\/[a-z0-9\-._~%!$&'()*+,;=:@/]*$/;

export function normalizeBlockPattern(raw: string): string | null {
  const p = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '');
  if (!p || p.length > IMPORT_MAX_BLOCK_PATTERN_CHARS) return null;
  const slash = p.indexOf('/');
  const host = slash < 0 ? p : p.slice(0, slash);
  const path = slash < 0 ? '' : p.slice(slash);
  if (!HOST.test(host)) return null;
  if (path && (!PATH.test(path) || path.includes('**'))) return null;
  return path === '/' ? host : host + path;
}

export const isValidBlockPattern = (raw: string): boolean =>
  normalizeBlockPattern(raw) !== null;

function globMatch(glob: string, text: string): boolean {
  let g = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (g < glob.length && glob[g] !== '*' && glob[g] === text[t]) {
      g++;
      t++;
    } else if (g < glob.length && glob[g] === '*') {
      star = g++;
      mark = t;
    } else if (star >= 0) {
      g = star + 1;
      t = ++mark;
    } else return false;
  }
  while (g < glob.length && glob[g] === '*') g++;
  return g === glob.length;
}

function matchesPattern(pattern: string, host: string, path: string): boolean {
  const p = normalizeBlockPattern(pattern);
  if (!p) return false;
  const slash = p.indexOf('/');
  const pHost = slash < 0 ? p : p.slice(0, slash);
  const pPath = slash < 0 ? '' : p.slice(slash);
  const hostOk = pHost.startsWith('*.')
    ? host === pHost.slice(2) || host.endsWith(pHost.slice(1))
    : host === pHost;
  return hostOk && (!pPath || globMatch(pPath, path));
}

function pathForms(raw: string): string[] {
  let decoded = raw;
  for (let i = 0; i < 3; i++) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      break;
    }
    if (next === decoded) break;
    decoded = next;
  }
  const forms = new Set<string>();
  for (const p of [raw, decoded]) {
    const lower = p.toLowerCase();
    forms.add(lower);
    forms.add(
      lower
        .replace(/;[^/]*/g, '')
        .replace(/\\/g, '/')
        .replace(/\/{2,}/g, '/')
    );
  }
  return [...forms];
}

export function isUrlBlocked(
  url: string,
  patterns: readonly string[]
): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return true;
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  const paths = pathForms(u.pathname);
  return patterns.some((p) =>
    paths.some((path) => matchesPattern(p, host, path))
  );
}

export function resolveBlockPatterns(raw: unknown): string[] {
  const saved =
    raw && typeof raw === 'object'
      ? (raw as { patterns?: unknown }).patterns
      : undefined;
  if (!Array.isArray(saved)) return [...DEFAULT_SEND_BLOCK_PATTERNS];
  const valid = saved
    .filter((p): p is string => typeof p === 'string')
    .map(normalizeBlockPattern)
    .filter((p): p is string => p !== null)
    .slice(0, IMPORT_MAX_BLOCK_PATTERNS);
  return saved.length > 0 && valid.length === 0
    ? [...DEFAULT_SEND_BLOCK_PATTERNS]
    : valid;
}
