import {
  focusPageUrl,
  isBlockedUrl,
  isBlocking,
  isFocusPage,
  isLocking,
  lockAllowedHosts,
  parkedUrl,
  returnPlan,
  tabsToPark,
  tabsToRestore,
  type TabInfo,
} from './enforce';
import type { FocusLocalState } from './focusState';
import {
  coverCopyFor,
  FOCUS_FULLSCREEN_MESSAGE,
  showPageNotice,
  type PageNoticeKind,
} from './pageNotice';

export const FOCUS_ALLOW_RULE_ID = 7001;
export const FOCUS_BLOCK_RULE_ID = 7002;
const LOCK_KEY = 'focusLock';
const SAME_TRY_MS = 3_000;
const TAB_KEY_PREFIX = 'focusTab:';
const OPENED_KEY_PREFIX = 'focusOpened:';
const SPENT_KEY_PREFIX = 'focusBlankSpent:';
const STUDENT_TRANSITIONS = new Set([
  'typed',
  'auto_bookmark',
  'generated',
  'keyword',
  'keyword_generated',
  'reload',
]);
const isBlank = (url: string) =>
  /^about:blank/i.test(url) && !/^about:blank#blocked/i.test(url);
const RESTORING_MS = 10_000;

interface LockRecord {
  sessionId: string;
  windows: Record<string, string>;
}

const COVERED_KEY = 'focusCovered';

const isFull = (state: string | undefined) =>
  state === chrome.windows.WindowState.FULLSCREEN ||
  state === chrome.windows.WindowState.LOCKED_FULLSCREEN;

const restoredState = (prev: string): chrome.windows.WindowState => {
  const { WindowState } = chrome.windows;
  if (prev === 'minimized') return WindowState.MINIMIZED;
  if (prev === 'normal') return WindowState.NORMAL;
  return WindowState.MAXIMIZED;
};

export async function ownPageUrls(): Promise<Map<number, string>> {
  const contexts = await chrome.runtime
    .getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] })
    .catch(() => []);
  return new Map(
    contexts
      .filter((c) => c.tabId >= 0 && c.documentUrl)
      .map((c) => [c.tabId, c.documentUrl ?? ''])
  );
}

export async function topFrameUrl(tabId: number): Promise<string> {
  try {
    return (
      (await chrome.webNavigation.getFrame({ tabId, frameId: 0 }))?.url ?? ''
    );
  } catch {
    return '';
  }
}

const markedTabIds = (all: Record<string, unknown>, prefix: string) =>
  new Set(
    Object.keys(all)
      .filter((k) => k.startsWith(prefix))
      .map((k) => Number(k.slice(prefix.length)))
  );

const isPopupWindow = (windowId: number | undefined) =>
  windowId === undefined
    ? Promise.resolve(false)
    : chrome.windows
        .get(windowId)
        .then((w) => w.type === chrome.windows.WindowType.POPUP)
        .catch(() => false);

const allTabs = async (): Promise<TabInfo[]> => {
  const [tabs, own, marks] = await Promise.all([
    chrome.tabs.query({}),
    ownPageUrls(),
    chrome.storage.session.get(null).catch(() => ({})),
  ]);
  const opened = markedTabIds(marks, OPENED_KEY_PREFIX);
  const spent = markedTabIds(marks, SPENT_KEY_PREFIX);
  const out = await Promise.all(
    tabs.map(async (t): Promise<TabInfo | null> => {
      if (t.id === undefined || t.id === chrome.tabs.TAB_ID_NONE) return null;
      return {
        id: t.id,
        windowId: t.windowId,
        url:
          t.pendingUrl || t.url || own.get(t.id) || (await topFrameUrl(t.id)),
        active: t.active,
        lastAccessed: t.lastAccessed ?? 0,
        opened:
          (await isPopupWindow(t.windowId)) ||
          (!spent.has(t.id) &&
            (t.openerTabId !== undefined || opened.has(t.id))),
      };
    })
  );
  return out.filter((t): t is TabInfo => t !== null);
};

function lockRules(
  state: FocusLocalState,
  origins: readonly string[]
): chrome.declarativeNetRequest.Rule[] {
  const { ResourceType, RuleActionType } = chrome.declarativeNetRequest;
  return [
    {
      id: FOCUS_ALLOW_RULE_ID,
      priority: 2,
      action: { type: RuleActionType.ALLOW },
      condition: {
        requestDomains: lockAllowedHosts(state, origins),
        resourceTypes: [ResourceType.MAIN_FRAME],
      },
    },
    {
      id: FOCUS_BLOCK_RULE_ID,
      priority: 1,
      action: { type: RuleActionType.BLOCK },
      condition: { resourceTypes: [ResourceType.MAIN_FRAME] },
    },
  ];
}

const sameRules = (
  a: chrome.declarativeNetRequest.Rule[],
  b: chrome.declarativeNetRequest.Rule[]
) => {
  const key = (rules: chrome.declarativeNetRequest.Rule[]) =>
    JSON.stringify(
      [...rules]
        .sort((x, y) => x.id - y.id)
        .map((r) => [r.id, r.priority, r.action.type, r.condition])
    );
  return key(a) === key(b);
};

async function setLockRules(rules: chrome.declarativeNetRequest.Rule[]) {
  const ours = (await chrome.declarativeNetRequest.getSessionRules()).filter(
    (r) => r.id === FOCUS_ALLOW_RULE_ID || r.id === FOCUS_BLOCK_RULE_ID
  );
  if (sameRules(ours, rules)) return;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [FOCUS_ALLOW_RULE_ID, FOCUS_BLOCK_RULE_ID],
    addRules: rules,
  });
}

function uiLanguage(): string | undefined {
  try {
    return chrome.i18n.getUILanguage();
  } catch {
    return undefined;
  }
}

async function inject(tabId: number, kind: PageNoticeKind) {
  const cover = coverCopyFor(uiLanguage());
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: showPageNotice,
      args: [
        kind,
        cover.notice,
        cover.title,
        cover.text,
        FOCUS_FULLSCREEN_MESSAGE,
      ],
    })
    // Browser pages, the Web Store and other extensions can't be scripted; nothing to cover there.
    .catch(() => undefined);
}

const lastNormalWindow = () =>
  chrome.windows
    .getLastFocused({ windowTypes: [chrome.windows.WindowType.NORMAL] })
    .catch(() => undefined);

export function createChromeEnforcer(deps: {
  origins: readonly string[];
  load(): Promise<FocusLocalState | undefined>;
  now(): number;
}) {
  const base = chrome.runtime.getURL('focus/index.html');
  const ownPages = chrome.runtime.getURL('');
  const noticeOnLoad = new Set<number>();
  const loadCovered = async () => {
    const value = (await chrome.storage.session.get(COVERED_KEY))[COVERED_KEY];
    return Array.isArray(value)
      ? value.filter((v): v is number => typeof v === 'number')
      : [];
  };
  const recent = new Map<number, { url: string; at: number }>();
  const restoring = new Map<number, { url: string; at: number }>();

  const openedNow = new Set<number>();
  const spentNow = new Set<number>();
  const mayShowBlank = async (tabId: number) => {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (await isPopupWindow(tab?.windowId)) return true;
    if (spentNow.has(tabId)) return false;
    const spentKey = `${SPENT_KEY_PREFIX}${tabId}`;
    if ((await chrome.storage.session.get(spentKey))[spentKey]) return false;
    if (openedNow.has(tabId)) return true;
    const key = `${OPENED_KEY_PREFIX}${tabId}`;
    if ((await chrome.storage.session.get(key))[key]) return true;
    return tab?.openerTabId !== undefined;
  };

  const rememberTab = (tabId: number, url: string) =>
    chrome.storage.session.set({ [`${TAB_KEY_PREFIX}${tabId}`]: url });
  const rememberedTab = async (tabId: number) => {
    const key = `${TAB_KEY_PREFIX}${tabId}`;
    const value = (await chrome.storage.session.get(key))[key];
    return typeof value === 'string' ? value : undefined;
  };
  const forgetTabs = async () => {
    const all = await chrome.storage.session.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(TAB_KEY_PREFIX));
    if (keys.length) await chrome.storage.session.remove(keys);
  };

  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(step: () => Promise<T>): Promise<T> => {
    const next = queue.then(step, step);
    queue = next.catch(() => undefined);
    return next;
  };

  const loadLock = async () =>
    (await chrome.storage.session.get(LOCK_KEY))[LOCK_KEY] as
      LockRecord | undefined;

  const fullscreen = async (windowId: number, lock: LockRecord) => {
    const win = await chrome.windows.get(windowId).catch(() => undefined);
    if (!win || win.type !== chrome.windows.WindowType.NORMAL) return;
    if (isFull(win.state)) return;
    lock.windows[String(windowId)] ??= win.state ?? 'normal';
    await chrome.storage.session.set({ [LOCK_KEY]: lock });
    await chrome.windows
      .update(windowId, { state: chrome.windows.WindowState.FULLSCREEN })
      .catch(() => undefined);
  };

  const cover = async () => {
    const state = await deps.load();
    const win = isLocking(state, deps.now())
      ? await lastNormalWindow()
      : undefined;
    const needs = win !== undefined && !isFull(win.state);
    const covered = await loadCovered();
    if (needs && win.id !== undefined) {
      const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
      if (tab?.id !== undefined && tab.url !== undefined) {
        if (!covered.includes(tab.id))
          await chrome.storage.session.set({
            [COVERED_KEY]: [...covered, tab.id],
          });
        await inject(tab.id, 'cover');
      }
      return;
    }
    if (!covered.length) return;
    await chrome.storage.session.remove(COVERED_KEY);
    await Promise.all(covered.map((id) => inject(id, 'none')));
  };

  const releaseLock = async () => {
    const lock = await loadLock();
    if (!lock) return;
    await chrome.storage.session.remove(LOCK_KEY);
    for (const [id, prev] of Object.entries(lock.windows)) {
      const win = await chrome.windows.get(Number(id)).catch(() => undefined);
      if (win?.state === chrome.windows.WindowState.FULLSCREEN)
        await chrome.windows
          .update(win.id ?? Number(id), { state: restoredState(prev) })
          .catch(() => undefined);
    }
    const tabs = await allTabs();
    await chrome.storage.session.remove(COVERED_KEY);
    await Promise.all(
      tabs
        .filter((t) => /^https?:/.test(t.url))
        .map((t) => inject(t.id, 'none'))
    );
  };

  const sync = async (state: FocusLocalState | null | undefined) => {
    if (state === undefined) return;
    const now = deps.now();
    const blocking = isBlocking(state, now) ? state : null;
    const locking = isLocking(state, now) ? state : null;
    if (locking) await setLockRules(lockRules(locking, deps.origins));
    else await setLockRules([]);
    const tabs = await allTabs();
    for (const t of tabsToRestore(
      tabs,
      blocking,
      deps.origins,
      base,
      ownPages
    )) {
      restoring.set(t.id, { url: t.url, at: deps.now() });
      await chrome.tabs.update(t.id, { url: t.url }).catch(() => undefined);
    }
    if (blocking) {
      const allowed = tabs.filter(
        (t) =>
          /^https?:/i.test(t.url) &&
          !isBlockedUrl(t.url, blocking, deps.origins, ownPages)
      );
      if (allowed.length)
        await chrome.storage.session.set(
          Object.fromEntries(
            allowed.map((t) => [`${TAB_KEY_PREFIX}${t.id}`, t.url])
          )
        );
    }
    if (blocking)
      for (const t of tabsToPark(tabs, blocking, deps.origins, ownPages)) {
        const parked = /^https?:/i.test(t.url)
          ? parkedUrl(base, t.url)
          : focusPageUrl(base, true);
        await rememberTab(t.id, parked);
        await chrome.tabs.update(t.id, { url: parked }).catch(() => undefined);
      }
    else await forgetTabs();
    if (!locking) {
      await releaseLock();
      await cover();
      return;
    }
    const lock = await loadLock();
    if (lock?.sessionId !== locking.session.sessionId) {
      const fresh: LockRecord = {
        sessionId: locking.session.sessionId,
        windows: lock?.windows ?? {},
      };
      await chrome.storage.session.set({ [LOCK_KEY]: fresh });
      const win = await lastNormalWindow();
      if (win?.id !== undefined) await fullscreen(win.id, fresh);
    }
    await cover();
  };

  const tabQueues = new Map<number, Promise<unknown>>();
  const perTab = <T>(tabId: number, step: () => Promise<T>): Promise<T> => {
    const next = (tabQueues.get(tabId) ?? Promise.resolve()).then(step, step);
    const tail = next.catch(() => undefined);
    tabQueues.set(tabId, tail);
    void tail.then(() => {
      if (tabQueues.get(tabId) === tail) tabQueues.delete(tabId);
    });
    return next;
  };

  const navigated = async (
    tabId: number,
    url: string,
    currentUrl: string | undefined,
    committed: boolean,
    transition?: string
  ): Promise<boolean> => {
    if (
      committed &&
      !spentNow.has(tabId) &&
      (!isBlank(url) || STUDENT_TRANSITIONS.has(transition ?? ''))
    ) {
      spentNow.add(tabId);
      await chrome.storage.session
        .set({ [`${SPENT_KEY_PREFIX}${tabId}`]: true })
        .catch(() => undefined);
    }
    const state = await deps.load();
    const now = deps.now();
    if (!isBlocking(state, now)) return false;
    const restore = restoring.get(tabId);
    if (restore && restore.url === url && now - restore.at < RESTORING_MS) {
      if (committed) restoring.delete(tabId);
      return false;
    }
    const opened = isBlank(url) && (await mayShowBlank(tabId));
    if (!isBlockedUrl(url, state, deps.origins, ownPages, opened)) {
      if (committed && /^https?:/i.test(url)) await rememberTab(tabId, url);
      return false;
    }
    const last = recent.get(tabId);
    const counted = !(last && last.url === url && now - last.at < SAME_TRY_MS);
    recent.set(tabId, { url, at: now });
    const own = (await ownPageUrls()).get(tabId);
    const back =
      own !== undefined && isFocusPage(own, base)
        ? own
        : currentUrl &&
            !isBlockedUrl(currentUrl, state, deps.origins, ownPages) &&
            /^https?:/i.test(currentUrl)
          ? currentUrl
          : await rememberedTab(tabId);
    const plan = returnPlan(
      tabId,
      back,
      await allTabs(),
      state,
      deps.origins,
      base
    );
    if (plan.kind === 'reload') {
      noticeOnLoad.add(plan.tabId);
      await chrome.tabs
        .update(plan.tabId, { url: plan.url })
        .catch(() => undefined);
    } else if (plan.kind === 'focus-page') {
      await chrome.tabs
        .update(plan.tabId, { url: focusPageUrl(base, true) })
        .catch(() => undefined);
    } else {
      const to = (await ownPageUrls()).get(plan.toTabId);
      if (to !== undefined && isFocusPage(to, base))
        await chrome.tabs
          .update(plan.toTabId, { url: focusPageUrl(base, true), active: true })
          .catch(() => undefined);
      else {
        await chrome.tabs
          .update(plan.toTabId, { active: true })
          .catch(() => undefined);
        await inject(plan.toTabId, 'notice');
      }
      await chrome.windows
        .update(plan.toWindowId, { focused: true })
        .catch(() => undefined);
      await chrome.tabs.remove(plan.closeTabId).catch(() => undefined);
    }
    return counted;
  };

  return {
    sync: (state: FocusLocalState | null | undefined) =>
      serial(() => sync(state)),
    navigated: (
      tabId: number,
      url: string,
      currentUrl: string | undefined,
      committed: boolean,
      transition?: string
    ) =>
      perTab(tabId, () =>
        navigated(tabId, url, currentUrl, committed, transition)
      ),
    tabShown: async (tabId: number) => {
      if (noticeOnLoad.delete(tabId)) await inject(tabId, 'notice');
      await serial(cover);
    },
    windowChanged: () => serial(cover),
    opened: (tabId: number) => {
      openedNow.add(tabId);
      void chrome.storage.session
        .set({ [`${OPENED_KEY_PREFIX}${tabId}`]: true })
        .catch(() => undefined);
    },
    tabClosed: (tabId: number) => {
      noticeOnLoad.delete(tabId);
      openedNow.delete(tabId);
      spentNow.delete(tabId);
      void chrome.storage.session
        .remove([`${OPENED_KEY_PREFIX}${tabId}`, `${SPENT_KEY_PREFIX}${tabId}`])
        .catch(() => undefined);
      recent.delete(tabId);
      restoring.delete(tabId);
      void chrome.storage.session
        .remove(`${TAB_KEY_PREFIX}${tabId}`)
        .catch(() => undefined);
    },
    returnToFullscreen: (windowId: number) =>
      serial(async () => {
        const state = await deps.load();
        if (!isLocking(state, deps.now())) return;
        const lock = (await loadLock()) ?? {
          sessionId: state.session.sessionId,
          windows: {},
        };
        await fullscreen(windowId, lock);
      }),
    activeOpened: async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      return tab?.id !== undefined && (await mayShowBlank(tab.id));
    },
    activeFullscreen: async () => {
      const win = await lastNormalWindow();
      return !win || isFull(win.state);
    },
  };
}
