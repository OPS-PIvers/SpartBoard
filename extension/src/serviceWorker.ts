import {
  EXTENSION_PROTOCOL_VERSION,
  type ExtensionUpdateStatus,
  parseWebTourPortMessage,
  FIX_PICTURE_PROTOCOL,
  progressForPage,
  WEB_TOUR_PORT,
  type WebTourPortPost,
} from '@/components/tours/web/extensionProtocol';
import { createExternalHandler } from './handler';
import { getChromeEmail, getChromeProfile, getInstall } from './profile';
import { FOCUS_ENFORCE_PROTOCOL } from '@/components/tours/web/extensionProtocol';
import { createFocusClient } from './focus/focusClient';
import { createChromeEnforcer } from './focus/chromeEnforce';
import { FOCUS_FULLSCREEN_MESSAGE } from './focus/pageNotice';
import {
  parseFocusPanelMessage,
  type FocusPanelReply,
} from './focus/panelMessages';
import {
  chromeFocusDeps,
  chromePushSubscription,
  ensureFocusCheckAlarm,
  FOCUS_CHECK_ALARM,
  FOCUS_TICK_ALARM,
  type PushScope,
} from './focus/chromeFocus';
import {
  INTAKE_PORT,
  RECORDER_PORT,
} from '@/components/tours/web/recorderProtocol';
import {
  handleIntakePort,
  arrive,
  fixHere,
  setRunHooks,
  handleRecorderPort,
  installRecorder,
  setSiteTab,
  siteTabOf,
} from './recorder/worker';
import { isTrustedSender } from './sender';
import { chromeHost, PLAYBACK_ALARM } from './playback/chromeHost';
import { createPlaybackController, openingUrl } from './playback/controller';
import {
  isFrameReport,
  isOverlayActionMessage,
} from './playback/internalMessages';
import { toPlayback } from './playback/startMessage';
import { matchesUrlPattern } from './playback/urlPattern';
import { openedTour, resumedStart } from './playback/openTour';
import {
  createSavedPositions,
  RUN_PREFIX,
  stepPages,
} from './playback/savedPosition';
import { patternHost } from './playback/progress';
import { createRunRecorder } from './playback/runRecorder';
import {
  callSpartBoard,
  chromeTokens,
  type ApiDeps,
  type ApiFailure,
} from './spartboardApi';
import type { TourRun } from '@/components/tours/tourRunLog';
import {
  pageHost,
  parseTourPanelMessage,
  TOUR_LIST_ALARM,
  TOUR_LIST_KEY,
  TOUR_LIST_REFRESH_MINUTES,
  type TourListCache,
  type TourListReply,
  type TourSavedReply,
  type TourStartReply,
} from './tourList';
import { createTourListWorker } from './tourListWorker';
import { createUpdateCheck } from './updateCheck';
import { createTourLoadCache } from './tourLoadCache';
import { panelStepsOf, type TourStepsReply } from './tourSteps';
import { createSchoologyWorker, STATUS_KEY } from './schoology/worker';
import { SCHOOLOGY_CONTENT_FILE } from './schoology/messages';
import { SCHOOLOGY_REVIEW_EVENT } from '@/utils/schoologyReviewProtocol';
import {
  createSendWorker,
  SEND_STATUS_KEY,
  type SendStatusCache,
} from './send/worker';
import { isBoardTabPath } from './appOrigin';
import { IMPORT_INBOX_EVENT, SEND_CONTENT_FILE } from './send/messages';
import { parseSendSettings, SEND_SETTINGS_KEY } from './send/settings';
import { chromeStudentModeDeps, createStudentMode } from './studentMode';

declare const __SPART_ORIGINS__: readonly string[];

const origins = __SPART_ORIGINS__;
declare const __SPART_FUNCTIONS__: string;

declare const __SPART_VAPID_KEY__: string;

const studentMode = createStudentMode(chromeStudentModeDeps);
const isStudentDevice = () => studentMode.get();
const staffFeatures = async () =>
  !(await isStudentDevice()) && (await getChromeProfile()) === 'staff';

const api: ApiDeps = {
  base: __SPART_FUNCTIONS__,
  ...chromeTokens,
  fetch: (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(45_000) }),
  online: () => navigator.onLine,
};

const loadList = async () =>
  (await chrome.storage.local.get(TOUR_LIST_KEY))[TOUR_LIST_KEY] as
    TourListCache | undefined;

const positions = createSavedPositions({
  load: async (key) => (await chrome.storage.local.get(key))[key],
  loadAll: () => chrome.storage.local.get(null),
  save: (entries) => chrome.storage.local.set(entries),
  remove: (keys) => chrome.storage.local.remove(keys),
  list: loadList,
  isRunning: async (setId) => {
    const key = `${RUN_PREFIX}${setId}`;
    return key in (await chrome.storage.session.get(key));
  },
  now: () => Date.now(),
});

const runs = createRunRecorder({
  positions,
  load: async <T>(key: string) =>
    (await chrome.storage.session.get(key))[key] as T | undefined,
  save: (entries) => chrome.storage.session.set(entries),
  remove: (keys) => chrome.storage.session.remove(keys),
  send: async (setId: string, run: TourRun) => {
    await callSpartBoard(api, 'webTourRunV1', { setId, run });
  },
});

const watchers = new Map<string, Set<chrome.runtime.Port>>();
const watcherProtocols = new WeakMap<chrome.runtime.Port, number>();
const toPage = (port: chrome.runtime.Port, msg: WebTourPortPost) => {
  const out = progressForPage(msg, watcherProtocols.get(port) ?? 0);
  if (out) port.postMessage(out);
};
const post = (setId: string, msg: WebTourPortPost) => {
  void runs.onPost(msg);
  for (const port of watchers.get(setId) ?? []) {
    try {
      toPage(port, msg);
    } catch {
      watchers.get(setId)?.delete(port);
    }
  }
};

const playback = createPlaybackController({
  ...chromeHost(post, (setId) =>
    [...(watchers.get(setId) ?? [])].some(
      (port) => (watcherProtocols.get(port) ?? 0) >= FIX_PICTURE_PROTOCOL
    )
  ),
  pickHere: fixHere,
  arrived: arrive,
});
setRunHooks({
  carryOn: (tabId, fixed) => void playback.carryOn(tabId, fixed),
  release: (tabId) => void playback.release(tabId),
});
const tourLoads = createTourLoadCache(() => Date.now());

async function openPublished(
  setId: string,
  tab?: chrome.tabs.Tab | null,
  stepIndex?: number
): Promise<
  | { ok: true; tabId: number; title: string; steps: number }
  | { ok: false; why: ApiFailure }
> {
  const kept = tourLoads.get(setId);
  const loaded =
    kept !== undefined
      ? { ok: true as const, value: kept }
      : await callSpartBoard(
          api,
          'webTourLoadV1',
          { setId, protocol: EXTENSION_PROTOCOL_VERSION },
          true
        );
  if (!loaded.ok) return loaded;
  const opened = openedTour(setId, loaded.value);
  if (!opened) return { ok: false, why: 'not-found' };
  const { tour, version } = opened.start;
  const saved = stepIndex === undefined ? null : await positions.read(setId);
  const from = saved?.v === version ? saved.run : undefined;
  const { start, inPlace } =
    from && stepIndex !== undefined
      ? resumedStart(opened.start, stepIndex, tab?.url)
      : { start: opened.start, inPlace: false };
  const here =
    tab?.id !== undefined && pageHost(tab.url) === pageHost(openingUrl(start));
  const tabId =
    inPlace && tab?.id !== undefined && tab.url
      ? await playback.resume(start, tab.id, tab.url)
      : await playback.start(start, here ? tab.id : undefined);
  await runs.begin(
    setId,
    version,
    opened.locators,
    stepPages(tour.steps),
    from && { run: from, landing: start.stepIndex }
  );
  return { ok: true, tabId, title: tour.title, steps: tour.steps.length };
}

const tourList = createTourListWorker({
  list: async (interactive) =>
    (await isStudentDevice())
      ? { ok: false, why: 'no-access' }
      : callSpartBoard(
          api,
          'webToursListV1',
          { protocol: EXTENSION_PROTOCOL_VERSION },
          interactive
        ),
  load: loadList,
  save: (list) =>
    list
      ? chrome.storage.local.set({ [TOUR_LIST_KEY]: list })
      : chrome.storage.local.remove(TOUR_LIST_KEY),
  tabs: () => chrome.tabs.query({}),
  setBadge: (tabId, text) =>
    chrome.action.setBadgeText(text ? { tabId, text } : { tabId }),
  now: () => Date.now(),
});

const SEND_MENU_ID = 'spartboard-send';
const send = createSendWorker({
  origins,
  isStaff: staffFeatures,
  status: () => callSpartBoard(api, 'importStatusV1', {}),
  send: (request) => callSpartBoard(api, 'importInboxV1', request, true),
  loadStatus: async () =>
    (await chrome.storage.session.get(SEND_STATUS_KEY))[SEND_STATUS_KEY] as
      SendStatusCache | undefined,
  saveStatus: (status) =>
    chrome.storage.session.set({ [SEND_STATUS_KEY]: status }),
  loadSettings: async () =>
    parseSendSettings(
      (await chrome.storage.local.get(SEND_SETTINGS_KEY))[SEND_SETTINGS_KEY]
    ),
  saveSettings: (settings) =>
    chrome.storage.local.set({ [SEND_SETTINGS_KEY]: settings }),
  inject: (tabId) =>
    chrome.scripting
      .executeScript({ target: { tabId }, files: [SEND_CONTENT_FILE] })
      .then(
        () => true,
        () => false
      ),
  tell: async (tabId, message) => {
    await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
  },
  tabUrl: async (tabId) =>
    (await chrome.tabs.get(tabId).catch(() => null))?.url,
  syncMenu: async (on) => {
    await chrome.contextMenus.removeAll();
    if (on && !(await isStudentDevice()))
      chrome.contextMenus.create({
        id: SEND_MENU_ID,
        title: 'Send to Spartboard',
        contexts: ['page', 'selection'],
        documentUrlPatterns: ['https://*/*', 'http://*/*'],
      });
  },
  schoologyEnabled: () => schoology.enabled(),
  boardTabs: async () => {
    const tabs = await chrome.tabs.query({
      url: origins.map((o) => `${o}/*`),
    });
    return (
      tabs
        // Board tabs only, so the inbox never replaces /web-tours or another page.
        .filter(
          (t) =>
            t.id !== undefined &&
            t.url &&
            isBoardTabPath(new URL(t.url).pathname)
        )
        .sort(
          (a, b) =>
            (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) ||
            Number(b.active) - Number(a.active)
        )
        .map((t) => ({
          id: t.id as number,
          windowId: t.windowId,
          origin: new URL(t.url as string).origin,
          path: new URL(t.url as string).pathname,
          ready: t.status === 'complete' && !t.discarded,
        }))
    );
  },
  focus: async ({ id, windowId }) => {
    await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(windowId, { focused: true });
  },
  askForInbox: async (tabId) => {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (name: string) =>
        !window.dispatchEvent(new CustomEvent(name, { cancelable: true })),
      args: [IMPORT_INBOX_EVENT],
    });
    return result?.result === true;
  },
  navigate: async (tabId, url) => {
    await chrome.tabs.update(tabId, { url, active: true });
  },
  openTab: async (url) => {
    await chrome.tabs.create({ url });
  },
  now: () => Date.now(),
});
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0)
    return false;
  const answer = send.message(message, sender.url);
  if (!answer) return false;
  answer.then(reply, () => reply({ ok: false, why: 'offline' }));
  return true;
});
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const answer = send.panel(message);
  if (!answer) return false;
  answer.then(reply, () => reply({ ok: false }));
  return true;
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== SEND_MENU_ID || tab?.id === undefined) return;
  void send.sendFromBrowser(
    tab.id,
    info.frameId && info.frameUrl
      ? { url: info.frameUrl, selectionText: info.selectionText }
      : undefined
  );
});
chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  void send.navigated(tabId, frameId, url);
});
chrome.webNavigation.onHistoryStateUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void send.changedInPlace(tabId, frameId, url);
  }
);

const schoology = createSchoologyWorker({
  origins,
  isStaff: staffFeatures,
  status: () => callSpartBoard(api, 'schoologyImportStatusV1', {}),
  send: (request) =>
    callSpartBoard(api, 'schoologyImportInboxV1', request, true),
  loadStatus: async () =>
    (await chrome.storage.session.get(STATUS_KEY))[STATUS_KEY] as
      { enabled: boolean; at: number } | undefined,
  saveStatus: (status) => chrome.storage.session.set({ [STATUS_KEY]: status }),
  inject: async (tabId) => {
    const url = (await chrome.tabs.get(tabId).catch(() => null))?.url;
    const universal = !!url && (await send.stateFor(url)).show;
    await chrome.scripting
      .executeScript({
        target: { tabId },
        func: (on: boolean) => {
          (globalThis as { spartUniversalSend?: boolean }).spartUniversalSend =
            on;
        },
        args: [universal],
      })
      .catch(() => undefined);
    await chrome.scripting
      .executeScript({ target: { tabId }, files: [SCHOOLOGY_CONTENT_FILE] })
      .catch(() => undefined);
  },
  blocked: async (url) => (await send.stateFor(url)).blocked,
  boardTabs: async () => {
    const tabs = await chrome.tabs.query({
      url: origins.map((o) => `${o}/*`),
    });
    return (
      tabs
        .filter(
          (t) =>
            t.id !== undefined &&
            t.url &&
            isBoardTabPath(new URL(t.url).pathname)
        )
        // `lastAccessed` is Chrome 121+; on older Chrome the tab showing in its window comes first.
        .sort(
          (a, b) =>
            (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) ||
            Number(b.active) - Number(a.active)
        )
        .map((t) => ({
          id: t.id as number,
          windowId: t.windowId,
          origin: new URL(t.url as string).origin,
          path: new URL(t.url as string).pathname,
          ready: t.status === 'complete' && !t.discarded,
          reviewing: new URL(t.url as string).searchParams.has(
            'schoologyImport'
          ),
        }))
    );
  },
  focus: async ({ id, windowId }) => {
    await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(windowId, { focused: true });
  },
  askForReview: async (tabId) => {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (name: string) =>
        !window.dispatchEvent(new CustomEvent(name, { cancelable: true })),
      args: [SCHOOLOGY_REVIEW_EVENT],
    });
    return result?.result === true;
  },
  navigate: async (tabId, url) => {
    await chrome.tabs.update(tabId, { url, active: true });
  },
  openTab: async (url) => {
    await chrome.tabs.create({ url });
  },
  fetchPicture: (url, init) => fetch(url, init),
  now: () => Date.now(),
});

chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0)
    return false;
  const answer = schoology.message(message, sender.url);
  if (!answer) return false;
  answer.then(reply, () => reply({ ok: false, why: 'offline' }));
  return true;
});
chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  void schoology.navigated(tabId, frameId, url);
});
chrome.webNavigation.onReferenceFragmentUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void schoology.navigated(tabId, frameId, url);
  }
);
chrome.webNavigation.onHistoryStateUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void schoology.navigated(tabId, frameId, url);
  }
);

const scope = self as unknown as PushScope & {
  addEventListener(
    type: 'push' | 'pushsubscriptionchange',
    listener: (event: { waitUntil(p: Promise<unknown>): void }) => void
  ): void;
};
const focusApi: ApiDeps = {
  ...api,
  fetch: (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
};
const enforcer = createChromeEnforcer({
  origins,
  load: chromeFocusDeps.load,
  now: chromeFocusDeps.now,
});
const focus = createFocusClient({
  ...chromeFocusDeps,
  enforce: enforcer.sync,
  activeFullscreen: enforcer.activeFullscreen,
  activeOpened: enforcer.activeOpened,
  origins,
  ownPages: chrome.runtime.getURL(''),
  protocol: FOCUS_ENFORCE_PROTOCOL,
  email: getChromeEmail,
  studentDevice: isStudentDevice,
  status: (body) => callSpartBoard(focusApi, 'focusStatusV1', body),
  report: (body) => callSpartBoard(focusApi, 'focusReportV1', body),
  pushSubscription: () => chromePushSubscription(scope, __SPART_VAPID_KEY__),
});
const checkForUpdate = createUpdateCheck({
  requestUpdateCheck: () => chrome.runtime.requestUpdateCheck(),
  reload: () => chrome.runtime.reload(),
  later: (fn) => setTimeout(fn, 500),
});
const handle = createExternalHandler({
  origins,
  version: chrome.runtime.getManifest().version,
  getProfile: getChromeProfile,
  getInstall,
  isStudentDevice,
  startWebTour: async (message, fromTabId) => {
    const parsed = toPlayback(message);
    const site = parsed.check
      ? await siteTabOf(
          message.tour.setId,
          [
            pageHost(parsed.tour.startUrl),
            ...parsed.tour.steps.map((s) => patternHost(s.urlPattern)),
          ].filter(Boolean)
        )
      : null;
    const run =
      parsed.check && fromTabId !== undefined && parsed.stopAt === undefined
        ? { ...parsed, editorTabId: fromTabId }
        : parsed;
    const from = run.tour.steps[run.stepIndex];
    const at =
      run.resume && site !== null && run.stepIndex > 0 && from && !from.message
        ? ((await chrome.tabs.get(site).catch(() => null))?.url ?? null)
        : null;
    const tabId =
      at !== null && site !== null && matchesUrlPattern(from.urlPattern, at)
        ? await playback.resume(run, site, at)
        : await playback.start(
            run.resume ? { ...run, stepIndex: 0 } : run,
            site ?? undefined
          );
    if (parsed.check) {
      await setSiteTab(message.tour.setId, tabId);
      if (site !== null) {
        const tab = await chrome.tabs
          .update(tabId, { active: true })
          .catch(() => null);
        if (tab)
          await chrome.windows
            .update(tab.windowId, { focused: true })
            .catch(() => undefined);
      }
    }
    await runs.forget(message.tour.setId, parsed.check ? 'keep' : 'drop');
    return tabId;
  },
  openWebTour: (setId, stepIndex) => openPublished(setId, null, stepIndex),
  savedStep: async (setId) => {
    const saved = await positions.read(setId);
    return saved
      ? { stepIndex: saved.index, steps: saved.steps, resumeAt: saved.first }
      : null;
  },
  signIn: async (ask) => {
    const signedIn = !!(await chromeTokens.getToken(ask));
    if (ask && signedIn)
      await chrome.storage.session.remove([STATUS_KEY, SEND_STATUS_KEY]);
    return signedIn;
  },
  checkForUpdate,
});

chrome.runtime.onMessageExternal.addListener(
  (message, sender, sendResponse) => {
    if (!isTrustedSender(sender, origins)) return false;
    handle(message, sender).then(
      (reply) => sendResponse(reply ?? { ok: false, error: 'refused' }),
      () => sendResponse({ ok: false, error: 'invalid' })
    );
    return true;
  }
);

installRecorder(origins, staffFeatures);
const studentModeReady = (changed = false) =>
  isStudentDevice().then((on) =>
    on || changed ? tourList.refresh() : undefined
  );
void studentMode.apply().then(() => studentModeReady());
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area !== 'managed') return;
  void studentMode
    .changed()
    .then(() => studentModeReady(true))
    .then(() => focus.check(true));
});

chrome.runtime.onConnectExternal.addListener((port) => {
  if (studentMode.now()) {
    port.disconnect();
    return;
  }
  void isStudentDevice().then((on) => {
    if (on) port.disconnect();
  });
  if (
    port.name === RECORDER_PORT &&
    isTrustedSender(port.sender ?? {}, origins)
  ) {
    handleRecorderPort(port);
    return;
  }
  if (
    port.name === INTAKE_PORT &&
    isTrustedSender(port.sender ?? {}, origins)
  ) {
    handleIntakePort(port);
    return;
  }
  if (
    port.name !== WEB_TOUR_PORT ||
    !isTrustedSender(port.sender ?? {}, origins)
  ) {
    port.disconnect();
    return;
  }
  const allowed = staffFeatures();
  port.onMessage.addListener((raw: unknown) => {
    void allowed.then((ok) => {
      const msg = ok ? parseWebTourPortMessage(raw) : null;
      if (!msg) {
        port.disconnect();
        return;
      }
      watcherProtocols.set(port, msg.protocol ?? 0);
      const set = watchers.get(msg.setId) ?? new Set();
      set.add(port);
      watchers.set(msg.setId, set);
      return playback.replay(msg.setId).then((missed) => {
        for (const m of missed) toPage(port, m);
      });
    });
  });
  port.onDisconnect.addListener(() => {
    for (const set of watchers.values()) set.delete(port);
  });
});

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  const tabId = sender.tab?.id;
  if (
    sender.id !== chrome.runtime.id ||
    tabId === undefined ||
    sender.frameId === undefined
  ) {
    return false;
  }
  if (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === FOCUS_FULLSCREEN_MESSAGE
  ) {
    const windowId = sender.tab?.windowId;
    if (windowId !== undefined)
      void enforcer.returnToFullscreen(windowId).then(() => focus.observe());
    return false;
  }
  if (isFrameReport(message)) {
    void playback.frameReport(tabId, sender.frameId, message);
  } else if (isOverlayActionMessage(message)) {
    void playback.overlayAction(tabId, sender.frameId, message.action);
  }
  return false;
});

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  playback.committed(tabId, frameId, url).catch(() => undefined);
});
chrome.webNavigation.onHistoryStateUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void playback.historyChanged(tabId, frameId, url);
  }
);
chrome.webNavigation.onReferenceFragmentUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void playback.historyChanged(tabId, frameId, url);
  }
);
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === PLAYBACK_ALARM) void playback.sweep();
  if (name === TOUR_LIST_ALARM) void tourList.refresh();
  if (name === FOCUS_CHECK_ALARM) void focus.check();
  if (name === FOCUS_TICK_ALARM) void focus.tick();
});

chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const msg = parseTourPanelMessage(message);
  if (!msg) return false;
  const answer = async (): Promise<
    | TourListReply
    | TourSavedReply
    | TourStartReply
    | TourStepsReply
    | { status: ExtensionUpdateStatus }
  > => {
    if (msg.type === 'tours/update') return { status: await checkForUpdate() };
    if (await isStudentDevice()) return { ok: false, why: 'no-access' };
    const profile = await getChromeProfile();
    if (profile === 'other') return { ok: false, why: 'wrong-profile' };
    if (profile !== 'staff') return { ok: false, why: 'signed-out' };
    if (msg.type === 'tours/saved')
      return { ok: true, saved: await positions.stopped() };
    if (msg.type === 'tours/steps') {
      const kept = tourLoads.get(msg.setId);
      const loaded =
        kept !== undefined
          ? { ok: true as const, value: kept }
          : await callSpartBoard(
              api,
              'webTourLoadV1',
              {
                setId: msg.setId,
                link: true,
                protocol: EXTENSION_PROTOCOL_VERSION,
              },
              true
            );
      if (!loaded.ok) return loaded;
      tourLoads.put(msg.setId, loaded.value);
      const tour = panelStepsOf(loaded.value);
      return tour ? { ok: true, tour } : { ok: false, why: 'not-found' };
    }
    if (msg.type === 'tours/list') {
      const cached = msg.refresh ? undefined : await loadList();
      return cached ? { ok: true, list: cached } : tourList.refresh(msg.ask);
    }
    const tab =
      msg.tabId === null
        ? null
        : await chrome.tabs.get(msg.tabId).catch(() => null);
    const opened = await openPublished(msg.setId, tab, msg.stepIndex);
    return opened.ok ? { ok: true } : opened;
  };
  answer().then(reply, () => reply({ ok: false, why: 'offline' }));
  return true;
});

chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const msg = parseFocusPanelMessage(message);
  if (!msg) return false;
  if (msg.body.action === 'list') void focus.check(true);
  const answer = async (): Promise<FocusPanelReply> =>
    (await staffFeatures())
      ? callSpartBoard(
          api,
          'focusPanelV1',
          msg.body,
          msg.body.action !== 'list'
        )
      : { ok: false, why: 'signed-out' };
  answer().then(reply, () => reply({ ok: false, why: 'offline' }));
  return true;
});

void chrome.action.setBadgeBackgroundColor({ color: '#2d3f89' });
void chrome.alarms.get(TOUR_LIST_ALARM).then((alarm) => {
  if (alarm) return;
  void chrome.alarms.create(TOUR_LIST_ALARM, {
    delayInMinutes: 1,
    periodInMinutes: TOUR_LIST_REFRESH_MINUTES,
  });
});
chrome.runtime.onStartup.addListener(() => {
  void tourList.refresh();
  void focus.check(true);
});
chrome.runtime.onInstalled.addListener(() => {
  void tourList.refresh();
  void focus.check(true);
});
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url !== undefined || change.status === 'complete')
    void tourList.badge(tabId, tab.url);
  if (change.url !== undefined && tab.active) void focus.observe();
  if (change.url !== undefined) blockedNavigation(tabId, change.url, true);
  if (change.url !== undefined) void send.changedInPlace(tabId, 0, change.url);
  if (change.status === 'complete') void enforcer.tabShown(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void playback.tabClosed(tabId);
  enforcer.tabClosed(tabId);
});

void ensureFocusCheckAlarm();
scope.addEventListener('push', (event) => event.waitUntil(focus.check()));
scope.addEventListener('pushsubscriptionchange', (event) =>
  event.waitUntil(focus.check())
);
chrome.identity.onSignInChanged.addListener(() => void focus.check(true));
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void focus.observe();
  void enforcer.tabShown(tabId);
});
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  void focus.observe();
  void enforcer.windowChanged();
});
chrome.windows.onBoundsChanged.addListener(() => {
  void focus.observe();
  void enforcer.windowChanged();
});

function blockedNavigation(
  tabId: number,
  url: string,
  committed: boolean,
  currentUrl?: string,
  transition?: string
): void {
  enforcer.navigated(tabId, url, currentUrl, committed, transition).then(
    (blocked) => {
      if (blocked) void focus.blocked();
    },
    () => undefined
  );
}
const isShownTopFrame = (d: { frameId: number; documentLifecycle?: unknown }) =>
  d.frameId === 0 && String(d.documentLifecycle) !== 'prerender';
chrome.webNavigation.onBeforeNavigate.addListener((d) => {
  if (!isShownTopFrame(d)) return;
  void chrome.tabs.get(d.tabId).then(
    (tab) => blockedNavigation(d.tabId, d.url, false, tab.url),
    () => blockedNavigation(d.tabId, d.url, false)
  );
});
chrome.webNavigation.onCreatedNavigationTarget.addListener((d) =>
  enforcer.opened(d.tabId)
);
chrome.webNavigation.onCommitted.addListener((d) => {
  if (isShownTopFrame(d))
    blockedNavigation(
      d.tabId,
      d.url,
      true,
      undefined,
      String(d.transitionType)
    );
});
chrome.webNavigation.onHistoryStateUpdated.addListener((d) => {
  if (isShownTopFrame(d)) blockedNavigation(d.tabId, d.url, true);
});
