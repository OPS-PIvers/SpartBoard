import {
  EXTENSION_PROTOCOL_VERSION,
  type ExtensionUpdateStatus,
  parseWebTourPortMessage,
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
  handleRecorderPort,
  installRecorder,
  setSiteTab,
  siteTabOf,
} from './recorder/worker';
import { isTrustedSender } from './sender';
import { chromeHost, PLAYBACK_ALARM } from './playback/chromeHost';
import { createPlaybackController } from './playback/controller';
import {
  isFrameReport,
  isOverlayActionMessage,
} from './playback/internalMessages';
import { toPlayback } from './playback/startMessage';
import { matchesUrlPattern } from './playback/urlPattern';
import { openedTour } from './playback/openTour';
import { patternHost } from './playback/progress';
import { createRunRecorder } from './playback/runRecorder';
import {
  callSpartBoard,
  chromeTokens,
  type ApiDeps,
  type TourFailure,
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

// The listing's exact origins, inlined at build time so a bundle carries only its own.
declare const __SPART_ORIGINS__: readonly string[];

const origins = __SPART_ORIGINS__;
// This listing's SpartBoard functions (WEB_TOURS_HELP_PANEL.md H7).
declare const __SPART_FUNCTIONS__: string;

// This listing's focus-push public key; empty until FS5, so student devices poll only.
declare const __SPART_VAPID_KEY__: string;

// Student devices answer only the managed-profile ping; every staff feature and background call stays off.
const studentMode = createStudentMode(chromeStudentModeDeps);
const isStudentDevice = () => studentMode.get();
/** A district profile on a device the admin hasn't marked as a student's. */
const staffFeatures = async () =>
  !(await isStudentDevice()) && (await getChromeProfile()) === 'staff';

const api: ApiDeps = {
  base: __SPART_FUNCTIONS__,
  ...chromeTokens,
  // Tour loads carry pictures, so they get longer than Focus's 15 seconds.
  fetch: (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(45_000) }),
  online: () => navigator.onLine,
};

const runs = createRunRecorder({
  load: async <T>(key: string) =>
    (await chrome.storage.session.get(key))[key] as T | undefined,
  save: (entries) => chrome.storage.session.set(entries),
  remove: (keys) => chrome.storage.session.remove(keys),
  send: async (setId: string, run: TourRun) => {
    await callSpartBoard(api, 'webTourRunV1', { setId, run });
  },
});

// Pages following a tour's progress, by set id; a restarted worker loses them and the page reconnects.
const watchers = new Map<string, Set<chrome.runtime.Port>>();
// The protocol each watching page reads; a page from before protocol 4 never says.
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
  ...chromeHost(post),
  pickHere: fixHere,
  arrived: arrive,
});
const tourLoads = createTourLoadCache(() => Date.now());

/** Loads a published tour and arms it, in `tab` when that's already on the tour's site (H5). */
async function openPublished(
  setId: string,
  tab?: chrome.tabs.Tab | null
): Promise<{ ok: true; tabId: number } | { ok: false; why: TourFailure }> {
  // A View steps load moments ago is the same tour, so Start reuses its pictures.
  const kept = tourLoads.get(setId);
  // Interactive, since a click started it and Chrome may need to ask once.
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
  const here =
    tab?.id !== undefined &&
    pageHost(tab.url) === pageHost(opened.start.tour.startUrl);
  const tabId = await playback.start(opened.start, here ? tab.id : undefined);
  await runs.begin(setId, opened.start.version, opened.locators);
  return { ok: true, tabId };
}

const loadList = async () =>
  (await chrome.storage.local.get(TOUR_LIST_KEY))[TOUR_LIST_KEY] as
    TourListCache | undefined;

const tourList = createTourListWorker({
  // The protocol lets the server list cross-site tours only to an extension that plays them (X13).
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
  // No text clears the tab's own badge back to the global one, which a student's focus countdown uses.
  setBadge: (tabId, text) =>
    chrome.action.setBadgeText(text ? { tabId, text } : { tabId }),
  now: () => Date.now(),
});

// Send to SpartBoard (IMPORT D14-D16): staff with `universal-import` get the edge tab, the right-click item and the side panel section.
const SEND_MENU_ID = 'spartboard-send';
const send = createSendWorker({
  origins,
  isStaff: staffFeatures,
  status: () => callSpartBoard(api, 'importStatusV1', {}),
  // A click sent it, so Chrome may ask to sign in once.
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
    // A staff answer that lands after the policy changed must not bring the item back.
    if (on && !(await isStudentDevice()))
      chrome.contextMenus.create({
        id: SEND_MENU_ID,
        title: 'Send to SpartBoard',
        contexts: ['page', 'selection'],
        documentUrlPatterns: ['https://*/*', 'http://*/*'],
      });
  },
  // Declared below; only called after the worker has started.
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
      // The board cancels the event when it opens the Import screen.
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
// The side panel's Send section: only our own panel, an extension page rather than a tab, may ask.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const answer = send.panel(message);
  if (!answer) return false;
  answer.then(reply, () => reply({ ok: false }));
  return true;
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== SEND_MENU_ID || tab?.id === undefined) return;
  // The top page can't see a selection made inside an embedded frame, so Chrome's copy of it is sent.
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

// Schoology quiz import (SCHOOLOGY_QUIZ_IMPORT Q4, Q8): staff with the flag get a Send button on quiz pages.
const schoology = createSchoologyWorker({
  origins,
  isStaff: staffFeatures,
  status: () => callSpartBoard(api, 'schoologyImportStatusV1', {}),
  // A click sent it, so Chrome may ask to sign in once.
  send: (request) =>
    callSpartBoard(api, 'schoologyImportInboxV1', request, true),
  loadStatus: async () =>
    (await chrome.storage.session.get(STATUS_KEY))[STATUS_KEY] as
      { enabled: boolean; at: number } | undefined,
  saveStatus: (status) => chrome.storage.session.set({ [STATUS_KEY]: status }),
  inject: async (tabId) => {
    // With the Send edge tab showing, it reads single quizzes and this script keeps only the checklists (IMPORT D14).
    const url = (await chrome.tabs.get(tabId).catch(() => null))?.url;
    // Only when the edge tab shows there, so hiding it brings back the quiz button.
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
      // SchoologyReviewHost cancels the event when it hears it.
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
// Resources moves between folders in the page, changing only the part after `#`.
chrome.webNavigation.onReferenceFragmentUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void schoology.navigated(tabId, frameId, url);
  }
);
// Materials moves into a subfolder with pushState, so the checklist is built again.
chrome.webNavigation.onHistoryStateUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void schoology.navigated(tabId, frameId, url);
  }
);

// Focus sessions (CHROME_EXTENSION.md F3, F5): every district profile asks; the server's roster lookup refuses staff, who never enforce.
const scope = self as unknown as PushScope & {
  addEventListener(
    type: 'push' | 'pushsubscriptionchange',
    listener: (event: { waitUntil(p: Promise<unknown>): void }) => void
  ): void;
};
// Focus calls run one at a time, so a stalled connection must not hold the queue.
const focusApi: ApiDeps = {
  ...api,
  fetch: (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
};
// Redirect and Lock (F2, F10): blocked navigations, parked tabs, Lock's rules and fullscreen.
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
  // A student device follows Focus only while the admin switch is on; the server answers no until then.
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
  // Starting ends any other tour first, so its exit reaches its run before a new run begins.
  startWebTour: async (message, fromTabId) => {
    const parsed = toPlayback(message);
    // A check plays in the tour's one site tab, the same one its fixes and recordings use.
    const site = parsed.check
      ? await siteTabOf(
          message.tour.setId,
          [
            pageHost(parsed.tour.startUrl),
            ...parsed.tour.steps.map((s) => patternHost(s.urlPattern)),
          ].filter(Boolean)
        )
      : null;
    // A run that only plays up to a step ends on the site, so it has no tab to go back to.
    const run =
      parsed.check && fromTabId !== undefined && parsed.stopAt === undefined
        ? { ...parsed, editorTabId: fromTabId }
        : parsed;
    // Resume: the site tab is still on the page of the step the editor says it is at, so the run carries on from there.
    const from = run.tour.steps[run.stepIndex];
    const at =
      run.resume && site !== null && run.stepIndex > 0 && from && !from.message
        ? ((await chrome.tabs.get(site).catch(() => null))?.url ?? null)
        : null;
    const tabId =
      at !== null && site !== null && matchesUrlPattern(from.urlPattern, at)
        ? await playback.resume(run, site, at)
        : await playback.start(
            // Anything else starts over from the tour's start page.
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
    await runs.forget(message.tour.setId);
    return tabId;
  },
  openWebTour: async (setId) => {
    const opened = await openPublished(setId);
    return opened.ok ? opened.tabId : null;
  },
  // A new sign-in drops the cached "no", so the next Schoology page asks SpartBoard again.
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
    // Untrusted senders get no reply at all, so the channel closes at once.
    if (!isTrustedSender(sender, origins)) return false;
    handle(message, sender).then(
      (reply) => sendResponse(reply ?? { ok: false, error: 'refused' }),
      () => sendResponse({ ok: false, error: 'invalid' })
    );
    return true;
  }
);

installRecorder(origins, staffFeatures);
// A student device drops the cached tour list. A policy change redraws every tab's tour count.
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
  // Recording, fixes and tour progress are staff tools; a student device closes every port.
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
  // Progress is staff-only like the tours themselves (D3).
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
      // A page that reconnects after the worker idled catches up on the step it missed.
      return playback.replay(msg.setId).then((missed) => {
        for (const m of missed) toPage(port, m);
      });
    });
  });
  port.onDisconnect.addListener(() => {
    for (const set of watchers.values()) set.delete(port);
  });
});

// Messages from our own content scripts in a tab that is playing a tour.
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

// T7: re-inject on every new document or frame, and re-seek on in-app route changes.
chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  playback.committed(tabId, frameId, url).catch(() => undefined);
});
chrome.webNavigation.onHistoryStateUpdated.addListener(
  ({ tabId, frameId, url }) => {
    void playback.historyChanged(tabId, frameId, url);
  }
);
// Hash-routed apps change only the fragment.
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

// The Tours tab (H5): only our own side panel, an extension page rather than a tab, may ask.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const msg = parseTourPanelMessage(message);
  if (!msg) return false;
  const answer = async (): Promise<
    | TourListReply
    | TourStartReply
    | TourStepsReply
    | { status: ExtensionUpdateStatus }
  > => {
    // Any profile may update, so a wrong-profile panel isn't stuck on an old version.
    if (msg.type === 'tours/update') return { status: await checkForUpdate() };
    if (await isStudentDevice()) return { ok: false, why: 'no-access' };
    const profile = await getChromeProfile();
    if (profile === 'other') return { ok: false, why: 'wrong-profile' };
    if (profile !== 'staff') return { ok: false, why: 'signed-out' };
    if (msg.type === 'tours/steps') {
      const kept = tourLoads.get(msg.setId);
      // Interactive, since a click asked for it and Chrome may need to ask once.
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
    const opened = await openPublished(msg.setId, tab);
    return opened.ok ? { ok: true } : opened;
  };
  answer().then(reply, () => reply({ ok: false, why: 'offline' }));
  return true;
});

// The Focus tab (F12): same senders as the Tours tab; staff profiles only, the server checks the rest.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  const msg = parseFocusPanelMessage(message);
  if (!msg) return false;
  // Opening the panel pulls this profile's own session at once, even for a profile refused earlier.
  if (msg.body.action === 'list') void focus.check(true);
  const answer = async (): Promise<FocusPanelReply> =>
    (await staffFeatures())
      ? // Only a button press may show Chrome's sign-in prompt; opening the panel lists quietly.
        callSpartBoard(
          api,
          'focusPanelV1',
          msg.body,
          msg.body.action !== 'list'
        )
      : { ok: false, why: 'signed-out' };
  answer().then(reply, () => reply({ ok: false, why: 'offline' }));
  return true;
});

// H6: the badge counts this site's tours from the cached list, refreshed every 6 hours and when the panel opens.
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
  // Catches what the navigation events can't, such as a prerendered page being shown.
  if (change.url !== undefined) blockedNavigation(tabId, change.url, true);
  // A prerendered page that is shown fires no new commit, so it gets the Send button here.
  if (change.url !== undefined) void send.changedInPlace(tabId, 0, change.url);
  if (change.status === 'complete') void enforcer.tabShown(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void playback.tabClosed(tabId);
  enforcer.tabClosed(tabId);
});

// Focus sessions: the 5-minute check, a push wake-up, sign-in and tab changes.
void ensureFocusCheckAlarm();
// A push carries no data; it only means "check now" (F5).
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
// Leaving or entering fullscreen changes the window's bounds (Lock's cover, F2).
chrome.windows.onBoundsChanged.addListener(() => {
  void focus.observe();
  void enforcer.windowChanged();
});

// Redirect and Lock: a blocked top-level navigation is sent back and counts as a try (F2, F4).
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
  // The tab still shows the page it is leaving, which is where Redirect sends it back.
  void chrome.tabs.get(d.tabId).then(
    (tab) => blockedNavigation(d.tabId, d.url, false, tab.url),
    () => blockedNavigation(d.tabId, d.url, false)
  );
});
// A tab a page opened (a sign-in popup) may sit on about:blank until it shows a real page; one the student opened may not.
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
