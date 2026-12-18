import { useSyncExternalStore } from 'react';
import type { GuidedLearningSet, GuidedLearningTourBinding } from '@/types';
import type { TourSlots } from '@/components/tours/tourSession';
import type { RecordedPlacement } from '@/components/widgets/GuidedLearning/components/recorder/resolveAnchor';
import type { TourOrigin } from '@/components/tours/tourState';

export interface TourEditRequest {
  setId: string;
  stepId?: string;
  origin?: TourOrigin;
}

export const TOUR_EDIT_EVENT = 'spart:edit-tour';

export function requestEditTour(req: TourEditRequest): void {
  window.dispatchEvent(
    new CustomEvent<TourEditRequest>(TOUR_EDIT_EVENT, { detail: req })
  );
}

export interface TourEditTarget {
  set: GuidedLearningSet;
  selected: number;
  replay: number;
  readAloud: boolean;
  recording?: boolean;
  retake?: { stepId: string; n: number };
  v2?: boolean;
  picking?: boolean;
  paused?: boolean;
  adopt?: { slots: Record<number, string>; n: number };
}

export interface TourEditPlayback {
  index: number;
  anchor: 'idle' | 'searching' | 'found' | 'missing';
  rect: { x: number; y: number; w: number; h: number } | null;
  jumping: boolean;
  blocked: boolean;
  missing: readonly string[];
  slots: TourSlots;
}

export const IDLE_PLAYBACK: TourEditPlayback = {
  index: 0,
  anchor: 'idle',
  rect: null,
  jumping: false,
  blocked: false,
  missing: [],
  slots: {},
};

const createStore = <T>(initial: T) => {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
};

const target = createStore<TourEditTarget | null>(null);
const playback = createStore<TourEditPlayback>(IDLE_PLAYBACK);

export const getTourEdit = target.get;
export const setTourEdit = target.set;

export const clearTourEdit = (): void => {
  target.set(null);
  playback.set(IDLE_PLAYBACK);
};

export const selectTourEditStep = (index: number): void => {
  const current = target.get();
  if (!current) return;
  const max = Math.max(current.set.steps.length - 1, 0);
  const selected = Math.min(Math.max(index, 0), max);
  if (selected !== current.selected) target.set({ ...current, selected });
};

export const replayTourEditFromStart = (): void => {
  const current = target.get();
  if (!current) return;
  target.set({ ...current, selected: 0, replay: current.replay + 1 });
};

export const setTourEditRecording = (recording: boolean): void => {
  const current = target.get();
  if (!current || !!current.recording === recording) return;
  target.set({ ...current, recording });
};

export const setTourEditPicking = (picking: boolean): void => {
  const current = target.get();
  if (!current?.v2 || !!current.picking === picking) return;
  target.set({ ...current, picking });
};

export const setTourEditPaused = (paused: boolean): void => {
  const current = target.get();
  if (!current?.v2 || !!current.paused === paused) return;
  target.set({ ...current, paused });
};

export const resumeTourEdit = (slots?: Record<number, string>): void => {
  const current = target.get();
  if (!current) return;
  target.set({
    ...current,
    paused: false,
    ...(slots ? { adopt: { slots, n: (current.adopt?.n ?? 0) + 1 } } : {}),
  });
};

export const useTourEditTarget = (): TourEditTarget | null =>
  useSyncExternalStore(target.subscribe, target.get, target.get);

export const getTourEditPlayback = playback.get;

const sameRect = (a: TourEditPlayback['rect'], b: TourEditPlayback['rect']) =>
  a === b ||
  (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

export const reportTourEditPlayback = (next: TourEditPlayback): void => {
  const prev = playback.get();
  if (
    prev.index === next.index &&
    prev.anchor === next.anchor &&
    prev.jumping === next.jumping &&
    prev.blocked === next.blocked &&
    sameRect(prev.rect, next.rect) &&
    prev.missing.join() === next.missing.join() &&
    JSON.stringify(prev.slots) === JSON.stringify(next.slots)
  )
    return;
  playback.set(next);
};

export const subscribeTourEditPlayback = playback.subscribe;

export const useTourEditPlayback = (): TourEditPlayback =>
  useSyncExternalStore(playback.subscribe, playback.get, playback.get);

export const retakeTourEditThumbnail = (stepId: string): void => {
  const current = target.get();
  if (!current) return;
  target.set({
    ...current,
    retake: { stepId, n: (current.retake?.n ?? 0) + 1 },
  });
};

export interface TourEditShot {
  stepId: string;
  tour: GuidedLearningTourBinding;
  frame: Blob;
  placement?: RecordedPlacement;
}

const shotListeners = new Set<(shot: TourEditShot) => void>();

export const reportTourEditShot = (shot: TourEditShot): void =>
  shotListeners.forEach((l) => l(shot));

export const onTourEditShot = (
  listener: (shot: TourEditShot) => void
): (() => void) => {
  shotListeners.add(listener);
  return () => {
    shotListeners.delete(listener);
  };
};
