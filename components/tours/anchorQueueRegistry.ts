import {
  parseTourAnchorRef,
  TOUR_ANCHORS,
  type TourAnchorDef,
} from '@/config/tourAnchors';
import type { TourAnchorQueueItem } from './anchorQueue';

type Registry = Readonly<Record<string, TourAnchorDef>>;

export type QueueDisplayState =
  'open' | 'pr-open' | 'waiting-deploy' | 'mapped' | 'rebound' | 'needs-human';

const inRegistry = (ref: string | undefined, registry: Registry) =>
  !!ref &&
  Object.prototype.hasOwnProperty.call(registry, parseTourAnchorRef(ref).id);

export function queueDisplayState(
  item: Pick<TourAnchorQueueItem, 'status' | 'anchorId'>,
  registry: Registry = TOUR_ANCHORS
): QueueDisplayState {
  if (item.status === 'open' || item.status === 'rebound') return item.status;
  if (item.status === 'needs-human') return 'needs-human';
  if (!item.anchorId) return 'pr-open';
  return inRegistry(item.anchorId, registry) ? 'mapped' : 'waiting-deploy';
}

export function reboundAnchorRef(
  item: Pick<TourAnchorQueueItem, 'anchorId' | 'widgetType'>,
  registry: Registry = TOUR_ANCHORS
): string | null {
  const ref = item.anchorId;
  if (!ref || !inRegistry(ref, registry)) return null;
  const { id, widgetType, fieldKey } = parseTourAnchorRef(ref);
  const def = registry[id];
  if (!def.perWidgetType && !def.perField) return ref;
  const type = widgetType ?? item.widgetType;
  if (!type) return null;
  if (!def.perField) return `${id}:${type}`;
  return fieldKey ? `${id}:${type}#${fieldKey}` : null;
}

export const canRebind = (
  item: TourAnchorQueueItem,
  registry: Registry = TOUR_ANCHORS
) =>
  queueDisplayState(item, registry) === 'mapped' &&
  item.occurrences.length > 0 &&
  reboundAnchorRef(item, registry) !== null;

export const needsTypeToRebind = (
  item: TourAnchorQueueItem,
  registry: Registry = TOUR_ANCHORS
) =>
  queueDisplayState(item, registry) === 'mapped' &&
  reboundAnchorRef(item, registry) === null;
