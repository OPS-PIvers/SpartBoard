import type { GlobalFeature } from '@/types';

export const PLC_VIDEO_RESULTS_FEATURE: GlobalFeature = 'plc-video-results';

export interface VideoActivityPlcLink {
  plcId: string;
  syncGroupId: string;
  linkedAt: number;
}

export interface VideoActivityPlcSessionFields {
  plcId: string;
  syncGroupId: string;
  plcLinkedAt: number;
}

export function videoActivityPlcLink(input: {
  plcId: string | undefined;
  syncGroupId: string | undefined;
  activityId: string;
  now: number;
}): VideoActivityPlcLink | undefined {
  if (!input.plcId) return undefined;
  return {
    plcId: input.plcId,
    syncGroupId: input.syncGroupId ?? input.activityId,
    linkedAt: input.now,
  };
}

export function videoActivityPlcSessionFields(
  link: VideoActivityPlcLink | undefined
): VideoActivityPlcSessionFields | Record<string, never> {
  return link
    ? {
        plcId: link.plcId,
        syncGroupId: link.syncGroupId,
        plcLinkedAt: link.linkedAt,
      }
    : {};
}

export interface ShownPlcKinds {
  flashcards: boolean;
  videoResults: boolean;
}

export function isShownPlcKind(
  kind: string | undefined,
  shown: ShownPlcKinds
): boolean {
  if (kind === 'flashcard-check') return shown.flashcards;
  if (kind === 'video-activity') return shown.videoResults;
  return true;
}

export function withShownPlcKinds<T extends { kind?: string }>(
  list: T[],
  shown: ShownPlcKinds
): T[] {
  return list.every((item) => isShownPlcKind(item.kind, shown))
    ? list
    : list.filter((item) => isShownPlcKind(item.kind, shown));
}
