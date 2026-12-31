import type { ApiResult } from '../spartboardApi';
import type {
  ImportSendReply,
  ImportSendRequest,
  ImportStatusReply,
} from '@/functions/src/shared/import/contract';
import { isUrlBlocked } from '@/functions/src/shared/import/sendBlockList';
import { schoologyPage } from '../schoology/page';
import {
  parseSendPageMessage,
  parseSendPanelMessage,
  type PanelReply,
  type SendReply,
  type SendStateReply,
  type SendTabMessage,
} from './messages';
import { buttonShown, siteOf, withHidden, type SendSettings } from './settings';

export const SEND_STATUS_KEY = 'importSendStatus';
const STATUS_MINUTES = 30;
const FAILED_STATUS_MINUTES = 5;

export interface SendStatusCache {
  enabled: boolean;
  blockPatterns: string[];
  at: number;
  failed?: boolean;
}

export interface SendBoardTab {
  id: number;
  windowId: number;
  origin: string;
  path?: string;
  ready: boolean;
}

export interface SendWorkerDeps {
  origins: readonly string[];
  isStaff: () => Promise<boolean>;
  status: () => Promise<ApiResult<ImportStatusReply>>;
  send: (request: ImportSendRequest) => Promise<ApiResult<ImportSendReply>>;
  loadStatus: () => Promise<SendStatusCache | undefined>;
  saveStatus: (status: SendStatusCache) => Promise<void>;
  loadSettings: () => Promise<SendSettings>;
  saveSettings: (settings: SendSettings) => Promise<void>;
  inject: (tabId: number) => Promise<boolean>;
  tell: (tabId: number, message: SendTabMessage) => Promise<void>;
  tabUrl: (tabId: number) => Promise<string | undefined>;
  syncMenu: (on: boolean) => Promise<void>;
  schoologyEnabled: () => Promise<boolean>;
  boardTabs: () => Promise<SendBoardTab[]>;
  focus: (tab: SendBoardTab) => Promise<void>;
  askForInbox: (tabId: number) => Promise<boolean>;
  navigate: (tabId: number, url: string) => Promise<void>;
  openTab: (url: string) => Promise<void>;
  now: () => number;
}

export const INBOX_PARAM = 'importInbox';

export function createSendWorker(deps: SendWorkerDeps) {
  let menuOn: boolean | null = null;

  let asking: Promise<SendStatusCache> | null = null;

  async function fetchStatus(
    cached: SendStatusCache | undefined
  ): Promise<SendStatusCache> {
    const result = await deps.status();
    const fresh: SendStatusCache = result.ok
      ? {
          enabled: result.value.enabled && result.value.hasAccount,
          blockPatterns:
            result.value.enabled && Array.isArray(result.value.blockPatterns)
              ? result.value.blockPatterns.filter((p) => typeof p === 'string')
              : [],
          at: deps.now(),
        }
      : {
          enabled: result.why === 'offline' && (cached?.enabled ?? false),
          blockPatterns: cached?.blockPatterns ?? [],
          at: deps.now(),
          failed: true,
        };
    await deps.saveStatus(fresh);
    return fresh;
  }

  async function status(): Promise<SendStatusCache> {
    if (!(await deps.isStaff()))
      return { enabled: false, blockPatterns: [], at: deps.now() };
    const cached = await deps.loadStatus();
    const ttl =
      (cached?.failed ? FAILED_STATUS_MINUTES : STATUS_MINUTES) * 60_000;
    if (cached && deps.now() - cached.at < ttl) return cached;
    asking ??= fetchStatus(cached).finally(() => {
      asking = null;
    });
    return asking;
  }

  async function syncMenu(on: boolean) {
    if (menuOn === on) return;
    menuOn = on;
    await deps.syncMenu(on).catch(() => undefined);
  }

  const isSpartBoard = (url: string) =>
    deps.origins.some((o) => url === o || url.startsWith(`${o}/`));

  async function stateFor(url: string | undefined): Promise<SendStateReply> {
    const s = await status();
    void syncMenu(s.enabled);
    if (!s.enabled || !url || isSpartBoard(url))
      return { enabled: false, blocked: false, show: false, schoology: false };
    const blocked = isUrlBlocked(url, s.blockPatterns);
    const show = !blocked && buttonShown(await deps.loadSettings(), url);
    const schoology =
      !blocked &&
      !!schoologyPage(url) &&
      (await deps.schoologyEnabled().catch(() => false));
    return { enabled: true, blocked, show, schoology };
  }

  async function navigated(tabId: number, frameId: number, url: string) {
    if (frameId !== 0 || !siteOf(url)) return;
    const state = await stateFor(url);
    if (state.show) await deps.inject(tabId);
  }

  async function changedInPlace(tabId: number, frameId: number, url: string) {
    if (frameId !== 0) return;
    const told = await deps.tell(tabId, { type: 'send/recheck' }).then(
      () => true,
      () => false
    );
    if (!told) await navigated(tabId, frameId, url);
  }

  async function sendFromBrowser(
    tabId: number,
    frame?: { url: string; selectionText?: string }
  ): Promise<boolean> {
    const url = await deps.tabUrl(tabId);
    const state = await stateFor(url);
    if (!state.enabled) return false;
    const s = await status();
    const blocked =
      state.blocked || (!!frame && isUrlBlocked(frame.url, s.blockPatterns));
    const text = frame?.selectionText?.trim();
    if (!(await deps.inject(tabId))) return false;
    await deps
      .tell(tabId, {
        type: 'send/now',
        blocked,
        ...(text && !blocked ? { selectionText: text } : {}),
      })
      .catch(() => undefined);
    return true;
  }

  async function openInbox(): Promise<void> {
    const [tab] = await deps.boardTabs();
    if (!tab) {
      await deps.openTab(`${deps.origins[0]}/?${INBOX_PARAM}=1`);
      return;
    }
    await deps.focus(tab);
    const handled =
      tab.ready && (await deps.askForInbox(tab.id).catch(() => false));
    if (handled) return;
    if (tab.path !== undefined && tab.path !== '/')
      await deps.openTab(`${tab.origin}/?${INBOX_PARAM}=1`);
    else await deps.navigate(tab.id, `${tab.origin}/?${INBOX_PARAM}=1`);
  }

  async function sendPage(
    request: ImportSendRequest,
    senderUrl: string | undefined
  ): Promise<SendReply> {
    const state = await stateFor(senderUrl);
    if (!state.enabled) return { ok: false, why: 'no-access' };
    const s = await status();
    if (state.blocked || isUrlBlocked(request.url, s.blockPatterns))
      return { ok: false, why: 'blocked' };
    const result = await deps.send(request);
    return result.ok
      ? { ok: true, blocks: result.value.blocks, images: result.value.images }
      : result;
  }

  function message(
    raw: unknown,
    senderUrl: string | undefined
  ): Promise<SendStateReply | SendReply | { ok: true }> | null {
    const msg = parseSendPageMessage(raw);
    if (!msg) return null;
    if (msg.type === 'send/state') return stateFor(senderUrl);
    if (msg.type === 'send/open')
      return openInbox().then(() => ({ ok: true as const }));
    return sendPage(msg.request, senderUrl);
  }

  function panel(raw: unknown): Promise<PanelReply> | null {
    const msg = parseSendPanelMessage(raw);
    if (!msg) return null;
    const run = async (): Promise<PanelReply> => {
      if (msg.action === 'send')
        return { ok: await sendFromBrowser(msg.tabId) };
      const settings = await deps.loadSettings();
      if (msg.action === 'set') {
        let next = settings;
        if (msg.showOnPages !== undefined)
          next = { ...next, showOnPages: msg.showOnPages };
        const host = msg.host ? siteOf(`https://${msg.host}/`) : null;
        if (host && msg.hidden !== undefined)
          next = withHidden(next, host, msg.hidden);
        await deps.saveSettings(next);
        const url =
          msg.tabId === undefined ? undefined : await deps.tabUrl(msg.tabId);
        if (msg.tabId !== undefined && url) await navigated(msg.tabId, 0, url);
        return { ok: true };
      }
      const url = msg.tabId === null ? undefined : await deps.tabUrl(msg.tabId);
      const state = await stateFor(url);
      const s = await status();
      const host = url && !isSpartBoard(url) ? siteOf(url) : null;
      return {
        enabled: s.enabled,
        showOnPages: settings.showOnPages,
        host,
        hiddenHere: !!host && settings.hiddenHosts.includes(host),
        blocked: state.blocked,
      };
    };
    return run();
  }

  return {
    status,
    stateFor,
    navigated,
    changedInPlace,
    sendFromBrowser,
    message,
    panel,
    openInbox,
  };
}
