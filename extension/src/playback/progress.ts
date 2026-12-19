import type { TourMarkupShape, WebTourAction, WebTourFrame } from '@/types';
import type { WebLocatorClues } from './locate';
import { matchesUrlPattern } from './urlPattern';
import { hostOf, switchUrlFor } from '@/components/tours/web/tourSequence';
import { isGoHost } from '../overlay/overlayState';
import type { WebStepConditions } from '@/components/tours/web/extensionProtocol';
import {
  doneOnPage,
  doneWhenLost,
  skipsOnPage,
  skipsWhenMissing,
  waitsForDone,
} from './conditions';
import {
  backTarget,
  catchUp,
  enterRun,
  LOOKAHEAD_STEPS,
  matchPageAhead,
} from '@/components/tours/playbackEngine';

export type WebStepAction = WebTourAction;

export type FoundMatch = 'role' | 'score';

export interface PlaybackStep {
  id: string;
  title: string;
  text: string;
  urlPattern: string;
  frames: WebTourFrame[];
  clues: WebLocatorClues;
  action: WebStepAction;
  hasPicture: boolean;
  conditions?: WebStepConditions;
  markup?: TourMarkupShape[];
  target?: { x: number; y: number; w: number; h: number };
  message?: true;
  openUrl?: string;
  press?: string;
}

export const goUrlOf = (step: PlaybackStep): string | null =>
  step.openUrl ?? switchUrlFor(step.urlPattern);

export interface PlaybackTour {
  id: string;
  title: string;
  startUrl: string;
  steps: PlaybackStep[];
}

export type PlaybackStatus =
  | 'armed'
  | 'wrong-page'
  | 'switch'
  | 'seeking'
  | 'shown'
  | 'fallback'
  | 'done'
  | 'exited';

export interface PlaybackState {
  tour: PlaybackTour;
  index: number;
  furthest: number;
  status: PlaybackStatus;
  matched: Record<string, FoundMatch | 'picture'>;
  startedAt: number;
  skipped?: string[];
  conditionSkipped?: string[];
  at?: string;
}

export type PlaybackEvent =
  | { type: 'page'; url: string }
  | { type: 'found'; match: FoundMatch }
  | { type: 'lost' }
  | { type: 'timeout' }
  | { type: 'acted' }
  /** The learner did step `index` (the current one or up to three after it) before the tour lit it (P2). */
  | { type: 'ahead'; index: number; url?: string }
  | { type: 'next'; url?: string }
  | { type: 'back'; url?: string }
  | { type: 'exit' };

export function startPlayback(
  tour: PlaybackTour,
  url: string,
  now: number
): PlaybackState {
  return enterStep(
    {
      tour,
      index: 0,
      furthest: 0,
      status: 'seeking',
      matched: {},
      startedAt: now,
    },
    0,
    url
  );
}

export const isMessage = (step: PlaybackStep | undefined): boolean =>
  step?.message === true;

export const patternHost = (pattern: string): string => hostOf(pattern) ?? '';

export const urlHost = (url: string): string => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
};

export const targetedFrom = (
  steps: readonly PlaybackStep[],
  from: number
): number => {
  for (let i = Math.max(0, from); i < steps.length; i++)
    if (!isMessage(steps[i])) return i;
  return -1;
};

export const canGoTo = (step: PlaybackStep): boolean =>
  !isMessage(step) &&
  isGoHost(patternHost(step.urlPattern)) &&
  goUrlOf(step) !== null;

export function switchAfter(
  steps: readonly PlaybackStep[],
  index: number
): string | null {
  const next = steps[index + 1];
  if (!isMessage(steps[index]) || !next || isMessage(next)) return null;
  const before = steps
    .slice(0, index)
    .filter((s) => !isMessage(s))
    .at(-1);
  const site = patternHost(next.urlPattern);
  return before && patternHost(before.urlPattern) !== site && canGoTo(next)
    ? site
    : null;
}

export function onOtherSite(
  steps: readonly PlaybackStep[],
  step: PlaybackStep,
  url: string
): boolean {
  if (!canGoTo(step)) return false;
  const here = urlHost(url);
  if (!here || here === patternHost(step.urlPattern)) return false;
  const index = steps.indexOf(step);
  const before = steps
    .slice(0, Math.max(0, index))
    .filter((s) => !isMessage(s))
    .at(-1);
  const after = steps[targetedFrom(steps, index + 1)];
  return [before, after].some((s) => !!s && patternHost(s.urlPattern) === here);
}

const onPageOf =
  (steps: readonly PlaybackStep[]) =>
  (s: PlaybackStep, url: string): boolean => {
    if (!isMessage(s)) return matchesUrlPattern(s.urlPattern, url);
    const next = steps[targetedFrom(steps, steps.indexOf(s) + 1)];
    return !!next && matchesUrlPattern(next.urlPattern, url);
  };

function pageStatus(
  state: PlaybackState,
  step: PlaybackStep | undefined,
  url: string
): PlaybackStatus {
  if (!step) return 'wrong-page';
  if (isMessage(step)) return 'shown';
  if (matchesUrlPattern(step.urlPattern, url)) return 'seeking';
  return onOtherSite(state.tour.steps, step, url) ? 'switch' : 'wrong-page';
}

function settled(state: PlaybackState): PlaybackState {
  const step = state.tour.steps[state.index];
  if (!step || !isMessage(step) || state.status !== 'shown') return state;
  if (state.matched[step.id] === 'role') return state;
  return { ...state, matched: { ...state.matched, [step.id]: 'role' } };
}

function blindStatus(state: PlaybackState, step: PlaybackStep): PlaybackStatus {
  if (isMessage(step)) return 'shown';
  return state.at && onOtherSite(state.tour.steps, step, state.at)
    ? 'switch'
    : 'seeking';
}

function enterStep(
  state: PlaybackState,
  index: number,
  url: string | null
): PlaybackState {
  if (index >= state.tour.steps.length) {
    return { ...state, index: state.tour.steps.length - 1, status: 'done' };
  }
  const step = state.tour.steps[index];
  if (index >= state.index && skipsOnPage(step, url))
    return enterStep(conditionSkip(state, step.id), index + 1, url);
  const entered = enterRun(state, state.tour.steps, index);
  return settled({
    ...entered,
    furthest: Math.max(state.furthest, index),
    status:
      url === null
        ? blindStatus(entered, step)
        : pageStatus(entered, step, url),
  });
}

const conditionSkip = (state: PlaybackState, id: string): PlaybackState =>
  state.conditionSkipped?.includes(id)
    ? state
    : { ...state, conditionSkipped: [...(state.conditionSkipped ?? []), id] };

function record(
  state: PlaybackState,
  how: FoundMatch | 'picture'
): PlaybackState['matched'] {
  const id = state.tour.steps[state.index]?.id;
  if (!id) return state.matched;
  if (state.matched[id] && how === 'picture') return state.matched;
  return { ...state.matched, [id]: how };
}

const leadsAway = (s: PlaybackStep) => s.action !== 'observe';

function caughtUp(
  state: PlaybackState,
  matched: number,
  url: string | null
): PlaybackState {
  const run = catchUp(state, state.tour.steps, matched);
  const optional = new Set(
    state.tour.steps
      .slice(state.index, matched)
      .filter((st) => !!st.conditions?.showWhen)
      .map((st) => st.id)
  );
  let next: PlaybackState = {
    ...run,
    index: state.index,
    skipped: run.skipped.filter((id) => !optional.has(id)),
  };
  for (const id of optional) next = conditionSkip(next, id);
  return enterStep(next, run.index, url);
}

const finished = (s: PlaybackState) =>
  s.status === 'done' || s.status === 'exited';

export function reducePlayback(
  state: PlaybackState,
  event: PlaybackEvent
): PlaybackState {
  if (state.status === 'exited') return state;
  if (event.type === 'page') state = { ...state, at: event.url };
  else if ('url' in event && event.url) state = { ...state, at: event.url };
  return reduce(state, event);
}

function reduce(state: PlaybackState, event: PlaybackEvent): PlaybackState {
  if (
    state.status === 'done' &&
    event.type !== 'back' &&
    event.type !== 'exit'
  ) {
    return state;
  }
  const step = state.tour.steps[state.index];
  if (state.status === 'armed') {
    if (event.type === 'exit') return { ...state, status: 'exited' };
    const first = state.tour.steps[targetedFrom(state.tour.steps, state.index)];
    if (
      event.type === 'page' &&
      first &&
      matchesUrlPattern(first.urlPattern, event.url)
    )
      return settled({ ...state, status: pageStatus(state, step, event.url) });
    return state;
  }
  switch (event.type) {
    case 'page': {
      if (
        state.status !== 'wrong-page' &&
        state.status !== 'switch' &&
        doneOnPage(step, event.url)
      )
        return enterStep(state, state.index + 1, event.url);
      if (state.status === 'shown' || state.status === 'fallback') {
        const next = state.tour.steps[state.index + 1];
        if (
          next &&
          !matchesUrlPattern(step.urlPattern, event.url) &&
          onPageOf(state.tour.steps)(next, event.url) &&
          step.action !== 'observe'
        ) {
          return enterStep(state, state.index + 1, event.url);
        }
      }
      const ahead = matchPageAhead(
        state.tour.steps,
        state.index,
        event.url,
        onPageOf(state.tour.steps),
        leadsAway,
        LOOKAHEAD_STEPS
      );
      if (ahead !== null) return caughtUp(state, ahead, event.url);
      return settled({ ...state, status: pageStatus(state, step, event.url) });
    }
    case 'found':
      if (
        state.status === 'wrong-page' ||
        state.status === 'switch' ||
        isMessage(step)
      )
        return state;
      return { ...state, status: 'shown', matched: record(state, event.match) };
    case 'lost':
      if (state.status !== 'shown' || isMessage(step)) return state;
      if (doneWhenLost(step)) return enterStep(state, state.index + 1, null);
      return { ...state, status: 'seeking' };
    case 'timeout':
      if (state.status !== 'seeking') return state;
      if (skipsWhenMissing(step))
        return enterStep(conditionSkip(state, step.id), state.index + 1, null);
      return {
        ...state,
        status: 'fallback',
        matched: record(state, 'picture'),
      };
    case 'acted':
      if (
        state.status !== 'shown' ||
        step.action === 'observe' ||
        waitsForDone(step)
      )
        return state;
      return enterStep(state, state.index + 1, null);
    case 'ahead':
      if (
        event.index < state.index ||
        event.index > state.index + LOOKAHEAD_STEPS ||
        !state.tour.steps[event.index]
      )
        return state;
      return caughtUp(state, event.index, event.url ?? null);
    case 'next':
      return enterStep(state, state.index + 1, event.url ?? null);
    case 'back':
      if (state.index === 0 && !finished(state)) return state;
      return enterStep(
        { ...state, status: 'seeking' },
        finished(state) ? state.index : backTarget(state, state.tour.steps),
        event.url ?? null
      );
    case 'exit':
      return { ...state, status: 'exited' };
  }
}

export const missedSteps = (state: PlaybackState): string[] =>
  Object.entries(state.matched)
    .filter(([, how]) => how === 'picture')
    .map(([id]) => id);
