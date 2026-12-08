import type { GlobalFeature, WidgetType } from '@/types';
import type { ImportTarget } from '@/utils/import/contract';
import {
  guessTargets,
  looksLikeTwoColumns,
  type ImportSource,
} from '@/utils/import/guessTargets';
import {
  conversionInputFromSource,
  type ConversionInput,
} from '@/utils/import/aiConversion';
import { pageSourceKind } from '@/utils/import/pageImages';
import { extractYouTubeId } from '@/utils/youtube';
import { rubricFileType } from '@/utils/import/rubricRead';
import type { ImportSourceKind } from '@/config/importConversion';
import type { PendingSource } from './importHandoff';

/** AI on for every widget, or per widget. */
export type ImportAiOn = boolean | ((target: ImportTarget) => boolean);

const aiFor = (aiOn: ImportAiOn, target: ImportTarget): boolean =>
  typeof aiOn === 'function' ? aiOn(target) : aiOn;

export interface ImportRoute {
  label: string;
  /** The widget that hosts the review screen or the placed material; none for a new board. */
  widgetType?: WidgetType;
  /** 'review' opens the widget's own review screen and saves a Library item; 'place' puts Reference material on the board; 'board' plans a new board; 'library' reviews and saves to a library no widget shows. */
  landing: 'review' | 'place' | 'board' | 'library';
  /** True when this route can read the Source today without AI. */
  accepts: (source: PendingSource) => boolean;
  /** True when an AI Conversion can read the Source (D8, D10, D11); offered only when AI is on for the teacher. */
  ai?: (source: PendingSource) => boolean;
}

const QUIZ_DOCUMENT = /\.(pdf|docx|odt|rtf|tst|imscc)$/i;

const hasExt = (s: PendingSource, re: RegExp): boolean =>
  re.test(s.file?.name ?? '');
const isCsv = (s: PendingSource): boolean => hasExt(s, /\.csv$/i);
const isWebUrl = (s: PendingSource): boolean =>
  !s.file &&
  !!s.url &&
  /^https?:\/\//i.test(s.url) &&
  !s.inboxItem?.selectionOnly;
/** A YouTube video link (D34); a selection from the page isn't the video. */
export const isYouTubeVideo = (s: PendingSource): boolean =>
  isWebUrl(s) && !!extractYouTubeId(s.url ?? '');
const isSlides = (s: PendingSource): boolean =>
  !!s.file && pageSourceKind(s.file) !== null;
// Guided Learning's wizard picks slides by file name, so a nameless deck isn't offered there.
const isNamedSlides = (s: PendingSource): boolean =>
  hasExt(s, /\.(pdf|pptx)$/i);
const PHOTO_TYPES = /^image\/(png|jpe?g|gif|webp|avif|heic|heif)$/i;
const isPhoto = (s: PendingSource): boolean =>
  PHOTO_TYPES.test(s.file?.type ?? '');
/** A Google Form the extension read, or one it can read through the Forms API. */
export const isForm = (s: PendingSource): boolean =>
  !!s.inboxItem?.form &&
  (s.inboxItem.form.items.length > 0 || !!s.inboxItem.form.formId);
/** A Schoology rubric the extension read (D22). */
export const isSentRubric = (s: PendingSource): boolean =>
  !!s.inboxItem?.rubric?.criteria.length;
/** A PDF, Word file or picture the AI can read a rubric from. */
export const isRubricFile = (s: PendingSource): boolean =>
  !!s.file && rubricFileType(s.file) !== null;
/** A Schoology discussion prompt the extension read (D10). */
const isSentDiscussion = (s: PendingSource): boolean =>
  !!s.inboxItem?.discussion?.prompt.trim();
const hasTabbedRows = (s: PendingSource): boolean =>
  !s.file && !!s.text && /\t|,/.test(s.text);

/** The text an AI Conversion would read; null when there is none yet (a bare link or an unread file). */
export function conversionInputFor(
  source: PendingSource
): ConversionInput | null {
  const input = conversionInputFromSource(toGuessSource(source));
  if (!input) return null;
  return input.title || !source.title
    ? input
    : { ...input, title: source.title };
}
const hasConversionText = (s: PendingSource): boolean =>
  !s.conversion && !!conversionInputFor(s);

/** Targets Import can route to today; later slices add their Conversions here. */
export const IMPORT_ROUTES: Partial<Record<ImportTarget, ImportRoute>> = {
  quiz: {
    label: 'Quiz',
    widgetType: 'quiz',
    landing: 'review',
    // Photos are read only through the wizard's own picture picker, so they aren't offered here yet.
    accepts: (s) => hasExt(s, QUIZ_DOCUMENT) || isCsv(s) || isForm(s),
  },
  poll: {
    label: 'Poll',
    widgetType: 'poll',
    landing: 'place',
    accepts: isForm,
  },
  questionBank: {
    label: 'Question bank',
    widgetType: 'quiz',
    landing: 'review',
    accepts: (s) => isCsv(s) || hasExt(s, /\.imscc$/i),
  },
  flashcards: {
    label: 'Flashcards',
    widgetType: 'flashcards',
    landing: 'review',
    accepts: (s) =>
      isCsv(s) || hasTabbedRows(s) || !!s.inboxItem?.cards?.cards.length,
    ai: hasConversionText,
  },
  activityWall: {
    label: 'Activity Wall',
    widgetType: 'activity-wall',
    landing: 'review',
    accepts: isSentDiscussion,
    ai: hasConversionText,
  },
  rubric: {
    label: 'Rubric',
    landing: 'library',
    accepts: isSentRubric,
    ai: (s) =>
      !s.inboxItem?.rubric && (isRubricFile(s) || hasConversionText(s)),
  },
  board: {
    label: 'New board',
    landing: 'board',
    accepts: () => false,
    ai: hasConversionText,
  },
  guidedLearning: {
    label: 'Guided Learning',
    widgetType: 'guided-learning',
    landing: 'review',
    accepts: (s) => hasExt(s, /\.json$/i) || isNamedSlides(s),
  },
  videoActivity: {
    label: 'Video activity',
    widgetType: 'video-activity',
    landing: 'review',
    accepts: (s) => isYouTubeVideo(s) || !!s.inboxItem?.video,
  },
  miniApp: {
    label: 'Mini App',
    widgetType: 'miniApp',
    landing: 'review',
    accepts: (s) => hasExt(s, /\.html?$/i),
  },
  notebook: {
    label: 'Notebook',
    widgetType: 'smartNotebook',
    landing: 'place',
    accepts: (s) => hasExt(s, /\.(notebook|olf|spartnb)$/i) || isSlides(s),
  },
  pdf: {
    label: 'PDF',
    widgetType: 'pdf',
    landing: 'place',
    accepts: (s) => hasExt(s, /\.pdf$/i) || s.file?.type === 'application/pdf',
  },
  sticker: {
    label: 'Sticker',
    widgetType: 'sticker',
    landing: 'place',
    accepts: isPhoto,
  },
  embed: {
    label: 'Embed',
    widgetType: 'embed',
    landing: 'place',
    accepts: (s) => isWebUrl(s),
  },
  links: {
    label: 'Link',
    widgetType: 'url',
    landing: 'place',
    accepts: (s) => isWebUrl(s),
  },
};

/** The admin flag that rolls out each Import type, on top of universal-import; null means the type has launched. */
export const IMPORT_TARGET_FEATURES: Partial<
  Record<ImportTarget, GlobalFeature | null>
> = {
  quiz: null,
  questionBank: null,
  poll: 'import-google-forms',
  flashcards: 'import-flashcards',
  activityWall: 'import-activity-wall',
  rubric: 'import-rubric',
  board: 'import-new-board',
  guidedLearning: 'import-guided-learning',
  videoActivity: 'import-video-activity',
  miniApp: 'import-mini-app',
  notebook: 'import-notebook',
  pdf: 'import-pdf',
  sticker: 'import-sticker',
  embed: 'import-embed',
  links: 'import-link',
};

/** A source kind with its own rollout flag, which gates every type it offers. */
export const IMPORT_SOURCE_FEATURES = {
  form: 'import-google-forms',
  course: 'import-schoology-course',
} as const satisfies Partial<Record<ImportSourceKind, GlobalFeature>>;

/** Import flags that gate how a teacher brings something in, not what it becomes. */
export const IMPORT_WAYS_IN: readonly GlobalFeature[] = [
  'import-extension-send',
  'import-board-drop',
  'import-straight-to-board',
];

/** The flag a widget row under a source answers to, beyond the source's own; null when none. */
export function importRowFeature(
  kind: ImportSourceKind,
  target: ImportTarget
): GlobalFeature | null {
  const own: GlobalFeature | undefined = (
    IMPORT_SOURCE_FEATURES as Partial<Record<ImportSourceKind, GlobalFeature>>
  )[kind];
  // A quiz read from a test document or a form also needs the Quiz widget's document import.
  const flag =
    IMPORT_TARGET_FEATURES[target] ??
    (target === 'quiz' && (kind === 'form' || kind === 'document')
      ? 'quiz-document-import'
      : null);
  return flag === own ? null : flag;
}

/** True when this Import type is offered: launched (null), or its own flag passes. */
export function importTypeOn(
  target: ImportTarget,
  canAccessFeature: (feature: GlobalFeature) => boolean
): boolean {
  const flag = IMPORT_TARGET_FEATURES[target];
  return flag === null || (!!flag && canAccessFeature(flag));
}

export function importRoute(target: ImportTarget): ImportRoute | null {
  return IMPORT_ROUTES[target] ?? null;
}

/** The S1 guess input for a live Source. */
export function toGuessSource(source: PendingSource): ImportSource {
  if (source.file)
    return {
      kind: 'file',
      fileName: source.file.name,
      mimeType: source.file.type,
      ...(source.text ? { text: source.text } : {}),
    };
  if (source.inboxItem) return { kind: 'send', item: source.inboxItem };
  if (source.text) return { kind: 'text', text: source.text };
  return { kind: 'url', url: source.url ?? '' };
}

/** True when picking this target runs AI: rows and sheets read without it, anything else needs the Conversion. */
export function usesAi(
  target: ImportTarget,
  source: PendingSource,
  aiOn: ImportAiOn
): boolean {
  const route = IMPORT_ROUTES[target];
  if (!aiFor(aiOn, target) || !route?.ai?.(source)) return false;
  if (!route.accepts(source)) return true;
  // A card set or a discussion prompt a reader found is read exactly, whatever its size.
  if (target === 'flashcards' && source.inboxItem?.cards?.cards.length)
    return false;
  if (target === 'activityWall' && isSentDiscussion(source)) return false;
  // Flashcards: a CSV or a page of term/definition rows still reads without AI.
  if (isCsv(source)) return false;
  // Comma rows count too, the way a .csv is read (two comma cells become a tab).
  return !looksLikeTwoColumns(
    (source.text ?? '')
      .split(/\r?\n/)
      .map((l) => (l.split(',').length === 2 ? l.replace(',', '\t') : l)),
    source.inboxItem?.blocks ?? []
  );
}

export interface TargetChoices {
  targets: ImportTarget[];
  guess: ImportTarget | null;
}

/** Feasible targets (D2) that a route can read today, with the no-AI guess preselected; `aiOn` adds the AI Conversions. */
export function targetChoices(
  source: PendingSource,
  allowed: (target: ImportTarget, source: PendingSource) => boolean = () =>
    true,
  aiOn: ImportAiOn = false
): TargetChoices {
  const first = guessTargets(toGuessSource(source));
  const available = (feasible: ImportTarget[]) =>
    feasible.filter((t) => {
      const route = IMPORT_ROUTES[t];
      return (
        !!route &&
        allowed(t, source) &&
        (route.accepts(source) || (aiFor(aiOn, t) && !!route.ai?.(source)))
      );
    });
  let targets = available(first.targets);
  let guess = first.guess;
  if (!targets.length && first.fallback) {
    targets = available(first.fallback.targets);
    guess = first.fallback.guess;
  }
  // .imscc and CSV read as both, but the guess only names the quiz.
  if (
    IMPORT_ROUTES.questionBank?.accepts(source) &&
    allowed('questionBank', source) &&
    !targets.includes('questionBank') &&
    targets.includes('quiz')
  )
    targets.splice(targets.indexOf('quiz') + 1, 0, 'questionBank');
  return {
    targets,
    guess: targets.includes(guess) ? guess : (targets[0] ?? null),
  };
}

const SPREADSHEET = /\.(csv|tsv)$/i;
const SLIDE_DECK = /\.(pptx?|key|odp)$/i;

const isGoogleSlides = (url: string | undefined): boolean => {
  try {
    const u = new URL(url ?? '');
    return (
      u.hostname === 'docs.google.com' &&
      u.pathname.startsWith('/presentation/')
    );
  } catch {
    return false;
  }
};

/** Which admin "What each import offers" row a Source falls under. */
export function importSourceKind(source: PendingSource): ImportSourceKind {
  const file = source.file;
  if (file) {
    const name = file.name;
    if (/\.(imscc|zip)$/i.test(name)) return 'course';
    if (/\.(notebook|olf|spartnb)$/i.test(name)) return 'notebook';
    if (/\.html?$/i.test(name)) return 'webPageFile';
    if (
      SPREADSHEET.test(name) ||
      file.type === 'text/csv' ||
      file.type === 'text/tab-separated-values'
    )
      return 'spreadsheet';
    if (file.type.startsWith('image/')) return 'picture';
    if (SLIDE_DECK.test(name)) return 'slides';
    return 'document';
  }
  const item = source.inboxItem;
  if (item?.form) return 'form';
  if (item?.rubric || item?.discussion) return 'schoology';
  if (item?.video || isYouTubeVideo(source)) return 'youtube';
  if (isGoogleSlides(source.url ?? item?.url)) return 'slides';
  if (item || source.url) return 'web';
  return 'text';
}

/** Every Import flag that Previews > Import anything shows on a row of its own lists. */
export const IMPORT_FLAGS_ON_ROWS: ReadonlySet<GlobalFeature> = new Set([
  ...IMPORT_WAYS_IN,
  ...Object.values(IMPORT_SOURCE_FEATURES),
  ...Object.values(IMPORT_TARGET_FEATURES).filter(
    (f): f is GlobalFeature => !!f
  ),
]);
