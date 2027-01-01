import type {
  GuidedLearningSet,
  GuidedLearningStep,
  WebTourLocator,
  WebTourPicture,
  WebTourSuggestion,
} from '@/types';
import type { TourRun } from '@/components/tours/tourRuns';
import type { NameMatcher } from '@/components/widgets/GuidedLearning/components/recorder/redaction';
import { parseWeak } from './webTourHealth';
import { scrubLocator } from './recordedSteps';
import { isConfirmedWeak, targetsSignature } from './webStepReview';
import { checkFixClues, fixKey, runFixClues } from './fixClues';

export { FIX_CLUES, fixKey } from './fixClues';

export const MIN_TEACHER_RUNS = 2;

interface FixGroup {
  locator: WebTourLocator;
  count: number;
  admin: boolean;
  at: number;
  shot?: { picture: WebTourPicture; at: number };
}

const pictureOf = ({ shot }: FixGroup): Pick<WebTourSuggestion, 'picture'> =>
  shot ? { picture: shot.picture } : {};

const struggled = (run: TourRun, stepId: string) =>
  run.misses.includes(stepId) ||
  (run.weak ?? []).some((w) => parseWeak(w)?.stepId === stepId);

function newestShot(
  had: FixGroup['shot'],
  run: TourRun,
  stepId: string
): FixGroup['shot'] {
  const picture = run.pictures?.[stepId];
  return picture && run.startedAt >= (had?.at ?? 0)
    ? { picture, at: run.startedAt }
    : had;
}

export function runSuggestions(
  runs: readonly TourRun[],
  version: number,
  published: readonly GuidedLearningStep[],
  matcher: NameMatcher | null = null
): Map<string, WebTourSuggestion> {
  const recorded = new Map(
    published.flatMap((s) => (s.web ? [[s.id, s.web.locator] as const] : []))
  );
  const groups = new Map<string, Map<string, FixGroup>>();
  for (const run of runs) {
    if (run.v !== version || run.surface !== 'web' || !run.fixes) continue;
    for (const [stepId, stored] of Object.entries(run.fixes)) {
      const own = recorded.get(stepId);
      if (!own || !struggled(run, stepId)) continue;
      const locator = runFixClues(stored, own, matcher);
      const byKey = groups.get(stepId) ?? new Map<string, FixGroup>();
      groups.set(stepId, byKey);
      const key = fixKey(locator);
      const g = byKey.get(key) ?? { locator, count: 0, admin: false, at: 0 };
      g.count++;
      if (run.admin === true) {
        g.admin = true;
        g.shot = newestShot(g.shot, run, stepId);
      }
      g.at = Math.max(g.at, run.startedAt);
      byKey.set(key, g);
    }
  }
  const out = new Map<string, WebTourSuggestion>();
  for (const step of published) {
    const byKey = groups.get(step.id);
    if (!step.web || !byKey) continue;
    const shown = [...byKey.values()]
      .filter((g) => g.admin || g.count >= MIN_TEACHER_RUNS)
      .sort((a, b) => Number(b.admin) - Number(a.admin) || b.count - a.count);
    const best = shown[0];
    if (!best) continue;
    out.set(step.id, {
      locator: best.locator,
      source: best.admin ? 'admin' : 'teacher',
      count: best.count,
      at: best.at,
      base: fixKey(step.web.locator),
      ...pictureOf(best),
    });
  }
  return out;
}

export function suggestionFor(
  set: Pick<
    GuidedLearningSet,
    'webSuggestions' | 'webFixDismissed' | 'webTourChecked'
  >,
  step: GuidedLearningStep,
  fromRuns: ReadonlyMap<string, WebTourSuggestion>,
  local?: WebTourSuggestion
): WebTourSuggestion | null {
  const locator = step.web?.locator;
  if (!locator) return null;
  const current = fixKey(locator);
  const dismissed = set.webFixDismissed?.[step.id];
  const usable = (s: WebTourSuggestion | undefined) =>
    !!s &&
    s.base === current &&
    fixKey(s.locator) !== current &&
    fixKey(s.locator) !== dismissed;
  const check = set.webSuggestions?.[step.id];
  const foundSince =
    set.webTourChecked?.results[step.id] === 'found' ||
    isConfirmedWeak(set.webTourChecked, step);
  if (!foundSince && usable(local)) return local ?? null;
  if (!foundSince && usable(check)) return check ?? null;
  const run = fromRuns.get(step.id);
  return usable(run) ? (run ?? null) : null;
}

const withoutStep = <T>(map: Record<string, T> | undefined, stepId: string) => {
  const { [stepId]: _gone, ...rest } = map ?? {};
  return rest;
};

const fixMayReplace = (picture: WebTourPicture | undefined) =>
  !picture || (picture.handBlurred === false && !picture.markup?.length);

export function withStoredPicture(
  stored: WebTourSuggestion | undefined,
  next: WebTourSuggestion
): WebTourSuggestion {
  if (next.picture || !stored?.picture) return next;
  if (fixKey(stored.locator) !== fixKey(next.locator)) return next;
  if (stored.base !== next.base) return next;
  return { ...next, picture: stored.picture };
}

export function applyFix(
  set: GuidedLearningSet,
  stepId: string,
  fix: WebTourSuggestion
): GuidedLearningSet {
  return {
    ...set,
    steps: set.steps.map((s) => {
      if (s.id !== stepId || !s.web) return s;
      const { frames, box, pageTitle } = s.web.locator;
      const {
        frames: _frames,
        pageTitle: _title,
        ...clues
      } = scrubLocator(fix.locator);
      const kept = clues.box ?? box;
      return {
        ...s,
        web: {
          ...s.web,
          ...(fix.picture && fixMayReplace(s.web.picture)
            ? { picture: fix.picture }
            : {}),
          locator: {
            ...clues,
            ...(kept ? { box: kept } : {}),
            ...(pageTitle ? { pageTitle } : {}),
            ...(frames ? { frames } : {}),
          },
        },
      };
    }),
    webSuggestions: withoutStep(set.webSuggestions, stepId),
  };
}

export const dismissFix = (
  set: GuidedLearningSet,
  stepId: string,
  fix: WebTourSuggestion
): GuidedLearningSet => ({
  ...set,
  webSuggestions: withoutStep(set.webSuggestions, stepId),
  webFixDismissed: { ...set.webFixDismissed, [stepId]: fixKey(fix.locator) },
});

export const clearFoundSuggestion = (
  set: GuidedLearningSet,
  stepId: string
): GuidedLearningSet =>
  set.webSuggestions?.[stepId]
    ? { ...set, webSuggestions: withoutStep(set.webSuggestions, stepId) }
    : set;

function checkSuggestionFrom(
  set: GuidedLearningSet,
  sig: string,
  stepId: string,
  locator: WebTourLocator,
  at: number,
  clues: typeof runFixClues,
  matcher: NameMatcher | null
): WebTourSuggestion | null {
  const step = set.steps.find((s) => s.id === stepId);
  if (!step?.web || targetsSignature(set) !== sig) return null;
  return {
    locator: clues(scrubLocator(locator), step.web.locator, matcher),
    source: 'check',
    count: 1,
    at,
    base: fixKey(step.web.locator),
  };
}

export const localCheckSuggestion = (
  set: GuidedLearningSet,
  sig: string,
  stepId: string,
  locator: WebTourLocator,
  at: number,
  matcher: NameMatcher | null = null
): WebTourSuggestion | null =>
  checkSuggestionFrom(set, sig, stepId, locator, at, checkFixClues, matcher);

export const sharedCheckSuggestion = (
  set: GuidedLearningSet,
  sig: string,
  stepId: string,
  locator: WebTourLocator,
  at: number,
  matcher: NameMatcher | null = null
): WebTourSuggestion | null =>
  checkSuggestionFrom(set, sig, stepId, locator, at, runFixClues, matcher);

export function recordCheckSuggestion(
  set: GuidedLearningSet,
  sig: string,
  stepId: string,
  locator: WebTourLocator,
  at: number,
  matcher: NameMatcher | null = null
): GuidedLearningSet {
  const shared = sharedCheckSuggestion(set, sig, stepId, locator, at, matcher);
  if (!shared) return set;
  const old = set.webSuggestions?.[stepId];
  if (old && fixKey(old.locator) === fixKey(shared.locator)) return set;
  return {
    ...set,
    webSuggestions: { ...set.webSuggestions, [stepId]: shared },
  };
}

export function withCheckPicture(
  set: GuidedLearningSet,
  stepId: string,
  key: string,
  picture: WebTourPicture
): GuidedLearningSet {
  const fix = set.webSuggestions?.[stepId];
  if (fix?.source !== 'check' || fixKey(fix.locator) !== key) return set;
  return {
    ...set,
    webSuggestions: { ...set.webSuggestions, [stepId]: { ...fix, picture } },
  };
}
