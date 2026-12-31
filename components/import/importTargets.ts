import type { GlobalFeature, WidgetType } from '@/types';
import type { ImportTarget } from '@/functions/src/shared/import/contract';
import {
  guessTargets,
  looksLikeTwoColumns,
  type ImportSource,
} from '@/utils/import/guessTargets';
import {
  conversionInputFromSource,
  type ConversionInput,
} from '@/utils/import/aiConversion';
import { pageSourceKind } from '@/utils/import/pageSourceKind';
import { extractYouTubeId } from '@/utils/youtube';
import { rubricFileType } from '@/utils/import/rubricFileType';
import type { ImportSourceKind } from '@/config/importConversion';
import type { PendingSource } from './importHandoff';

export type ImportAiOn = boolean | ((target: ImportTarget) => boolean);

const aiFor = (aiOn: ImportAiOn, target: ImportTarget): boolean =>
  typeof aiOn === 'function' ? aiOn(target) : aiOn;

export interface ImportRoute {
  label: string;
  widgetType?: WidgetType;
  landing: 'review' | 'place' | 'board' | 'library';
  accepts: (source: PendingSource) => boolean;
  ai?: (source: PendingSource) => boolean;
}

const QUIZ_DOCUMENT = /\.(pdf|docx|odt|rtf|tst|imscc|zip)$/i;

const hasExt = (s: PendingSource, re: RegExp): boolean =>
  re.test(s.file?.name ?? '');
const isCsv = (s: PendingSource): boolean => hasExt(s, /\.csv$/i);
const isWebUrl = (s: PendingSource): boolean =>
  !s.file &&
  !!s.url &&
  /^https?:\/\//i.test(s.url) &&
  !s.inboxItem?.selectionOnly;
export const isYouTubeVideo = (s: PendingSource): boolean =>
  isWebUrl(s) && !!extractYouTubeId(s.url ?? '');
const isSlides = (s: PendingSource): boolean =>
  !!s.file && pageSourceKind(s.file) !== null;
const isNamedSlides = (s: PendingSource): boolean =>
  hasExt(s, /\.(pdf|pptx)$/i);
const PHOTO_TYPES = /^image\/(png|jpe?g|gif|webp|avif|heic|heif)$/i;
const isPhoto = (s: PendingSource): boolean =>
  PHOTO_TYPES.test(s.file?.type ?? '');
export const isForm = (s: PendingSource): boolean =>
  !!s.inboxItem?.form &&
  (s.inboxItem.form.items.length > 0 || !!s.inboxItem.form.formId);
export const isSentRubric = (s: PendingSource): boolean =>
  !!s.inboxItem?.rubric?.criteria.length;
export const isRubricFile = (s: PendingSource): boolean =>
  !!s.file && rubricFileType(s.file) !== null;
const isSentDiscussion = (s: PendingSource): boolean =>
  !!s.inboxItem?.discussion?.prompt.trim();
const hasTabbedRows = (s: PendingSource): boolean =>
  !s.file && !!s.text && /\t|,/.test(s.text);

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

export const IMPORT_ROUTES: Partial<Record<ImportTarget, ImportRoute>> = {
  quiz: {
    label: 'Quiz',
    widgetType: 'quiz',
    landing: 'review',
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
    accepts: (s) => isCsv(s) || hasExt(s, /\.(imscc|zip)$/i),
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

export const IMPORT_TARGET_FEATURES: Partial<
  Record<ImportTarget, GlobalFeature | null>
> = {
  quiz: null,
  questionBank: null,
  poll: 'import-google-forms',
  flashcards: 'import-flashcards',
  activityWall: 'import-activity-wall',
  rubric: null,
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

export const IMPORT_SOURCE_FEATURES = {
  form: 'import-google-forms',
  course: 'import-schoology-course',
} as const satisfies Partial<Record<ImportSourceKind, GlobalFeature>>;

export const IMPORT_WAYS_IN: readonly GlobalFeature[] = [
  'import-extension-send',
  'import-board-drop',
  'import-straight-to-board',
];

export function importRowFeature(
  kind: ImportSourceKind,
  target: ImportTarget
): GlobalFeature | null {
  const own: GlobalFeature | undefined = (
    IMPORT_SOURCE_FEATURES as Partial<Record<ImportSourceKind, GlobalFeature>>
  )[kind];
  const flag =
    IMPORT_TARGET_FEATURES[target] ??
    (target === 'quiz' && (kind === 'form' || kind === 'document')
      ? 'quiz-document-import'
      : null);
  return flag === own ? null : flag;
}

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

export function usesAi(
  target: ImportTarget,
  source: PendingSource,
  aiOn: ImportAiOn
): boolean {
  const route = IMPORT_ROUTES[target];
  if (!aiFor(aiOn, target) || !route?.ai?.(source)) return false;
  if (!route.accepts(source)) return true;
  if (target === 'flashcards' && source.inboxItem?.cards?.cards.length)
    return false;
  if (target === 'activityWall' && isSentDiscussion(source)) return false;
  if (isCsv(source)) return false;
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

const LMS_EXPORT_ZIP = /\.zip$/i;

export interface BoardDropGates {
  courseImport: boolean;
  quizDocuments: boolean;
}

export function boardDropOffers(
  file: File,
  allowed: (target: ImportTarget, source: PendingSource) => boolean,
  gates: BoardDropGates
): boolean {
  if (LMS_EXPORT_ZIP.test(file.name) && !gates.quizDocuments) return false;
  return (
    targetChoices({ file }, allowed).targets.length > 0 ||
    (/\.imscc$/i.test(file.name) && gates.courseImport)
  );
}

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

export const IMPORT_FLAGS_ON_ROWS: ReadonlySet<GlobalFeature> = new Set([
  ...IMPORT_WAYS_IN,
  ...Object.values(IMPORT_SOURCE_FEATURES),
  ...Object.values(IMPORT_TARGET_FEATURES).filter(
    (f): f is GlobalFeature => !!f
  ),
]);
