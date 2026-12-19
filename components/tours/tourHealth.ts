import type { GuidedLearningSet, GuidedLearningTourBinding } from '@/types';
import {
  anchorPrerequisite,
  isTourAnchorId,
  parseTourAnchorRef,
  TOUR_ANCHORS,
  type TourAnchorDef,
} from '@/config/tourAnchors';
import { TOOLS } from '@/config/tools';
import { findTourAnchor } from './resolveTourAnchor';
import { tourStepsOf, type TourStep } from './tourSession';
import type { TourRun } from './tourRuns';

export type AnchorProblem =
  | 'unknown-anchor'
  | 'needs-widget-type'
  | 'needs-field-key'
  | 'unexpected-widget-type'
  | 'unknown-widget-type';

export function anchorProblem(ref: string): AnchorProblem | null {
  const { id, widgetType, fieldKey } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return 'unknown-anchor';
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  if (!def.perWidgetType && !def.perField && !(def.perWidget && widgetType)) {
    return widgetType ? 'unexpected-widget-type' : null;
  }
  if (!widgetType) return 'needs-widget-type';
  if (def.perField) return fieldKey ? null : 'needs-field-key';
  return TOOLS.some((tool) => tool.type === widgetType)
    ? null
    : 'unknown-widget-type';
}

export interface TourStepHealth {
  step: TourStep;
  number: number;
  problem: AnchorProblem | null;
  widgetSpawned?: boolean;
}

export const tourHealthOf = (set: GuidedLearningSet): TourStepHealth[] =>
  tourStepsOf(set).map((step) => {
    const index = set.steps.indexOf(step);
    return {
      step,
      number: index + 1,
      problem:
        !step.tour.anchor && step.tour.fallback?.name
          ? null
          : anchorProblem(step.tour.anchor),
      widgetSpawned: set.steps.slice(0, index).some((s) => s.tour?.spawns),
    };
  });

export const checkAnchorsLive = (
  steps: readonly TourStep[],
  root: ParentNode = document
): Map<string, boolean> =>
  new Map(steps.map((s) => [s.id, findTourAnchor(s.tour, {}, root) !== null]));

export type TourHealthState = 'ok' | 'needs-open' | 'broken';

export type StepHealthReason =
  | AnchorProblem
  | 'field-misses'
  | 'not-on-screen'
  | 'needs-widget'
  | 'widget-not-added'
  | 'needs-panel';

export interface StepHealthVerdict {
  state: TourHealthState;
  reason: StepHealthReason | null;
}

export interface TourFieldStats {
  runs: number;
  done: number;
  misses: Map<string, number>;
}

export function fieldStatsOf(
  runs: readonly TourRun[],
  version: number
): TourFieldStats {
  const current = runs.filter((run) => run.v === version);
  const misses = new Map<string, number>();
  for (const run of current) {
    for (const id of new Set(run.misses)) {
      misses.set(id, (misses.get(id) ?? 0) + 1);
    }
  }
  return {
    runs: current.length,
    done: current.filter((run) => run.done).length,
    misses,
  };
}

export function anchorNeeds(ref: string): 'widget' | 'panel' | null {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return null;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  if (def.perWidget) return 'widget';
  return def.panel ? 'panel' : null;
}

export function stepVerdict(
  health: Pick<TourStepHealth, 'step' | 'problem' | 'widgetSpawned'>,
  setup: GuidedLearningSet['tourSetup'],
  field: TourFieldStats | null,
  onScreen: boolean | undefined
): StepHealthVerdict {
  if (health.problem) return { state: 'broken', reason: health.problem };
  if ((field?.misses.get(health.step.id) ?? 0) > 0) {
    return { state: 'broken', reason: 'field-misses' };
  }
  const ref = health.step.tour.anchor;
  const opensDrawer = anchorPrerequisite(ref) === 'settings-open';
  const needs = opensDrawer ? 'widget' : anchorNeeds(ref);
  const addsWidgets =
    (setup?.widgets.length ?? 0) > 0 || health.widgetSpawned === true;
  if (needs === 'widget' && !addsWidgets) {
    return { state: 'needs-open', reason: 'widget-not-added' };
  }
  if (onScreen === false && !opensDrawer) {
    if (needs === 'widget')
      return { state: 'needs-open', reason: 'needs-widget' };
    if (needs === 'panel')
      return { state: 'needs-open', reason: 'needs-panel' };
    return { state: 'broken', reason: 'not-on-screen' };
  }
  return { state: 'ok', reason: null };
}

const RANK: Record<TourHealthState, number> = {
  ok: 0,
  'needs-open': 1,
  broken: 2,
};

export const worstState = (
  states: readonly TourHealthState[]
): TourHealthState =>
  states.reduce<TourHealthState>(
    (worst, s) => (RANK[s] > RANK[worst] ? s : worst),
    'ok'
  );

export type StepValueWarning = 'empty-value' | 'roster-name';

export function valueWarning(
  binding: Pick<GuidedLearningTourBinding, 'action' | 'value'>,
  matcher: { test: (text: string) => boolean } | null
): StepValueWarning | null {
  if (binding.action !== 'type') return null;
  const text = typeof binding.value === 'string' ? binding.value.trim() : '';
  if (!text) return 'empty-value';
  return matcher?.test(text) ? 'roster-name' : null;
}
