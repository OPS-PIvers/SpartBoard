import { isTourStepIndex } from '@/components/tours/web/extensionProtocol';
import type { SavedPosition } from './playback/savedPosition';
import type { TourFailure } from './spartboardApi';

export interface ListedTour {
  id: string;
  title: string;
  host: string;
  steps: number;
  version: number;
}

export interface TourListCache {
  at: number;
  tours: ListedTour[];
  admin: boolean;
}

export type TourListReply =
  { ok: true; list: TourListCache } | { ok: false; why: TourFailure };

export const TOUR_LIST_KEY = 'wt:list';
export const TOUR_LIST_ALARM = 'wt:list-refresh';
export const TOUR_LIST_REFRESH_MINUTES = 6 * 60;
const MAX_TOURS = 500;
const MAX_TITLE = 500;

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

export function parseTourList(raw: unknown, now: number): TourListCache {
  const tours = isObj(raw) && Array.isArray(raw.tours) ? raw.tours : [];
  return {
    at: now,
    admin: isObj(raw) && raw.admin === true,
    tours: tours
      .filter(
        (t): t is ListedTour =>
          isObj(t) &&
          typeof t.id === 'string' &&
          typeof t.title === 'string' &&
          typeof t.host === 'string' &&
          t.host !== '' &&
          Number.isInteger(t.steps) &&
          Number.isInteger(t.version)
      )
      .slice(0, MAX_TOURS)
      .map(({ id, title, host, steps, version }) => ({
        id,
        title: title.slice(0, MAX_TITLE),
        host: host.toLowerCase(),
        steps,
        version,
      })),
  };
}

export function pageHost(url: string | undefined): string {
  if (!url || !/^https?:\/\//.test(url)) return '';
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}

export function badgeFor(
  tours: readonly ListedTour[],
  url: string | undefined
): string {
  const host = pageHost(url);
  if (!host) return '';
  const count = tours.filter((t) => t.host === host).length;
  return count === 0 ? '' : count > 99 ? '99+' : String(count);
}

const byTitle = (a: ListedTour, b: ListedTour) =>
  a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });

export function toursForPanel(
  tours: readonly ListedTour[],
  host: string,
  query: string
): { here: ListedTour[]; others: ListedTour[] } {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (t: ListedTour) => {
    const hay = `${t.title} ${t.host}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const found = tours.filter(matches);
  return {
    here: found.filter((t) => host !== '' && t.host === host).sort(byTitle),
    others: found.filter((t) => host === '' || t.host !== host).sort(byTitle),
  };
}

export type TourPanelMessage =
  | { type: 'tours/list'; refresh: boolean; ask: boolean }
  | {
      type: 'tours/start';
      setId: string;
      tabId: number | null;
      stepIndex?: number;
    }
  | { type: 'tours/saved' }
  | { type: 'tours/steps'; setId: string }
  | { type: 'tours/update' };

export type TourSavedReply =
  | { ok: true; saved: Record<string, SavedPosition> }
  | { ok: false; why: TourFailure };

export type TourStartReply = { ok: true } | { ok: false; why: TourFailure };

const SET_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function parseTourPanelMessage(msg: unknown): TourPanelMessage | null {
  if (!isObj(msg)) return null;
  if (
    msg.type === 'tours/list' &&
    typeof msg.refresh === 'boolean' &&
    (msg.ask === undefined || typeof msg.ask === 'boolean')
  )
    return { type: 'tours/list', refresh: msg.refresh, ask: msg.ask === true };
  if (msg.type === 'tours/saved') return { type: 'tours/saved' };
  if (msg.type === 'tours/update') return { type: 'tours/update' };
  if (
    msg.type === 'tours/start' &&
    typeof msg.setId === 'string' &&
    SET_ID.test(msg.setId) &&
    (msg.tabId === null || Number.isInteger(msg.tabId)) &&
    (msg.stepIndex === undefined || isTourStepIndex(msg.stepIndex))
  )
    return {
      type: 'tours/start',
      setId: msg.setId,
      tabId: msg.tabId as number | null,
      ...(msg.stepIndex !== undefined ? { stepIndex: msg.stepIndex } : {}),
    };
  if (
    msg.type === 'tours/steps' &&
    typeof msg.setId === 'string' &&
    SET_ID.test(msg.setId)
  )
    return { type: 'tours/steps', setId: msg.setId };
  return null;
}
