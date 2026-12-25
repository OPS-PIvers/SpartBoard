import { useSyncExternalStore } from 'react';

export interface TourStartRequest {
  setId: string;
  fromStep?: number;
  fromStepId?: string;
  draft?: boolean;
  chain?: 'getting-started';
}

export const TOUR_START_EVENT = 'spart:start-tour';

let tourRunning = false;

export function requestStartTour(req: TourStartRequest): void {
  window.dispatchEvent(
    new CustomEvent<TourStartRequest>(TOUR_START_EVENT, { detail: req })
  );
}

const runningListeners = new Set<() => void>();

export const setTourRunning = (running: boolean): void => {
  if (tourRunning === running) return;
  tourRunning = running;
  runningListeners.forEach((fn) => fn());
};

export const isTourRunning = (): boolean => tourRunning;

export const subscribeTourRunning = (fn: () => void): (() => void) => {
  runningListeners.add(fn);
  return () => {
    runningListeners.delete(fn);
  };
};

export const useTourRunning = (): boolean =>
  useSyncExternalStore(subscribeTourRunning, isTourRunning, isTourRunning);

export const TOUR_RECORD_EVENT = 'spart:record-tour';

export type TourOrigin = 'help-center' | 'widget' | 'subs' | 'students';

export interface TourRecordRequest {
  origin: TourOrigin;
}

const originOf = (value: unknown): TourOrigin =>
  value === 'help-center' || value === 'subs' || value === 'students'
    ? value
    : 'widget';

export function requestRecordTour(origin?: TourOrigin): void {
  window.dispatchEvent(
    new CustomEvent<TourRecordRequest>(TOUR_RECORD_EVENT, {
      detail: { origin: originOf(origin) },
    })
  );
}

export const recordOriginOf = (event: Event): TourOrigin =>
  originOf((event as CustomEvent<TourRecordRequest | null>).detail?.origin);

export const HELP_CENTER_OPEN_EVENT = 'spart:open-help-center';

export interface HelpCenterOpenRequest {
  selectId?: string;
}

export function requestOpenHelpCenter(req: HelpCenterOpenRequest = {}): void {
  window.dispatchEvent(
    new CustomEvent<HelpCenterOpenRequest>(HELP_CENTER_OPEN_EVENT, {
      detail: req,
    })
  );
}

export const TOUR_DOCK_EVENT = 'spart-tour-dock';

export interface TourDockRequest {
  expanded: boolean;
}
