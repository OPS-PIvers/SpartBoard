import type { GuidedLearningSet, GuidedLearningStep } from '@/types';
import { normalizeGuidedLearningSet } from '@/components/widgets/GuidedLearning/utils/setMigration';

export const GL_TOURS_COLLECTION = 'building_guided_learning_tours';
/** Written by the server once every pre-publishing tour has its snapshot. */
export const TOURS_META_ID = '_meta';

export interface PublishedTour {
  set: GuidedLearningSet;
  publishedAt: number;
  publishedBy: string | null;
  /** Set only on a students tour, the one marker the student read rule checks. */
  audience?: 'students';
}

// Must match NOT_PUBLISHED in functions/src/glTours.ts.
const NOT_PUBLISHED = new Set([
  'imagePaths',
  'imagePath',
  'imageUrl',
  'driveFileIds',
  'authorUid',
  'helpCenter',
  'isBuilding',
  'folderId',
  'order',
  'description',
  'createdAt',
  'updatedAt',
  'hasLiveTour',
  'webGoal',
  'webTourChecked',
  'webSuggestions',
  'webFixDismissed',
  'webRevisionPictures',
  'updatedByUid',
  'updatedByName',
  'updatedByAt',
]);

// A question's answers never reach a tour run, which shows only its text. Must match functions/src/glTours.ts.
const withoutAnswers = (step: GuidedLearningStep): GuidedLearningStep => {
  if (!step.question) return step;
  const {
    correctAnswer: _answer,
    matchingPairs: _pairs,
    sortingItems: _items,
    ...question
  } = step.question;
  return { ...step, question };
};

// A web step's note, Claude's question, check settings and the uncropped capture stay in the draft.
const withoutPrivateWeb = (raw: GuidedLearningStep): GuidedLearningStep => {
  const step = withoutAnswers(raw);
  if (!step.web) return step;
  const {
    note: _note,
    claudeQuestion: _question,
    noPress: _noPress,
    checkValue: _checkValue,
    written: _written,
    ...web
  } = step.web;
  if (web.picture?.original) {
    const { original: _original, ...picture } = web.picture;
    return { ...step, web: { ...web, picture } };
  }
  return { ...step, web };
};

/** What a tour run shows, as Firestore will store it (no undefined values). */
export function buildTourContent(set: GuidedLearningSet): GuidedLearningSet {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(normalizeGuidedLearningSet(set))) {
    if (!NOT_PUBLISHED.has(key) && value !== undefined) out[key] = value;
  }
  if (Array.isArray(out.steps))
    out.steps = (out.steps as GuidedLearningSet['steps']).map(
      withoutPrivateWeb
    );
  return JSON.parse(JSON.stringify(out)) as GuidedLearningSet;
}

/** Reads a published tour doc, or null when it is missing or malformed. */
export function parsePublishedTour(
  setId: string,
  data: unknown
): PublishedTour | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const raw = d.set as Partial<GuidedLearningSet> | undefined;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.steps)) return null;
  const publishedAt = typeof d.publishedAt === 'number' ? d.publishedAt : 0;
  return {
    set: normalizeGuidedLearningSet({
      mode: 'structured',
      title: '',
      imageUrls: [],
      ...raw,
      // The snapshot's top-level surface is the one the read rule checks, so it wins.
      ...(d.surface === 'web' ? { surface: 'web' as const } : {}),
      steps: raw.steps,
      id: setId,
      createdAt: publishedAt,
      updatedAt: publishedAt,
    }),
    publishedAt,
    publishedBy: typeof d.publishedBy === 'string' ? d.publishedBy : null,
    ...(d.audience === 'students' && { audience: 'students' as const }),
  };
}

const sortKeys = (_key: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0
        )
      )
    : value;

const fingerprint = (set: GuidedLearningSet): string =>
  JSON.stringify(buildTourContent(set), sortKeys);

export type TourPublishStatus = 'draft' | 'published' | 'changed';

/** Draft = never published; changed = the set differs from what teachers run. */
export function tourPublishStatus(
  set: GuidedLearningSet,
  published: PublishedTour | null
): TourPublishStatus {
  if (!published) return 'draft';
  return fingerprint(set) === fingerprint(published.set)
    ? 'published'
    : 'changed';
}
