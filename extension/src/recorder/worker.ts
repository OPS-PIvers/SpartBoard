import {
  isRecordedStep,
  parseRecorderPageMessage,
  stepForPage,
  type RecordedWebStep,
} from '@/components/tours/web/recorderProtocol';
import { toUrlPattern } from '@/components/tours/web/studentData';
import { getChromeProfile } from '../profile';
import { pageHost } from '../tourList';
import type { CapturedTarget } from './captureTarget';
import { framePath, offsetRect, toBox, type Rect, type Size } from './geometry';
import {
  isRecorderInternal,
  PANEL_PORT,
  type FixBarConfig,
  type FrameRectReply,
  type FrameRef,
  type RawCapture,
  type RecorderPick,
  type RecorderStatus,
  type RecorderTour,
} from './messages';
import { createIntake, type Intake } from './intake';
import { MAX_PICKS_PER_PAGE, readBlurSettings } from './blurSettings';
import { fixStepOf } from './fixStep';

const RECORDING_KEY = 'recorder.tabId';
const OUTBOX_KEY = 'recorder.outbox';
// Fixed steps wait here until SpartBoard saves them, like new steps in the outbox.
const FIXES_KEY = 'recorder.fixes';
const PICK_KEY = 'recorder.pick';
// Click to blur picks for this recording, by page url pattern.
const PICKS_KEY = 'recorder.blurPicks';
const PICKING_KEY = 'recorder.blurPicking';
// The fix SpartBoard asked for on the site, shown there as the Page bar.
const BAR_KEY = 'recorder.bar';
// A fix or recording waiting for a run that is playing the tour up to its step.
const WAITING_KEY = 'recorder.waiting';
// The one site tab each tour's fixes reuse, by set id.
const SITE_TABS_KEY = 'recorder.siteTabs';
const CONTENT_FILE = 'recorder.js';
// captureVisibleTab allows two calls a second.
const MIN_CAPTURE_GAP_MS = 550;
const FRAME_REPLY_MS = 1000;

type Outbox = Record<string, RecordedWebStep[]>;
type Picks = Record<string, string[]>;

/** Open SpartBoard web-step editors, by set id. */
const ports = new Map<string, Set<chrome.runtime.Port>>();
const titles = new Map<string, string>();
let lastCapture = 0;

const session = chrome.storage.session;

const recordingTab = async (): Promise<number | null> => {
  const got = await session.get(RECORDING_KEY);
  const id = got[RECORDING_KEY];
  return typeof id === 'number' ? id : null;
};

const readBox = async (key: string): Promise<Outbox> => {
  const got = await session.get(key);
  const box = got[key];
  return box && typeof box === 'object' ? (box as Outbox) : {};
};
const readOutbox = () => readBox(OUTBOX_KEY);
const writeOutbox = (box: Outbox) => session.set({ [OUTBOX_KEY]: box });

const readPick = async (): Promise<RecorderPick | null> => {
  const got = await session.get(PICK_KEY);
  const pick = got[PICK_KEY] as RecorderPick | undefined;
  return pick &&
    typeof pick.setId === 'string' &&
    typeof pick.stepId === 'string'
    ? pick
    : null;
};

/** A fix under way on the site: the tab it is in, and the SpartBoard tab to go back to. */
interface BarFix extends RecorderPick {
  tabId: number;
  editorTabId: number | null;
  n: number;
  retake: boolean;
  /** Pick the control was pressed there. */
  armed: boolean;
  /** Recording new steps into the tour; `stepId` is empty and `count` is how many it has added. */
  record?: boolean;
  count?: number;
  /** Picked from a check on the site: the author stays there and the editor runs the check again. */
  recheck?: boolean;
  /** The tour was played up to this bar, so it offers Start over. */
  played?: boolean;
}

const readBar = async (): Promise<BarFix | null> => {
  const got = await session.get(BAR_KEY);
  const bar = got[BAR_KEY] as BarFix | undefined;
  return bar && typeof bar.tabId === 'number' && typeof bar.setId === 'string'
    ? bar
    : null;
};

const notifyPanel = () =>
  void chrome.runtime
    .sendMessage({ type: 'rec/changed' })
    .catch(() => undefined);

const isPanel = (sender: chrome.runtime.MessageSender) =>
  sender.id === chrome.runtime.id &&
  !sender.tab &&
  (sender.url ?? '').startsWith(chrome.runtime.getURL('sidepanel/'));

const count = (box: Outbox) =>
  Object.values(box).reduce((n, steps) => n + steps.length, 0);

async function status(): Promise<RecorderStatus> {
  const tours: RecorderTour[] = [...ports.keys()].map((setId) => ({
    setId,
    title: titles.get(setId) ?? '',
  }));
  const pick = await readPick();
  return {
    profile: await getChromeProfile(),
    recordingTabId: await recordingTab(),
    tours,
    // A fix for a tour that is no longer open in SpartBoard can't be sent.
    pick:
      pick && ports.has(pick.setId)
        ? { ...pick, title: titles.get(pick.setId) ?? '' }
        : null,
    unsaved: count(await readOutbox()) + count(await readBox(FIXES_KEY)),
    intake: (await intake?.status()) ?? {
      phase: 'none',
      drafts: [],
      pending: 0,
      failed: false,
      saved: null,
    },
    blurPicking: await blurPicking(),
  };
}

let intake: Intake | null = null;

/** A district profile on a device not marked as a student's; the worker passes its own check (studentMode.ts). */
let staffDevice = async () => (await getChromeProfile()) === 'staff';

/** The intake tab's port; the caller already checked the sender and port name. */
export function handleIntakePort(port: chrome.runtime.Port): void {
  void staffDevice().then((staff) => {
    if (!staff || !intake) port.disconnect();
    else intake.handlePort(port);
  });
}

async function startRecording(tabId: number): Promise<boolean> {
  if (!(await staffDevice())) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url?.startsWith('https:') || !toUrlPattern(tab.url)) return false;
  if (!(await panelOpen())) return false;
  // A recording from the side panel takes over from a Page bar; the fix it was for stays pending.
  await endBar(null);
  // Picks belong to one recording.
  await session.remove([PICKS_KEY, PICKING_KEY]);
  await session.set({ [RECORDING_KEY]: tabId });
  await inject(tabId);
  notifyPanel();
  return true;
}

/** Whether a side panel is open; the worker can outlive the panel's port, so it asks Chrome. */
async function panelOpen(): Promise<boolean> {
  const contexts = await chrome.runtime
    .getContexts({ contextTypes: [chrome.runtime.ContextType.SIDE_PANEL] })
    .catch(() => []);
  return contexts.length > 0;
}

async function stopRecording(): Promise<void> {
  const tabId = await recordingTab();
  await session.remove([RECORDING_KEY, PICKS_KEY, PICKING_KEY]);
  if (tabId !== null)
    await chrome.tabs
      .sendMessage(tabId, { type: 'rec/stopFrame' })
      .catch(() => undefined);
  notifyPanel();
}

/** Injects the recorder; each frame is first told whether it shows a fix's Page bar or a plain recording. */
async function inject(tabId: number, frameIds?: number[]): Promise<void> {
  const target = frameIds ? { tabId, frameIds } : { tabId, allFrames: true };
  const bar = await readBar();
  const config: FixBarConfig | null =
    bar && bar.tabId === tabId
      ? {
          n: bar.n,
          title: titles.get(bar.setId) ?? '',
          retake: bar.retake,
          armed: bar.armed,
          ...(bar.record ? { record: true, count: bar.count ?? 0 } : {}),
          ...(bar.played ? { restart: true as const } : {}),
        }
      : null;
  await chrome.scripting
    .executeScript({
      target,
      func: (c: FixBarConfig | null) => {
        (globalThis as { __spartFixBar?: FixBarConfig | null }).__spartFixBar =
          c;
      },
      args: [config],
    })
    .catch(() => undefined);
  await chrome.scripting
    .executeScript({ target, files: [CONTENT_FILE] })
    .catch(() => undefined);
}

const focusTab = async (tabId: number | null): Promise<void> => {
  if (tabId === null) return;
  const tab = await chrome.tabs
    .update(tabId, { active: true })
    .catch(() => null);
  if (tab)
    await chrome.windows
      .update(tab.windowId, { focused: true })
      .catch(() => undefined);
};

const postToEditors = (setId: string, msg: object) =>
  ports.get(setId)?.forEach((p) => {
    try {
      p.postMessage(msg);
    } catch {
      // A closed editor just misses it.
    }
  });

/** Takes the Page bar away. With `why`, the fix or recording is over too: SpartBoard is told and comes back to the front. */
async function endBar(
  why: 'cancelled' | 'failed' | 'done' | null
): Promise<void> {
  const bar = await readBar();
  if (!bar) return;
  await session.remove(BAR_KEY);
  if ((await recordingTab()) === bar.tabId) await stopRecording();
  else
    await chrome.tabs
      .sendMessage(bar.tabId, { type: 'rec/stopFrame' })
      .catch(() => undefined);
  if (why && bar.record) {
    // Clicks still being made into steps are counted before SpartBoard hears how many there were.
    await barQueue;
    postToEditors(bar.setId, {
      type: 'recorder/record-ended',
      setId: bar.setId,
      added: (await readBarCount()) ?? bar.count ?? 0,
      failed: why === 'failed',
    });
    await session.remove(BAR_COUNT_KEY);
    await focusTab(bar.editorTabId);
  } else if (why && why !== 'done') {
    const pick = await readPick();
    if (pick?.setId === bar.setId && pick.stepId === bar.stepId)
      await session.remove(PICK_KEY);
    postToEditors(bar.setId, {
      type: 'recorder/fix-ended',
      setId: bar.setId,
      stepId: bar.stepId,
      why,
    });
    await focusTab(bar.editorTabId);
  }
  notifyPanel();
}

// Steps a recording has added, kept apart from the bar so a late click can't bring a finished bar back.
const BAR_COUNT_KEY = 'recorder.barCount';
const readBarCount = async (): Promise<number | null> => {
  const n = (await session.get(BAR_COUNT_KEY))[BAR_COUNT_KEY];
  return typeof n === 'number' ? n : null;
};
// One click at a time, so a recording's steps reach the tour in the order they were clicked.
let barQueue: Promise<unknown> = Promise.resolve();

/** Opens the step's page in the tour's one site tab, in front, with the Page bar on it; `record` records new steps instead of fixing one. */
async function openFix(
  msg: RecorderPick & {
    url: string;
    n: number;
    retake: boolean;
    record?: boolean;
    /** The editor says the site tab is already at the step, so it is used as it stands. */
    keep?: boolean;
  },
  editorTabId: number | null
): Promise<boolean> {
  if (!toUrlPattern(msg.url)) return false;
  await endBar(null);
  await stopRecording();
  await session.remove(WAITING_KEY);
  if (msg.record) await session.remove([PICK_KEY, BAR_COUNT_KEY]);
  else
    await session.set({
      [PICK_KEY]: { setId: msg.setId, stepId: msg.stepId },
    });
  // The fix click must record, not pick something to blur.
  await session.set({ [PICKING_KEY]: false });
  const sites = (await session.get(SITE_TABS_KEY))[SITE_TABS_KEY] as
    Record<string, number> | undefined;
  const known = sites?.[msg.setId];
  const open =
    known === undefined ? null : await chrome.tabs.get(known).catch(() => null);
  // A tab already on the step's page keeps what the author set up there.
  const same = msg.keep ? !!open : open?.url === msg.url;
  const tab = await (
    open?.id !== undefined
      ? chrome.tabs.update(
          open.id,
          same ? { active: true } : { active: true, url: msg.url }
        )
      : chrome.tabs.create({ url: msg.url, active: true })
  ).catch(() => null);
  if (tab?.id === undefined) {
    await session.remove(PICK_KEY);
    return false;
  }
  await chrome.windows
    .update(tab.windowId, { focused: true })
    .catch(() => undefined);
  const bar: BarFix = {
    setId: msg.setId,
    stepId: msg.stepId,
    tabId: tab.id,
    editorTabId,
    n: msg.n,
    retake: msg.retake,
    armed: false,
    ...(msg.record ? { record: true, count: 0 } : {}),
    // A tab kept from an earlier run can be played again from the start.
    ...(msg.keep && same ? { played: true } : {}),
  };
  await session.set({
    [BAR_KEY]: bar,
    [SITE_TABS_KEY]: { ...(sites ?? {}), [msg.setId]: tab.id },
  });
  // A page that is already loaded gets its bar now; a loading one gets it when it is ready.
  if (same) await inject(tab.id);
  notifyPanel();
  return true;
}

const readSites = async (): Promise<Record<string, number>> => {
  const sites = (await session.get(SITE_TABS_KEY))[SITE_TABS_KEY] as
    Record<string, number> | undefined;
  return sites && typeof sites === 'object' ? sites : {};
};

/** The tour's one site tab if it is still open, so a check plays in it too. */
export async function siteTabOf(
  setId: string,
  hosts?: readonly string[]
): Promise<number | null> {
  const known = (await readSites())[setId];
  if (known === undefined) return null;
  const tab = await chrome.tabs.get(known).catch(() => null);
  if (!tab || tab.id === undefined) return null;
  // A tab the author moved to other work is left alone.
  return hosts && !hosts.includes(pageHost(tab.url)) ? null : tab.id;
}

/** Makes `tabId` the tour's site tab, e.g. the one its check just played in. */
export async function setSiteTab(setId: string, tabId: number): Promise<void> {
  await session.set({
    [SITE_TABS_KEY]: { ...(await readSites()), [setId]: tabId },
  });
}

type Waiting = Omit<BarFix, 'tabId' | 'armed'>;

const readWaiting = async (): Promise<Waiting | null> => {
  const got = (await session.get(WAITING_KEY))[WAITING_KEY] as
    Waiting | undefined;
  return got && typeof got.setId === 'string' ? got : null;
};

/** Holds a fix or recording until the run playing up to its step gets there; nothing opens and no bar shows yet. */
async function waitForPlay(
  msg: RecorderPick & { n: number; retake: boolean; record?: boolean },
  editorTabId: number | null
): Promise<void> {
  await endBar(null);
  await stopRecording();
  if (msg.record) await session.remove([PICK_KEY, BAR_COUNT_KEY]);
  else
    await session.set({
      [PICK_KEY]: { setId: msg.setId, stepId: msg.stepId },
    });
  const waiting: Waiting = {
    setId: msg.setId,
    stepId: msg.stepId,
    editorTabId,
    n: msg.n,
    retake: msg.retake,
    ...(msg.record ? { record: true, count: 0 } : {}),
  };
  await session.set({ [WAITING_KEY]: waiting, [PICKING_KEY]: false });
}

/** The run playing up to a step got there in `tabId`: the fix or recording that was waiting gets its Page bar on that tab, as the page stands. */
export async function arrive(tabId: number, setId: string): Promise<void> {
  const waiting = await readWaiting();
  if (waiting?.setId !== setId) return;
  await session.remove(WAITING_KEY);
  if (!(await staffDevice()) || !ports.has(setId)) return;
  const bar: BarFix = { ...waiting, tabId, armed: false, played: true };
  await session.set({ [BAR_KEY]: bar });
  await setSiteTab(setId, tabId);
  await inject(tabId);
  notifyPanel();
}

/** A check's Pick the right control: the next click in the check's own tab fixes that step. False when nothing can take the fix. */
export async function fixHere(
  tabId: number,
  setId: string,
  stepId: string,
  n: number
): Promise<boolean> {
  if (!(await staffDevice()) || !ports.has(setId)) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url?.startsWith('https:') || !toUrlPattern(tab.url)) return false;
  await endBar(null);
  await stopRecording();
  await session.remove([PICKS_KEY, PICKING_KEY]);
  const bar: BarFix = {
    setId,
    stepId,
    tabId,
    editorTabId: null,
    n,
    retake: false,
    armed: true,
    recheck: true,
  };
  await session.set({
    [PICK_KEY]: { setId, stepId },
    [RECORDING_KEY]: tabId,
    [BAR_KEY]: bar,
  });
  await setSiteTab(setId, tabId);
  await inject(tabId);
  notifyPanel();
  return true;
}

/** Pick the control on the Page bar: the next click on that tab is the fix. */
async function armBar(sender: chrome.runtime.MessageSender): Promise<void> {
  const bar = await readBar();
  const tabId = sender.tab?.id;
  if (!bar || bar.armed || tabId !== bar.tabId || sender.frameId !== 0) return;
  if (!(await staffDevice())) return;
  const url = sender.tab?.url;
  if (!url?.startsWith('https:') || !toUrlPattern(url)) return;
  const pick = await readPick();
  if (
    !ports.has(bar.setId) ||
    (!bar.record && (pick?.setId !== bar.setId || pick.stepId !== bar.stepId))
  ) {
    await endBar('failed');
    return;
  }
  await session.remove([PICKS_KEY, PICKING_KEY]);
  await session.set({
    [RECORDING_KEY]: tabId,
    [BAR_KEY]: { ...bar, armed: true },
  });
  await chrome.tabs
    .sendMessage(tabId, { type: 'rec/arm' })
    .catch(() => undefined);
  notifyPanel();
}

/** Sends one recorded click to the tour as it is made, and shows the new count on the bar. */
async function addBarStep(bar: BarFix, capture: RawCapture): Promise<void> {
  const sent = await send(bar.setId, [await fixStepOf(capture)]).catch(
    () => false
  );
  if (!sent || !ports.has(bar.setId)) return;
  const count = ((await readBarCount()) ?? 0) + 1;
  await session.set({ [BAR_COUNT_KEY]: count });
  const now = await readBar();
  if (now?.record && now.tabId === bar.tabId) {
    await session.set({ [BAR_KEY]: { ...now, count } });
    await chrome.tabs
      .sendMessage(bar.tabId, { type: 'rec/barCount', count }, { frameId: 0 })
      .catch(() => undefined);
  }
}

/** Sends the Page bar's pick as the fix, takes the bar away and brings SpartBoard back to the front. */
async function finishBarFix(bar: BarFix, capture: RawCapture): Promise<void> {
  const sent = await sendFix(
    { setId: bar.setId, stepId: bar.stepId },
    await fixStepOf(capture)
  ).catch(() => false);
  await session.remove(BAR_KEY);
  await stopRecording();
  if (sent && bar.recheck)
    // After the fix itself, so the editor has saved it before it checks again.
    postToEditors(bar.setId, { type: 'recorder/recheck', setId: bar.setId });
  else if (sent) await focusTab(bar.editorTabId);
  else
    postToEditors(bar.setId, {
      type: 'recorder/fix-ended',
      setId: bar.setId,
      stepId: bar.stepId,
      why: 'failed',
    });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where a click inside a frame sits in the top viewport, or null when an ancestor can't place its child. */
async function placeInTop(
  tabId: number,
  frameId: number,
  frames: readonly chrome.webNavigation.GetAllFrameResultDetails[],
  rect: Rect
): Promise<{ rect: Rect; viewport: Size } | null> {
  const byId = new Map(frames.map((f) => [f.frameId, f]));
  let out = rect;
  let viewport: Size | null = null;
  for (let f = byId.get(frameId); f && f.frameId !== 0;) {
    const child = f;
    const siblings = frames
      .filter((s) => s.parentFrameId === child.parentFrameId)
      .sort((a, b) => a.frameId - b.frameId);
    const reply = (await chrome.tabs
      .sendMessage(
        tabId,
        {
          type: 'rec/frameRect',
          url: child.url,
          index: siblings.findIndex((s) => s.frameId === child.frameId),
        },
        { frameId: child.parentFrameId }
      )
      .catch(() => null)) as FrameRectReply | null;
    if (!reply?.ok) return null;
    out = offsetRect(out, reply);
    viewport = reply.viewport;
    f = byId.get(child.parentFrameId);
  }
  return viewport ? { rect: out, viewport } : null;
}

/** Records one press; `shot` runs once its picture is taken or skipped, so the frame can let the press reach the page. */
async function onClick(
  target: CapturedTarget,
  sender: chrome.runtime.MessageSender,
  shot: () => void
): Promise<void> {
  try {
    await recordClick(target, sender, shot);
  } finally {
    shot();
  }
}

async function recordClick(
  target: CapturedTarget,
  sender: chrome.runtime.MessageSender,
  shot: () => void
): Promise<void> {
  const tabId = sender.tab?.id;
  const frameId = sender.frameId ?? 0;
  // The page the click happened on, read before any wait lets it navigate.
  const clickedUrl = sender.tab?.url;
  const urlPattern = clickedUrl ? toUrlPattern(clickedUrl) : null;
  if (tabId === undefined || !urlPattern) return;
  if (tabId !== (await recordingTab())) return;
  const bar = await readBar();
  // A pick from the Page bar needs no side panel.
  const viaBar = !!bar && bar.armed && bar.tabId === tabId;
  if (!viaBar && !(await panelOpen())) {
    await stopRecording();
    return;
  }
  const wait = lastCapture + MIN_CAPTURE_GAP_MS - Date.now();
  lastCapture = Math.max(Date.now(), lastCapture + MIN_CAPTURE_GAP_MS);
  if (wait > 0) await sleep(wait);
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  const frames = (await chrome.webNavigation.getAllFrames({ tabId })) ?? [];
  // Only the recorded tab's own screen, still on the clicked page; otherwise no picture.
  const screenshot =
    tab.active && clickedUrl && tab.url === clickedUrl
      ? await captureBlurred(tab, frames, clickedUrl)
      : null;
  shot();
  const path = frameId === 0 ? [] : framePath(frames, frameId);
  const placed =
    frameId === 0
      ? { rect: target.rect, viewport: target.viewport }
      : await placeInTop(tabId, frameId, frames, target.rect);
  const box = placed ? toBox(placed.rect, placed.viewport) : undefined;
  const capture: RawCapture = {
    id: crypto.randomUUID(),
    at: Date.now(),
    screenshot,
    target: placed?.rect ?? null,
    viewport: placed?.viewport ?? target.viewport,
    urlPattern,
    action: target.action,
    locator: {
      ...target.locator,
      ...(path && path.length ? { frames: path } : {}),
      ...(box ? { box } : {}),
    },
  };
  if (viaBar && bar.record) {
    // A click that couldn't be made into a step never holds up the ones after it, or Done.
    barQueue = barQueue
      .then(() => addBarStep(bar, capture))
      .catch(() => undefined);
    await barQueue;
    return;
  }
  if (viaBar) {
    await finishBarFix(bar, capture);
    return;
  }
  await chrome.runtime
    .sendMessage({ type: 'rec/captured', capture })
    .catch(() => undefined);
  // A fix takes one click, while its tour is still open to receive it.
  const pick = await readPick();
  if (pick && ports.has(pick.setId)) await stopRecording();
}

const readPicks = async (): Promise<Picks> => {
  const got = await session.get(PICKS_KEY);
  const picks = got[PICKS_KEY];
  return picks && typeof picks === 'object' ? (picks as Picks) : {};
};

const picksFor = (picks: Picks, url: string | undefined) => {
  const pattern = url ? toUrlPattern(url) : null;
  return (pattern && picks[pattern]) || [];
};

const blurPicking = async (): Promise<boolean> =>
  (await session.get(PICKING_KEY))[PICKING_KEY] === true;

/** A frame's reply, or null when it has no recorder or doesn't answer in time. */
const ask = (tabId: number, frameId: number, msg: object) =>
  Promise.race([
    chrome.tabs.sendMessage(tabId, msg, { frameId }).catch(() => null),
    sleep(FRAME_REPLY_MS).then(() => null),
  ]);

/** Tells frames whether Click to blur is on, with the picks already made on each one's page. */
async function syncBlurMode(tabId: number, frameIds?: number[]): Promise<void> {
  const on = await blurPicking();
  const picks = await readPicks();
  const frames = (await chrome.webNavigation.getAllFrames({ tabId })) ?? [];
  await Promise.all(
    frames
      .filter((f) => !frameIds || frameIds.includes(f.frameId))
      .map((f) =>
        ask(tabId, f.frameId, {
          type: 'rec/blurMode',
          on,
          picks: picksFor(picks, f.url),
        })
      )
  );
}

async function setBlurPicking(on: boolean): Promise<boolean> {
  const tabId = await recordingTab();
  if (tabId === null && on) return false;
  await session.set({ [PICKING_KEY]: on });
  if (tabId !== null) await syncBlurMode(tabId);
  notifyPanel();
  return true;
}

async function onBlurPick(
  selector: string,
  on: boolean,
  sender: chrome.runtime.MessageSender
): Promise<void> {
  const pattern = sender.url ? toUrlPattern(sender.url) : null;
  if (!pattern || sender.tab?.id !== (await recordingTab())) return;
  if (!(await blurPicking())) return;
  const picks = await readPicks();
  const kept = (picks[pattern] ?? []).filter((s) => s !== selector);
  picks[pattern] = (on ? [...kept, selector] : kept).slice(-MAX_PICKS_PER_PAGE);
  await session.set({ [PICKS_KEY]: picks });
}

// One picture at a time, so one click's blur is never lifted by another's.
let shooting: Promise<unknown> = Promise.resolve();

type Frame = chrome.webNavigation.GetAllFrameResultDetails;

/** The top frame's child frames that hold each unconfirmed frame, by url and sibling index; null when one can't be placed. */
export function framesToCover(
  frames: readonly Frame[],
  unconfirmed: readonly number[]
): FrameRef[] | null {
  const byId = new Map(frames.map((f) => [f.frameId, f]));
  const children = frames
    .filter((f) => f.parentFrameId === 0)
    .sort((a, b) => a.frameId - b.frameId);
  const out = new Map<number, FrameRef>();
  for (const id of unconfirmed) {
    let f = byId.get(id);
    while (f && f.parentFrameId !== 0) f = byId.get(f.parentFrameId);
    if (!f) return null;
    const child = f;
    out.set(child.frameId, {
      url: child.url,
      index: children.findIndex((c) => c.frameId === child.frameId),
    });
  }
  return [...out.values()];
}

/** Whether the recorded tab is still the one showing, on the clicked page. */
const stillShowing = async (tab: chrome.tabs.Tab, clickedUrl: string) => {
  const now = await chrome.tabs.get(tab.id ?? -1).catch(() => null);
  return (
    !!now?.active && now.url === clickedUrl && now.windowId === tab.windowId
  );
};

/** The tab's screen with every frame blurred and the Recording pill hidden; null unless all of it could be blurred. */
function captureBlurred(
  tab: chrome.tabs.Tab,
  frames: readonly Frame[],
  clickedUrl: string
): Promise<string | null> {
  const run = shooting.then(() => shoot(tab, frames, clickedUrl));
  shooting = run.catch(() => undefined);
  return run;
}

async function shoot(
  tab: chrome.tabs.Tab,
  frames: readonly Frame[],
  clickedUrl: string
): Promise<string | null> {
  const tabId = tab.id;
  if (tabId === undefined) return null;
  const blur = await readBlurSettings();
  const picks = await readPicks();
  const targets = frames.some((f) => f.frameId === 0)
    ? frames.map((f) => ({ frameId: f.frameId, url: f.url }))
    : [{ frameId: 0, url: tab.url }];
  const ready = await Promise.all(
    targets.map((f) =>
      ask(tabId, f.frameId, {
        type: 'rec/shoot',
        blur,
        picks: picksFor(picks, f.url),
      })
    )
  );
  try {
    // Only the blurred picture may exist: the top frame must confirm, and it blurs any frame that didn't.
    if (ready[targets.findIndex((f) => f.frameId === 0)] !== true) return null;
    const unconfirmed = targets
      .filter((f, i) => f.frameId !== 0 && ready[i] !== true)
      .map((f) => f.frameId);
    if (unconfirmed.length) {
      const cover = framesToCover(frames, unconfirmed);
      if (!cover) return null;
      const covered: unknown = await ask(tabId, 0, {
        type: 'rec/cover',
        frames: cover,
      });
      if (covered !== true) return null;
    }
    if (!(await stillShowing(tab, clickedUrl))) return null;
    const image = await chrome.tabs
      .captureVisibleTab(tab.windowId, { format: 'png' })
      .catch(() => null);
    return image && (await stillShowing(tab, clickedUrl)) ? image : null;
  } finally {
    await Promise.all(
      targets.map((f) => ask(tabId, f.frameId, { type: 'rec/shot' }))
    );
  }
}

// The protocol each editor said it reviews; one that never said gets only the clues every page reviews.
const pageProtocols = new WeakMap<chrome.runtime.Port, number>();

const stepMessage = (
  port: chrome.runtime.Port,
  type: 'recorder/step' | 'recorder/repicked',
  setId: string,
  step: RecordedWebStep
) => ({
  type,
  setId,
  step: stepForPage(step, pageProtocols.get(port) ?? 0),
});

const postStep = (
  setId: string,
  type: 'recorder/step' | 'recorder/repicked',
  step: RecordedWebStep
) =>
  ports.get(setId)?.forEach((p) => {
    try {
      p.postMessage(stepMessage(p, type, setId, step));
    } catch {
      // A closed editor just misses it; the outbox re-sends on attach.
    }
  });

/** False when the outbox can't hold the steps, so the panel keeps its copy. */
async function send(setId: string, steps: RecordedWebStep[]): Promise<boolean> {
  const box = await readOutbox();
  const queued = box[setId] ?? [];
  const ids = new Set(queued.map((s) => s.id));
  box[setId] = [...queued, ...steps.filter((s) => !ids.has(s.id))];
  const stored = await writeOutbox(box).then(
    () => true,
    () => false
  );
  if (!stored) return false;
  for (const step of steps) postStep(setId, 'recorder/step', step);
  notifyPanel();
  return true;
}

/** Sends the picked click as the new target and picture of the step SpartBoard asked to fix. */
async function sendFix(
  forPick: RecorderPick,
  step: RecordedWebStep
): Promise<boolean> {
  const pick = await readPick();
  // A click picked for another step never overwrites this one.
  if (
    !pick ||
    !ports.has(pick.setId) ||
    pick.setId !== forPick.setId ||
    pick.stepId !== forPick.stepId
  )
    return false;
  const { tip: _tip, ...rest } = step;
  const fixed: RecordedWebStep = { ...rest, id: pick.stepId };
  const box = await readBox(FIXES_KEY);
  box[pick.setId] = [
    ...(box[pick.setId] ?? []).filter((s) => s.id !== fixed.id),
    fixed,
  ];
  const stored = await session.set({ [FIXES_KEY]: box }).then(
    () => true,
    () => false
  );
  if (!stored) return false;
  await session.remove(PICK_KEY);
  postStep(pick.setId, 'recorder/repicked', fixed);
  notifyPanel();
  return true;
}

async function ack(setId: string, stepId: string): Promise<void> {
  for (const key of [OUTBOX_KEY, FIXES_KEY]) {
    const box = await readBox(key);
    const left = (box[setId] ?? []).filter((s) => s.id !== stepId);
    if (left.length) box[setId] = left;
    else delete box[setId];
    await session.set({ [key]: box });
  }
  notifyPanel();
}

/** Port messages from a trusted SpartBoard tab; the caller already checked the sender and port name. */
export function handleRecorderPort(port: chrome.runtime.Port): void {
  let attached: string | null = null;
  port.onMessage.addListener((raw) => {
    const msg = parseRecorderPageMessage(raw);
    if (!msg) return;
    // Recorded before the attach that follows it, so no step goes out first.
    if (msg.type === 'recorder/hello') {
      pageProtocols.set(port, msg.protocol);
      return;
    }
    void (async () => {
      if (!(await staffDevice())) {
        port.disconnect();
        return;
      }
      if (msg.type === 'recorder/attach') {
        if (attached && attached !== msg.setId)
          ports.get(attached)?.delete(port);
        attached = msg.setId;
        const set = ports.get(msg.setId) ?? new Set();
        set.add(port);
        ports.set(msg.setId, set);
        titles.set(msg.setId, msg.title);
        port.postMessage({ type: 'recorder/attached', setId: msg.setId });
        for (const step of (await readOutbox())[msg.setId] ?? [])
          port.postMessage(stepMessage(port, 'recorder/step', msg.setId, step));
        for (const step of (await readBox(FIXES_KEY))[msg.setId] ?? [])
          port.postMessage(
            stepMessage(port, 'recorder/repicked', msg.setId, step)
          );
        notifyPanel();
      } else if (msg.type === 'recorder/ack' && msg.setId === attached) {
        await ack(msg.setId, msg.stepId);
      } else if (msg.type === 'recorder/repick' && msg.setId === attached) {
        await session.set({
          [PICK_KEY]: { setId: msg.setId, stepId: msg.stepId },
        });
        // The fix click must record, not pick something to blur.
        await setBlurPicking(false);
      } else if (
        (msg.type === 'recorder/fix' || msg.type === 'recorder/record') &&
        msg.setId === attached &&
        msg.play
      ) {
        await waitForPlay(
          msg.type === 'recorder/fix'
            ? msg
            : { ...msg, stepId: '', retake: false, record: true },
          port.sender?.tab?.id ?? null
        );
      } else if (msg.type === 'recorder/fix' && msg.setId === attached) {
        const opened = await openFix(msg, port.sender?.tab?.id ?? null);
        if (!opened)
          port.postMessage({
            type: 'recorder/fix-ended',
            setId: msg.setId,
            stepId: msg.stepId,
            why: 'failed',
          });
      } else if (msg.type === 'recorder/record' && msg.setId === attached) {
        const opened = await openFix(
          { ...msg, stepId: '', retake: false, record: true },
          port.sender?.tab?.id ?? null
        );
        if (!opened)
          port.postMessage({
            type: 'recorder/record-ended',
            setId: msg.setId,
            added: 0,
            failed: true,
          });
      }
    })();
  });
  port.onDisconnect.addListener(() => {
    if (!attached) return;
    const set = ports.get(attached);
    set?.delete(port);
    if (set && set.size === 0) {
      const closed = attached;
      ports.delete(closed);
      titles.delete(closed);
      // A fix for a tour no tab has open any more is dropped with it.
      void readPick().then((pick) =>
        pick?.setId === closed && !ports.has(closed)
          ? session.remove(PICK_KEY)
          : undefined
      );
      void readBar().then((bar) =>
        bar?.setId === closed && !ports.has(closed) ? endBar(null) : undefined
      );
      void readWaiting().then((waiting) =>
        waiting?.setId === closed && !ports.has(closed)
          ? session.remove(WAITING_KEY)
          : undefined
      );
    }
    notifyPanel();
  });
}

/** Wires the recorder into the service worker: panel and content-script messages and re-injection; the worker sets the panel behaviour (studentMode.ts). */
export function installRecorder(
  origins: readonly string[] = [],
  staff?: () => Promise<boolean>
): void {
  if (staff) staffDevice = staff;
  intake = createIntake(origins, notifyPanel);

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (sender.tab) {
      if (isRecorderInternal(msg, 'rec/click')) {
        let replied = false;
        void onClick(msg.target, sender, () => {
          if (replied) return;
          replied = true;
          reply(true);
        });
        return true;
      }
      if (isRecorderInternal(msg, 'rec/blurPick'))
        void onBlurPick(msg.selector, msg.on, sender);
      // The Page bar's own buttons, pressed in the fix's tab.
      if (isRecorderInternal(msg, 'rec/barPick')) void armBar(sender);
      if (isRecorderInternal(msg, 'rec/barCancel'))
        void readBar().then((bar) =>
          bar && bar.tabId === sender.tab?.id ? endBar('cancelled') : undefined
        );
      // Start over: the bar goes, and the editor plays the tour again from its start page.
      if (isRecorderInternal(msg, 'rec/barRestart'))
        void readBar().then(async (bar) => {
          if (!bar?.played || bar.armed || bar.tabId !== sender.tab?.id) return;
          await endBar(null);
          postToEditors(bar.setId, {
            type: 'recorder/restart',
            setId: bar.setId,
          });
        });
      if (isRecorderInternal(msg, 'rec/barDone'))
        void readBar().then((bar) =>
          bar?.record && bar.tabId === sender.tab?.id
            ? endBar('done')
            : undefined
        );
      return false;
    }
    if (!isPanel(sender)) return false;
    if (isRecorderInternal(msg, 'rec/status')) {
      void status().then(reply);
      return true;
    }
    // Recording starts only here: a press in the side panel, never a page message.
    if (isRecorderInternal(msg, 'rec/start')) {
      void startRecording(msg.tabId).then(reply);
      return true;
    }
    if (isRecorderInternal(msg, 'rec/setBlurPicking')) {
      void setBlurPicking(msg.on).then(reply, () => reply(false));
      return true;
    }
    if (isRecorderInternal(msg, 'rec/stop')) {
      void stopRecording().then(() => reply(true));
      return true;
    }
    if (isRecorderInternal(msg, 'rec/intakeSave')) {
      if (!intake) return false;
      void intake
        .save(msg.target, msg.title, msg.steps, msg.jobId)
        .then(reply, () => reply(null));
      return true;
    }
    for (const type of [
      'rec/intakeOpen',
      'rec/intakeRetry',
      'rec/intakeIdle',
    ] as const) {
      if (!isRecorderInternal(msg, type) || !intake) continue;
      const run =
        type === 'rec/intakeOpen'
          ? intake.ensure()
          : type === 'rec/intakeRetry'
            ? intake.retry()
            : intake.idle();
      void run.then(
        () => reply(true),
        () => reply(false)
      );
      return true;
    }
    if (isRecorderInternal(msg, 'rec/sendFix')) {
      void sendFix({ setId: msg.setId, stepId: msg.stepId }, msg.step).then(
        reply,
        () => reply(false)
      );
      return true;
    }
    if (isRecorderInternal(msg, 'rec/cancelPick')) {
      void session.remove(PICK_KEY).then(() => {
        notifyPanel();
        reply(true);
      });
      return true;
    }
    if (isRecorderInternal(msg, 'rec/send')) {
      if (!ports.has(msg.setId) || !msg.steps.every(isRecordedStep)) {
        reply(false);
        return false;
      }
      void send(msg.setId, msg.steps).then(reply, () => reply(false));
      return true;
    }
    return false;
  });

  // A worker that restarted with no panel open never resumes an old recording.
  void Promise.all([panelOpen(), readBar()]).then(([open, bar]) => {
    if (!open && !bar?.armed) void stopRecording();
  });

  // Recording lasts only while the side panel is open.
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PANEL_PORT || !isPanel(port.sender ?? {})) return;
    // A pick started from the Page bar carries on without the panel.
    port.onDisconnect.addListener(
      () =>
        void readBar().then((bar) => (bar?.armed ? undefined : stopRecording()))
    );
  });

  // New documents and frames added later get the click listener again.
  chrome.webNavigation.onDOMContentLoaded.addListener((d) => {
    void Promise.all([recordingTab(), readBar()]).then(([tabId, bar]) => {
      if (tabId === d.tabId || bar?.tabId === d.tabId)
        void inject(d.tabId, [d.frameId]).then(() =>
          syncBlurMode(d.tabId, [d.frameId])
        );
    });
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    intake?.tabRemoved(tabId);
    void recordingTab().then((id) => {
      if (id === tabId) void stopRecording();
    });
    // Closing the site tab ends its fix.
    void readBar().then((bar) =>
      bar?.tabId === tabId ? endBar('cancelled') : undefined
    );
  });
}
