import type { ApiFailure } from '../spartboardApi';
import type { ImportSendRequest } from '@/functions/src/shared/import/contract';

export const SEND_CONTENT_FILE = 'send.js';
export const SEND_HOST_ID = 'spartboard-send';
export const IMPORT_INBOX_EVENT = 'spartboard:import-inbox';

export type SendPageMessage =
  | { type: 'send/state' }
  | { type: 'send/page'; request: ImportSendRequest }
  | { type: 'send/open' };

export type SendTabMessage =
  | { type: 'send/now'; blocked: boolean; selectionText?: string }
  /** The page's address changed in place; ask for the state again. */
  | { type: 'send/recheck' };

export type SendPanelMessage =
  | { type: 'send/panel'; action: 'state'; tabId: number | null }
  | {
      type: 'send/panel';
      action: 'set';
      tabId?: number;
      showOnPages?: boolean;
      host?: string;
      hidden?: boolean;
    }
  | { type: 'send/panel'; action: 'send'; tabId: number };

export interface SendStateReply {
  enabled: boolean;
  blocked: boolean;
  show: boolean;
  schoology: boolean;
}

export type SendReply =
  | { ok: true; blocks: number; images: number }
  | { ok: false; why: ApiFailure | 'blocked'; message?: string };

export interface PanelStateReply {
  enabled: boolean;
  showOnPages: boolean;
  host: string | null;
  hiddenHere: boolean;
  blocked: boolean;
}

export type PanelReply = PanelStateReply | { ok: boolean };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

export function parseSendPageMessage(raw: unknown): SendPageMessage | null {
  if (!isObject(raw)) return null;
  if (raw.type === 'send/state') return { type: 'send/state' };
  if (raw.type === 'send/open') return { type: 'send/open' };
  if (raw.type === 'send/page' && isObject(raw.request))
    return {
      type: 'send/page',
      request: raw.request as unknown as ImportSendRequest,
    };
  return null;
}

export function parseSendTabMessage(raw: unknown): SendTabMessage | null {
  if (!isObject(raw)) return null;
  if (raw.type === 'send/now')
    return {
      type: 'send/now',
      blocked: raw.blocked === true,
      ...(typeof raw.selectionText === 'string' && raw.selectionText.trim()
        ? { selectionText: raw.selectionText }
        : {}),
    };
  if (raw.type === 'send/recheck') return { type: 'send/recheck' };
  return null;
}

const tabIdOf = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;

export function parseSendPanelMessage(raw: unknown): SendPanelMessage | null {
  if (!isObject(raw) || raw.type !== 'send/panel') return null;
  if (raw.action === 'state')
    return { type: 'send/panel', action: 'state', tabId: tabIdOf(raw.tabId) };
  if (raw.action === 'send') {
    const tabId = tabIdOf(raw.tabId);
    return tabId === null
      ? null
      : { type: 'send/panel', action: 'send', tabId };
  }
  if (raw.action === 'set') {
    const tabId = tabIdOf(raw.tabId);
    return {
      type: 'send/panel',
      action: 'set',
      ...(tabId === null ? {} : { tabId }),
      ...(typeof raw.showOnPages === 'boolean'
        ? { showOnPages: raw.showOnPages }
        : {}),
      ...(typeof raw.host === 'string' && typeof raw.hidden === 'boolean'
        ? { host: raw.host, hidden: raw.hidden }
        : {}),
    };
  }
  return null;
}
