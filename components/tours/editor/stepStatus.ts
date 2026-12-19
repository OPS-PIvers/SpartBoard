import type {
  GuidedLearningStep,
  GuidedLearningTourAction,
  GuidedLearningTourBinding,
} from '@/types';
import {
  TOUR_ANCHORS,
  WHOLE_BOARD_ANCHOR,
  isTourAnchorId,
  parseTourAnchorRef,
} from '@/config/tourAnchors';
import { TOOLS } from '@/config/tools';

export type TourStepStatus =
  'ok' | 'board' | 'unbound' | 'missing' | 'unregistered';

export const tourStepStatus = (
  step: Pick<GuidedLearningStep, 'id' | 'tour'>,
  missing: readonly string[]
): TourStepStatus => {
  const anchor = step.tour?.anchor;
  if (!step.tour || anchor === WHOLE_BOARD_ANCHOR) return 'board';
  if (!anchor) return step.tour.fallback?.name ? 'ok' : 'unbound';
  if (!isTourAnchorId(parseTourAnchorRef(anchor).id)) return 'unregistered';
  return missing.includes(step.id) ? 'missing' : 'ok';
};

export const isRedStatus = (status: TourStepStatus): boolean =>
  status === 'missing' || status === 'unregistered';

export const tourControlLabel = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'fallback'> | undefined
): string | null => {
  if (!binding?.anchor)
    return binding?.fallback?.name ? `"${binding.fallback.name}"` : null;
  const { id, widgetType } = parseTourAnchorRef(binding.anchor);
  if (!isTourAnchorId(id)) return null;
  const label = TOUR_ANCHORS[id].label;
  const widget = widgetType
    ? TOOLS.find((tool) => tool.type === widgetType)?.label
    : undefined;
  return widget ? `${label}: ${widget}` : label;
};

export const TOUR_ACTIONS: readonly GuidedLearningTourAction[] = [
  'click',
  'toggle',
  'select',
  'type',
  'drag',
  'resize',
  'observe',
];

const MOVE_ANCHORS: Partial<Record<GuidedLearningTourAction, string>> = {
  drag: 'widget.window',
  resize: 'widget.resize-handle',
};

export const actionsFor = (anchor: string): GuidedLearningTourAction[] =>
  TOUR_ACTIONS.filter((action) => {
    const want = MOVE_ANCHORS[action];
    return !want || anchor.split(':')[0] === want;
  });

export const fitActionToAnchor = (
  tour: GuidedLearningTourBinding
): GuidedLearningTourBinding =>
  actionsFor(tour.anchor).includes(tour.action)
    ? tour
    : withAction(tour, 'click');

export function withAction(
  tour: GuidedLearningTourBinding,
  action: GuidedLearningTourAction
): GuidedLearningTourBinding {
  const next: GuidedLearningTourBinding = { ...tour, action };
  delete next.value;
  if (action === 'toggle')
    next.value = typeof tour.value === 'boolean' ? tour.value : true;
  if (action === 'select' || action === 'type')
    next.value = typeof tour.value === 'string' ? tour.value : '';
  return next;
}
