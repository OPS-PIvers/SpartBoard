import type { AheadStep, FrameCommand, FrameReport } from './frameScript';
import {
  type FoundMatch,
  goUrlOf,
  isMessage,
  patternHost,
  type PlaybackStep,
  reducePlayback,
  startPlayback,
  switchAfter,
  targetedFrom,
  type PlaybackEvent,
  type PlaybackState,
} from './progress';
import {
  parseWebTourLocator,
  type WebTourPictureBytes,
  type WebTourPortPost,
} from '@/components/tours/web/extensionProtocol';
import type {
  TourMarkupShape,
  WebTourCheckResult,
  WebTourLocator,
} from '@/types';
import { skipsWhenMissing } from './conditions';
import {
  checkFixClues,
  fixKey,
  runFixClues,
} from '@/components/tours/web/fixClues';
import type {
  OverlayAction,
  OverlayAhead,
  OverlayState,
} from '../overlay/overlayState';
import type { ParsedStart } from './startMessage';
import { matchesUrlPattern } from './urlPattern';
import {
  LOOKAHEAD_STEPS,
  lookaheadIndices,
  skippedIndices,
  takeBackUrl,
  WEB_WAITING_AFTER_MS,
} from '@/components/tours/playbackEngine';

export interface HostFrame {
  frameId: number;
  parentFrameId: number;
  url: string;
}

export type OverlayMessage =
  { type: 'overlay/render'; state: OverlayState } | { type: 'overlay/unmount' };

export type ProgressPost = WebTourPortPost;

/** The Chrome APIs playback needs, so the controller runs against a fake in tests. */
export interface PlaybackHost {
  openTab(url: string): Promise<number>;
  /** Brings an open tab and its window to the front; false when the tab is gone. */
  focusTab(tabId: number): Promise<boolean>;
  /** A check started with `stopAt` reached that step's page and ended there: the tab is ready for the fix or recording waiting on it. */
  arrived?(tabId: number, setId: string): Promise<void>;
  /** Starts a pick for this check's step in its own tab; false when nothing can take the fix. Absent = no Pick in a check. */
  pickHere?(
    tabId: number,
    setId: string,
    stepId: string,
    n: number
  ): Promise<boolean>;
  /** An open tab's top address, or null when the tab is gone. */
  tabUrl(tabId: number): Promise<string | null>;
  navigate(tabId: number, url: string): Promise<void>;
  closeTab(tabId: number): Promise<void>;
  frames(tabId: number): Promise<HostFrame[]>;
  /** Injects the locator script into frames (and the overlay into those listed), idempotently. */
  inject(tabId: number, frameIds: number[], overlay: boolean): Promise<void>;
  sendToFrame(
    tabId: number,
    frameId: number,
    msg: FrameCommand | OverlayMessage
  ): void;
  load<T>(key: string): Promise<T | undefined>;
  save(entries: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  post(setId: string, msg: ProgressPost): void;
  setTimer(ms: number, cb: () => void): void;
  /** A wake-up that survives a worker restart, after which `sweep` re-checks timeouts. */
  backstop(): void;
  now(): number;
}

/** A tour waiting for its start page (WEB_TOURS_HELP_PANEL.md H1-H3). */
interface ArmState {
  since: number;
  /** The start page's host, which a sign-in round trip leaves and comes back to. */
  host: string;
  /** The tab left the host since it last loaded a page there. */
  leftHost: boolean;
  /** The one automatic trip to the start page has been made (H2). */
  navigated: boolean;
  /** The chip offers "Go to the start" instead of navigating again. */
  goStart: boolean;
  /** The page it waits for when that isn't the tour's start, e.g. a start on a later site's step. */
  url?: string;
}

interface TabRecord {
  tabId: number;
  state: PlaybackState;
  /** Changes on every new seek, so stale frame reports are ignored. */
  token: string;
  seq: number;
  targetFrameId: number | null;
  /** A subframe whose overlay is mounted (drawing the spotlight, or waiting for it), so it can be cleared when the target moves. */
  litFrameId: number | null;
  /** The one subframe the current step's target is sought in, whose overlay mounts while it searches. */
  idleFrameId?: number | null;
  /** Subframes already running the overlay, by the address they loaded it at. */
  overlayFrames?: Record<number, string>;
  url: string;
  /** When the current seek began, so a restarted worker can still time it out. */
  seekAt: number;
  /** Last match posted per step, so an unchanged repeat isn't posted again. */
  posted: Record<string, FoundMatch | 'none'>;
  /** Step index of the last step post, so a revisit found by the same clue still moves the hub's marker. */
  postedIndex: number;
  /** Step index on which a page actually loaded and didn't match, so only a real wrong page counts as a miss. */
  wrongPageIndex?: number;
  /** Check mode (C12): posts only check results, never a run's progress. */
  check?: boolean;
  /** A check that does the steps carrying `press` itself and moves past messages. */
  auto?: boolean;
  /** A check's SpartBoard tab, brought back to the front when the run ends. */
  editorTabId?: number;
  /** A check hurries through the steps before this index. */
  fastTo?: number;
  /** A check ends on reaching this step's page and hands its tab over. */
  stopAt?: number;
  /** Check mode: the page's id for the run, echoed in every result. */
  runId?: string;
  /** Check mode: the latest result posted per step. */
  results?: Record<string, WebTourCheckResult>;
  /** Check mode: the step whose press the page could not do. */
  stuckStep?: string;
  /** Check mode: the seek whose candidates tied. */
  ambiguousToken?: string;
  /** The closest candidate a frame found for the current seek when nothing matched (C14). */
  candidate?: { token: string; fix: WebTourLocator };
  /** The fix last suggested per step, replayed to a page that reconnects; the same clues aren't posted twice. */
  fixes?: Record<string, WebTourLocator>;
  /** Set while the tour is armed. */
  arm?: ArmState;
  /** Top-frame addresses this run loaded, newest last, for Take me back (TOURS_10X.md P5). */
  visited?: string[];
  /** Steps whose Take me back was used; it navigates once per step so it can't loop. */
  tookBack?: string[];
  /** The tab this run last used on each of the tour's sites, so a switch back reuses it (X3). */
  siteTabs?: Record<string, number>;
}

/** How long a step looks for its target before the tip folds into the waiting chip (P4). */
export const FALLBACK_MS = WEB_WAITING_AFTER_MS;
/** A step that plays only if its target shows up waits as long as every step used to before it is left out (E6); it never shows the chip. */
export const CONDITION_WAIT_MS = FALLBACK_MS;
const waitFor = (step: PlaybackStep | undefined) =>
  step && skipsWhenMissing(step) ? CONDITION_WAIT_MS : FALLBACK_MS;
/** Addresses kept for Take me back. */
const VISITED_KEPT = 30;
/** How long an armed tour waits for its site before it stops (H3). */
export const ARM_MS = 10 * 60 * 1000;
const tabKey = (tabId: number) => `wt:tab:${tabId}`;
const picKey = (tabId: number, stepId: string) => `wt:pic:${tabId}:${stepId}`;
const TABS_KEY = 'wt:tabs';
const CHECK_ENDS_KEY = 'wt:checkEnds';
/** Ended check runs kept for an editor that reconnects late. */
export const CHECK_ENDS_KEPT = 5;
export const CHECK_END_KEEP_MS = 10 * 60 * 1000;

interface EndedCheck {
  setId: string;
  runId: string;
  at: number;
  posts: ProgressPost[];
}
// Not a real tab id: the queue that keeps two starts from racing.
const START_QUEUE = -1;
const TABS_QUEUE = -2;
const CHECK_ENDS_QUEUE = -3;
/** The session store holds 10 MB; one tour's record and pictures stay under this. */
export const SESSION_BUDGET = 9 * 1024 * 1024;
const MAX_TITLE = 200;
const isWebPage = (url: string) => /^https?:\/\//.test(url);
const hostOf = (url: string) => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
};

const statusOf = (rec: { state: PlaybackState }) => rec.state.status;
const finishedStatus = (s: PlaybackState) =>
  s.status === 'done' || s.status === 'exited';

/** A step's check result from how it was found; an unfound step whose candidates tied is `ambiguous`. */
export const checkResultOf = (
  match: FoundMatch | 'none',
  tied: boolean
): WebTourCheckResult =>
  match === 'role'
    ? 'found'
    : match === 'score'
      ? 'weak'
      : tied
        ? 'ambiguous'
        : 'none';

/** The frame ids whose chain of addresses matches the step's recorded frames; empty when none do. */
export function framesForStep(
  frames: HostFrame[],
  path: { urlPattern: string; index: number }[]
): number[] {
  if (path.length === 0) return [0];
  const byId = new Map(frames.map((f) => [f.frameId, f]));
  // Null when a parent isn't listed yet, so a partial chain never passes for a shorter path.
  const chain = (f: HostFrame): HostFrame[] | null => {
    const out: HostFrame[] = [];
    let c: HostFrame | undefined = f;
    while (c && c.frameId !== 0) {
      out.unshift(c);
      c = byId.get(c.parentFrameId);
    }
    return c ? out : null;
  };
  const hits = frames.filter((f) => {
    const c = chain(f);
    return (
      c !== null &&
      c.length === path.length &&
      c.every((cf, i) => matchesUrlPattern(path[i].urlPattern, cf.url))
    );
  });
  if (hits.length <= 1) return hits.map((f) => f.frameId);
  // Several frames match: prefer chains whose frames sit at the recorded positions among their parents' frames.
  const position = (f: HostFrame) =>
    frames.filter((o) => o.parentFrameId === f.parentFrameId).indexOf(f);
  const score = (f: HostFrame) =>
    (chain(f) ?? []).filter((cf, i) => position(cf) === path[i].index).length;
  return hits
    .map((f) => ({ f, s: score(f) }))
    .sort((a, b) => b.s - a.s)
    .map(({ f }) => f.frameId);
}

export function createPlaybackController(host: PlaybackHost) {
  // One event at a time per tab, so two frame reports can't overwrite each other's saved state.
  const queues = new Map<number, Promise<unknown>>();
  const serial = <T>(tabId: number, fn: () => Promise<T>): Promise<T> => {
    const run = (queues.get(tabId) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => undefined);
    queues.set(tabId, tail);
    void tail.then(() => {
      if (queues.get(tabId) === tail) queues.delete(tabId);
    });
    return run;
  };
  const load = (tabId: number) => host.load<TabRecord>(tabKey(tabId));
  const store = (rec: TabRecord) => host.save({ [tabKey(rec.tabId)]: rec });

  const trackTab = (tabId: number, add: boolean) =>
    serial(TABS_QUEUE, async () => {
      const tabs = new Set((await host.load<number[]>(TABS_KEY)) ?? []);
      if (add) tabs.add(tabId);
      else tabs.delete(tabId);
      await host.save({ [TABS_KEY]: [...tabs] });
    });

  /** The step picture for the overlay, with its markup when it has some (E5). */
  async function pictureAndMarkup(rec: TabRecord): Promise<{
    picture: WebTourPictureBytes | null;
    markup?: TourMarkupShape[];
    target?: PlaybackStep['target'];
  }> {
    const pic = await picture(rec);
    const step = rec.state.tour.steps[rec.state.index];
    if (!pic) return { picture: null };
    return {
      picture: pic,
      ...(step?.markup?.length ? { markup: step.markup } : {}),
      ...(step?.target ? { target: step.target } : {}),
    };
  }

  async function picture(rec: TabRecord): Promise<WebTourPictureBytes | null> {
    const step = rec.state.tour.steps[rec.state.index];
    if (!step?.hasPicture) return null;
    if (rec.state.status !== 'fallback' && rec.state.status !== 'wrong-page')
      return null;
    return (
      (await host.load<WebTourPictureBytes>(picKey(rec.tabId, step.id))) ?? null
    );
  }

  async function render(rec: TabRecord) {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    if (state.status === 'exited' || !step) {
      host.sendToFrame(rec.tabId, 0, { type: 'overlay/unmount' });
      for (const id of new Set([rec.targetFrameId, rec.litFrameId])) {
        if (id !== null && id !== 0)
          host.sendToFrame(rec.tabId, id, { type: 'overlay/unmount' });
      }
      return;
    }
    if (state.status === 'armed') {
      host.sendToFrame(rec.tabId, 0, {
        type: 'overlay/render',
        state: notice(rec, 'armed'),
      });
      return;
    }
    const shownIn =
      state.status === 'shown' && !isMessage(step) ? rec.targetFrameId : null;
    const settled = state.status === 'shown' || state.status === 'fallback';
    const switching = state.status === 'switch';
    const ahead =
      state.status === 'shown'
        ? switchAfter(state.tour.steps, state.index)
        : null;
    // A message before a switch whose site the learner is already on keeps plain Next.
    const go = switching
      ? patternHost(step.urlPattern)
      : ahead && hostOf(rec.url) !== ahead
        ? ahead
        : null;
    const base = {
      title: switching ? '' : step.title.slice(0, MAX_TITLE),
      text: switching ? '' : step.text,
      current: state.index + 1,
      total: state.tour.steps.length,
      status: state.status,
      observe: step.action === 'observe',
      ...(rec.check
        ? {
            check: (settled && rec.results?.[step.id]) || ('pending' as const),
          }
        : {}),
      ...checkExtras(rec, step, settled),
    };
    const next = shownIn === 0 && !rec.check ? aheadOf(rec) : undefined;
    const back = takeBackFor(rec) !== null;
    host.sendToFrame(rec.tabId, 0, {
      type: 'overlay/render',
      state: {
        ...base,
        role: 'top',
        targetHere: shownIn === 0,
        ...(await pictureAndMarkup(rec)),
        ...(next ? { ahead: next } : {}),
        skipped: skippedIndices(state, state.tour.steps),
        ...(back ? { takeBack: true } : {}),
        ...(isMessage(step) ? { message: true } : {}),
        ...(go ? { go } : {}),
      },
    });
    // While seeking inside one subframe, its overlay mounts early so the spotlight there needn't wait for it.
    const mounted =
      shownIn ??
      (state.status === 'seeking' ? (rec.idleFrameId ?? null) : null);
    if (
      rec.litFrameId !== null &&
      rec.litFrameId !== 0 &&
      rec.litFrameId !== mounted
    ) {
      host.sendToFrame(rec.tabId, rec.litFrameId, { type: 'overlay/unmount' });
    }
    rec.litFrameId = mounted;
    if (mounted !== null && mounted !== 0) {
      host.sendToFrame(rec.tabId, mounted, {
        type: 'overlay/render',
        state: {
          ...base,
          role: 'target',
          targetHere: mounted === shownIn,
          picture: null,
        },
      });
    }
  }

  /** Where Take me back would go for the current step, or null when it isn't offered (P5). */
  function takeBackFor(rec: TabRecord): string | null {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    if (!step || rec.check) return null;
    if (state.status !== 'fallback' && state.status !== 'wrong-page')
      return null;
    if (rec.tookBack?.includes(step.id)) return null;
    return takeBackUrl(
      step.urlPattern,
      rec.visited ?? [],
      rec.url,
      matchesUrlPattern
    );
  }

  /** The next step's tip, for an overlay whose frame finds it before the worker answers. */
  function aheadOf(rec: TabRecord): OverlayAhead | undefined {
    const cmd = seekCommand(rec);
    const after = rec.state.tour.steps[rec.state.index + 1];
    if (!cmd?.next || !after) return undefined;
    return {
      token: cmd.next.token,
      title: after.title.slice(0, MAX_TITLE),
      text: after.text,
      observe: after.action === 'observe',
    };
  }

  /** The chip state for an armed, moved or stopped tour. */
  function notice(
    rec: TabRecord,
    status: 'armed' | 'moved' | 'stopped'
  ): OverlayState {
    const { state } = rec;
    return {
      title: state.tour.title.slice(0, MAX_TITLE),
      text: '',
      current: Math.min(state.index + 1, state.tour.steps.length),
      total: state.tour.steps.length,
      status,
      role: 'top',
      targetHere: false,
      observe: false,
      picture: null,
      ...(status === 'armed' ? { goStart: !!rec.arm?.goStart } : {}),
    };
  }

  /** The tour's own start url ends the wait, so a wildcard first step opened at the site root still plays. */
  function leavesArm(rec: TabRecord, url: string) {
    if (!rec.arm || rec.state.status !== 'armed') return false;
    const trim = (u: string) => u.replace(/\/$/, '');
    return (
      hostOf(url) === rec.arm.host &&
      trim(url) === trim(rec.arm.url ?? rec.state.tour.startUrl)
    );
  }

  /** An armed tab loaded a page that isn't the start page: a trip off the site and back goes to the start once (H2). */
  async function armedPage(rec: TabRecord, url: string) {
    const arm = rec.arm;
    if (!arm) return;
    const { steps } = rec.state.tour;
    const first = steps[targetedFrom(steps, rec.state.index)];
    // A start page on another host (vids.new) redirects to the step's own site, which counts as the site too.
    const site = hostOf(url);
    if (
      site !== arm.host &&
      (!first || site !== patternHost(first.urlPattern))
    ) {
      rec.arm = { ...arm, leftHost: true, goStart: false };
    } else if (arm.leftHost && !arm.navigated) {
      rec.arm = { ...arm, leftHost: false, navigated: true, goStart: false };
      await host.navigate(rec.tabId, arm.url ?? rec.state.tour.startUrl);
    } else {
      rec.arm = { ...arm, leftHost: false, goStart: true };
    }
  }

  /** Stops a tour that waited too long for its site; the page can start it again. */
  async function expire(rec: TabRecord) {
    for (const f of await host.frames(rec.tabId)) {
      host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
    }
    host.sendToFrame(rec.tabId, 0, {
      type: 'overlay/render',
      state: notice(rec, 'stopped'),
    });
    postEnd(rec, 'exit', rec.state.index);
    await forget(rec);
  }

  const armedOut = (rec: TabRecord) =>
    !!rec.arm &&
    rec.state.status === 'armed' &&
    host.now() - rec.arm.since >= ARM_MS;

  /** Stops every armed tour past its wait; true while one is still waiting. */
  async function expireArmed(): Promise<boolean> {
    let waiting = false;
    for (const tabId of (await host.load<number[]>(TABS_KEY)) ?? []) {
      await serial(tabId, async () => {
        const rec = await load(tabId);
        if (!rec?.arm || rec.state.status !== 'armed') return;
        if (armedOut(rec)) await expire(rec);
        else waiting = true;
      });
    }
    return waiting;
  }

  /** The armed tour waiting for this url's site in another tab, if any. */
  async function armedTabFor(tabId: number, url: string) {
    const site = hostOf(url);
    for (const other of (await host.load<number[]>(TABS_KEY)) ?? []) {
      if (other === tabId) continue;
      const rec = await load(other);
      if (
        rec?.arm &&
        rec.state.status === 'armed' &&
        rec.arm.host === site &&
        !armedOut(rec)
      )
        return other;
    }
    return null;
  }

  /** Moves the run's pictures to another tab one at a time, so two full copies never share the session quota; false if it failed and was undone. */
  async function movePictures(
    rec: TabRecord,
    toTabId: number
  ): Promise<boolean> {
    const done: string[] = [];
    try {
      for (const s of rec.state.tour.steps) {
        if (!s.hasPicture) continue;
        const pic = await host.load<WebTourPictureBytes>(
          picKey(rec.tabId, s.id)
        );
        if (!pic) continue;
        await host.save({ [picKey(toTabId, s.id)]: pic });
        done.push(s.id);
        await host.remove([picKey(rec.tabId, s.id)]);
      }
      return true;
    } catch {
      for (const id of done) {
        const pic = await host.load<WebTourPictureBytes>(picKey(toTabId, id));
        if (pic) await host.save({ [picKey(rec.tabId, id)]: pic });
        await host.remove([picKey(toTabId, id)]);
      }
      return false;
    }
  }

  /** Hands the run to another tab; the tab left behind shows the moved notice (H3, X3). Runs inside the old tab's queue. */
  async function moveRun(
    rec: TabRecord,
    toTabId: number,
    changes: Partial<TabRecord>
  ): Promise<TabRecord | null> {
    const fromTabId = rec.tabId;
    if (!(await movePictures(rec, toTabId))) return null;
    const left = hostOf(rec.url);
    const moved: TabRecord = {
      ...rec,
      tabId: toTabId,
      targetFrameId: null,
      litFrameId: null,
      idleFrameId: null,
      overlayFrames: {},
      ...(left ? { siteTabs: { ...rec.siteTabs, [left]: fromTabId } } : {}),
      ...changes,
    };
    await store(moved);
    await trackTab(toTabId, true);
    await host.remove([
      tabKey(fromTabId),
      ...rec.state.tour.steps.map((s) => picKey(fromTabId, s.id)),
    ]);
    await trackTab(fromTabId, false);
    for (const f of await host.frames(fromTabId)) {
      host.sendToFrame(fromTabId, f.frameId, { type: 'wt:stop' });
      if (f.frameId !== 0)
        host.sendToFrame(fromTabId, f.frameId, { type: 'overlay/unmount' });
    }
    host.sendToFrame(fromTabId, 0, {
      type: 'overlay/render',
      state: notice(rec, 'moved'),
    });
    return moved;
  }

  /** Moves an armed tour to the tab that reached its site, e.g. one LaunchPad opened (H3). */
  function adopt(fromTabId: number, toTabId: number) {
    return serial(fromTabId, async (): Promise<TabRecord | null> => {
      const rec = await load(fromTabId);
      if (!rec?.arm || rec.state.status !== 'armed' || armedOut(rec))
        return null;
      // Arriving from elsewhere counts as a trip off the site, so a landing page goes to the start once.
      return moveRun(rec, toTabId, {
        arm: { ...rec.arm, leftHost: true, navigated: false, goStart: false },
      });
    });
  }

  /** The site a running tour moves on to next: the switch tip's, or the one after the Message steps it is on (X4). */
  function nextSiteOf(rec: TabRecord): { host: string; index: number } | null {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    if (!step) return null;
    if (state.status === 'switch')
      return { host: patternHost(step.urlPattern), index: state.index };
    if (!isMessage(step) || finishedStatus(state) || state.status === 'armed')
      return null;
    const index = targetedFrom(state.tour.steps, state.index);
    const goStep = state.tour.steps[index];
    if (!goStep) return null;
    const site = patternHost(goStep.urlPattern);
    // Only Message steps sit between this and the step before the switch.
    const before = state.tour.steps
      .slice(0, state.index)
      .filter((s) => !isMessage(s))
      .at(-1);
    return before && patternHost(before.urlPattern) !== site
      ? { host: site, index }
      : null;
  }

  /** The running tour whose next site this tab just opened, if any (X4). */
  async function switchTabFor(tabId: number, url: string) {
    const site = hostOf(url);
    for (const other of (await host.load<number[]>(TABS_KEY)) ?? []) {
      if (other === tabId) continue;
      const rec = await load(other);
      if (rec && nextSiteOf(rec)?.host === site && hostOf(rec.url) !== site)
        return other;
    }
    return null;
  }

  /** Moves a running tour to the tab the learner opened on its next site, on that site's first step (X4). */
  function follow(fromTabId: number, toTabId: number, url: string) {
    return serial(fromTabId, async (): Promise<TabRecord | null> => {
      const rec = await load(fromTabId);
      const next = rec ? nextSiteOf(rec) : null;
      if (!rec || !next || next.host !== hostOf(url)) return null;
      const before = rec.state;
      while (rec.state.index < next.index && !finishedStatus(rec.state)) {
        const was = rec.state.index;
        rec.state = reducePlayback(rec.state, { type: 'next', url: rec.url });
        if (rec.state.index === was) return null;
      }
      postProgress(rec, before);
      return moveRun(rec, toTabId, { url: 'about:blank' });
    });
  }

  /** What a check that runs itself adds to the tip: why it stopped on a found step, or that a problem step can be picked here. */
  function checkExtras(
    rec: TabRecord,
    step: PlaybackStep,
    settled: boolean
  ): { checkWait?: 'press' | 'value'; canPick?: true } {
    if (!rec.check || !rec.auto || !settled || step.message) return {};
    const result = rec.results?.[step.id];
    if (result === 'found')
      return step.press === undefined || rec.stuckStep === step.id
        ? {
            checkWait:
              step.action === 'type' || step.action === 'select'
                ? 'value'
                : 'press',
          }
        : {};
    return result && host.pickHere ? { canPick: true } : {};
  }

  /** Go to {host} (X2, X3, X6): finishes a message before a switch, then reuses the run's tab on that site or opens one. */
  async function goSite(given: TabRecord): Promise<void> {
    let rec = given;
    if (
      rec.state.status === 'shown' &&
      switchAfter(rec.state.tour.steps, rec.state.index)
    ) {
      await dispatch(rec, { type: 'next' });
      // A check run may already have crossed inside that dispatch (X5), leaving this tab.
      const now = await load(rec.tabId);
      if (!now) return;
      rec = now;
    }
    if (statusOf(rec) !== 'switch') return;
    const step = rec.state.tour.steps[rec.state.index];
    const site = patternHost(step.urlPattern);
    const url = goUrlOf(step);
    if (!url) return;
    const known = rec.siteTabs?.[site];
    if (known !== undefined && known !== rec.tabId) {
      const at = await host.tabUrl(known).catch(() => null);
      if (at !== null && hostOf(at) === site) {
        const moved = await moveRun(rec, known, { url: at });
        if (!moved) return;
        await host.focusTab(known).catch(() => false);
        if (!matchesUrlPattern(step.urlPattern, at)) {
          await host.navigate(known, url);
          return;
        }
        // In the reused tab's own queue, so a find reported there sees this seek; not awaited, so the two queues never wait on each other.
        void serial(known, async () => {
          const there = await load(known);
          if (!there) return;
          await host.inject(known, [0], true);
          there.url = at;
          await dispatch(there, { type: 'page', url: at });
        }).catch(() => undefined);
        return;
      }
    }
    const tabId = await host.openTab('about:blank');
    const moved = await moveRun(rec, tabId, { url: 'about:blank' });
    if (!moved) {
      await host.closeTab(tabId).catch(() => undefined);
      return;
    }
    await host.navigate(tabId, url);
  }

  /** Posts a candidate's clues for a step that missed or played weak; pages before protocol 7 never get it. */
  function postSuggest(rec: TabRecord, index: number, fix: WebTourLocator) {
    const step = rec.state.tour.steps[index];
    if (!step) return;
    const had = rec.fixes?.[step.id];
    if (had && fixKey(had) === fixKey(fix)) return;
    rec.fixes = { ...rec.fixes, [step.id]: fix };
    const post = suggestPost(rec, index);
    if (post) host.post(rec.state.tour.id, post);
  }

  /** The step's last suggested fix as a post, or null. */
  function suggestPost(rec: TabRecord, index: number): ProgressPost | null {
    const setId = rec.state.tour.id;
    const step = rec.state.tour.steps[index];
    const fix = step ? rec.fixes?.[step.id] : undefined;
    if (!step || !fix) return null;
    return {
      type: 'web-tour/suggest',
      setId,
      stepIndex: index,
      stepId: step.id,
      locator: fix,
      ...(rec.check ? { runId: rec.runId ?? '' } : {}),
    };
  }

  /** Every step's last suggested fix, in step order. */
  const suggestPosts = (rec: TabRecord): ProgressPost[] =>
    rec.state.tour.steps.flatMap((_s, i) => {
      const post = suggestPost(rec, i);
      return post ? [post] : [];
    });

  /** A fix from a frame on the step's own frame path, with its box only from the top frame, whose viewport the box is measured in. */
  async function fixFrom(
    rec: TabRecord,
    frameId: number,
    raw: unknown
  ): Promise<WebTourLocator | null> {
    const step = rec.state.tour.steps[rec.state.index];
    const parsed = parseWebTourLocator(raw);
    if (!step || !parsed || parsed.frames) return null;
    const ids = framesForStep(await host.frames(rec.tabId), step.frames);
    if (!ids.includes(frameId)) return null;
    // A teacher's run keeps only the site's own clues; page words stay the step's (C15).
    const fix = (rec.check ? checkFixClues : runFixClues)(parsed, step.clues);
    if (frameId === 0) return fix;
    const { box: _box, ...rest } = fix;
    return rest;
  }

  function postStep(rec: TabRecord, index: number, match: FoundMatch | 'none') {
    const setId = rec.state.tour.id;
    const step = rec.state.tour.steps[index];
    if (!step) return;
    rec.posted = { ...rec.posted, [step.id]: match };
    rec.postedIndex = index;
    postProgressStep(rec, setId, index, step.id, match);
    // After the miss itself, so the page has the miss to attach it to.
    if (match === 'none' && rec.candidate?.token === rec.token)
      postSuggest(rec, index, rec.candidate.fix);
  }

  function postProgressStep(
    rec: TabRecord,
    setId: string,
    index: number,
    stepId: string,
    match: FoundMatch | 'none'
  ) {
    if (rec.check) {
      const result = checkResultOf(match, rec.ambiguousToken === rec.token);
      rec.results = { ...rec.results, [stepId]: result };
      host.post(setId, {
        type: 'web-tour/check-step',
        setId,
        runId: rec.runId ?? '',
        stepIndex: index,
        stepId,
        result,
      });
      return;
    }
    host.post(setId, {
      type: 'web-tour/step',
      setId,
      stepIndex: index,
      stepId,
      match,
    });
  }

  /** How a run ended; a check run reports only `web-tour/check-end`, so it is never logged as a teacher's run. */
  function postEnd(
    rec: TabRecord,
    kind: 'done' | 'exit' | 'closed',
    stepIndex: number,
    refocus = true
  ) {
    const setId = rec.state.tour.id;
    if (rec.check) {
      const end: ProgressPost = {
        type: 'web-tour/check-end',
        setId,
        runId: rec.runId ?? '',
        stepIndex,
        done: kind === 'done',
      };
      host.post(setId, end);
      rememberCheck(setId, rec.runId ?? '', [
        ...checkResultPosts(rec),
        ...suggestPosts(rec),
        end,
      ]);
      // The results are waiting in SpartBoard, so the author is taken back to them.
      if (refocus && rec.editorTabId !== undefined)
        void host.focusTab(rec.editorTabId).catch(() => false);
    } else if (kind === 'done') {
      host.post(setId, { type: 'web-tour/done', setId });
    } else if (kind === 'exit') {
      host.post(setId, { type: 'web-tour/exit', setId, stepIndex });
    } else {
      host.post(setId, { type: 'web-tour/closed', setId, stepIndex });
    }
  }

  /** Every result of a check run so far, in step order. */
  function checkResultPosts(rec: TabRecord): ProgressPost[] {
    const setId = rec.state.tour.id;
    return rec.state.tour.steps.flatMap((s, i): ProgressPost[] => {
      const result = rec.results?.[s.id];
      return result
        ? [
            {
              type: 'web-tour/check-step',
              setId,
              runId: rec.runId ?? '',
              stepIndex: i,
              stepId: s.id,
              result,
            },
          ]
        : [];
    });
  }

  const loadEnded = async () =>
    ((await host.load<EndedCheck[]>(CHECK_ENDS_KEY)) ?? []).filter(
      (e) => host.now() - e.at < CHECK_END_KEEP_MS
    );

  /** Keeps an ended check run's results and end, so an editor that reconnects late still gets them. */
  function rememberCheck(setId: string, runId: string, posts: ProgressPost[]) {
    void serial(CHECK_ENDS_QUEUE, async () => {
      const kept = [
        ...(await loadEnded()),
        { setId, runId, at: host.now(), posts },
      ];
      await host.save({ [CHECK_ENDS_KEY]: kept.slice(-CHECK_ENDS_KEPT) });
    }).catch(() => undefined);
  }

  /** Check mode: a new seek of a step drops what an earlier visit found, so its result comes from this seek only. */
  function forgetCheckResult(rec: TabRecord, stepId: string) {
    const { [stepId]: _posted, ...posted } = rec.posted;
    const { [stepId]: _result, ...results } = rec.results ?? {};
    const { [stepId]: _matched, ...matched } = rec.state.matched;
    if (rec.stuckStep === stepId) rec.stuckStep = undefined;
    rec.posted = posted;
    rec.results = results;
    rec.state = { ...rec.state, matched };
  }

  /** A step left while still on the wrong page counts as a miss, so a broken page pattern shows in tour health. */
  function postWrongPageMiss(rec: TabRecord, before: PlaybackState) {
    const step = before.tour.steps[before.index];
    if (before.status !== 'wrong-page' || !step) return;
    if (rec.wrongPageIndex !== before.index) return;
    if (before.matched[step.id] !== undefined || step.id in rec.posted) return;
    postStep(rec, before.index, 'none');
  }

  function postProgress(rec: TabRecord, before: PlaybackState) {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    if (
      state.index !== before.index ||
      state.status === 'exited' ||
      state.status === 'done'
    ) {
      postWrongPageMiss(rec, before);
    }
    if (state.status === 'shown' || state.status === 'fallback') {
      const how = state.matched[step.id];
      const match = how === undefined || how === 'picture' ? 'none' : how;
      if (rec.posted[step.id] !== match || rec.postedIndex !== state.index) {
        postStep(rec, state.index, match);
      }
    }
    if (state.status === 'done' && before.status !== 'done') {
      postEnd(rec, 'done', state.index);
    }
    if (
      state.status === 'exited' &&
      before.status !== 'exited' &&
      before.status !== 'done'
    ) {
      postEnd(rec, 'exit', state.index);
    }
  }

  /** The subframes any step's target is in. */
  function targetFrames(rec: TabRecord, frames: HostFrame[]): Set<number> {
    const out = new Set<number>();
    for (const s of rec.state.tour.steps)
      if (s.frames.length > 0)
        for (const id of framesForStep(frames, s.frames)) out.add(id);
    return out;
  }

  /** Loads the overlay into subframes that don't run it yet, so lighting a target there never waits on a 300 KB script; true when any were loaded. */
  async function preloadOverlay(
    rec: TabRecord,
    frames: HostFrame[],
    ids: number[]
  ): Promise<boolean> {
    const todo = frames.filter(
      (f) =>
        f.frameId !== 0 &&
        ids.includes(f.frameId) &&
        rec.overlayFrames?.[f.frameId] !== f.url
    );
    if (todo.length === 0) return false;
    await host.inject(
      rec.tabId,
      todo.map((f) => f.frameId),
      true
    );
    rec.overlayFrames = { ...rec.overlayFrames };
    for (const f of todo) rec.overlayFrames[f.frameId] = f.url;
    return true;
  }

  /** The seek command for the current step, with the step after it when a frame can safely seek that one on its own. */
  function seekCommand(
    rec: TabRecord
  ): Extract<FrameCommand, { type: 'wt:seek' }> | null {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    if (!step) return null;
    const after = state.tour.steps[state.index + 1];
    // The next seek's token, so a frame that moves on by itself reports what the service worker will be waiting for.
    const sameFrames = (s: PlaybackStep) =>
      JSON.stringify(s.frames) === JSON.stringify(step.frames);
    const next =
      after &&
      step.action !== 'observe' &&
      sameFrames(after) &&
      matchesUrlPattern(after.urlPattern, rec.url)
        ? {
            token: `${state.index + 1}:${rec.seq + 1}`,
            clues: after.clues,
            action: after.action,
            index: state.index + 1,
            stepId: after.id,
            ...(rec.check && rec.auto && after.press !== undefined
              ? { press: after.press }
              : {}),
            ...(state.index + 1 < Math.max(rec.fastTo ?? 0, rec.stopAt ?? 0)
              ? { hurry: true as const }
              : {}),
          }
        : undefined;
    // Later steps on this page and frame, watched for a learner who gets ahead (TOURS_10X.md P2).
    const ahead: AheadStep[] = lookaheadIndices(
      state.index,
      state.tour.steps.length,
      LOOKAHEAD_STEPS
    )
      .slice(1)
      .flatMap((i) => {
        const s = state.tour.steps[i];
        return s.action !== 'observe' &&
          sameFrames(s) &&
          matchesUrlPattern(s.urlPattern, rec.url)
          ? [{ index: i, stepId: s.id, clues: s.clues, action: s.action }]
          : [];
      });
    return {
      type: 'wt:seek',
      token: rec.token,
      clues: step.clues,
      action: step.action,
      index: state.index,
      stepId: step.id,
      ...(next ? { next } : {}),
      ...(ahead.length > 0 ? { ahead } : {}),
      ...(rec.check && rec.auto && step.press !== undefined
        ? { press: step.press }
        : {}),
      ...(state.index < Math.max(rec.fastTo ?? 0, rec.stopAt ?? 0)
        ? { hurry: true as const }
        : {}),
    };
  }

  async function seek(rec: TabRecord) {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    const frames = await host.frames(rec.tabId);
    rec.targetFrameId = null;
    rec.idleFrameId = null;
    if (state.status !== 'seeking' || !step) {
      for (const f of frames)
        host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
      return;
    }
    if (rec.check) forgetCheckResult(rec, step.id);
    rec.seq += 1;
    rec.token = `${state.index}:${rec.seq}`;
    const matched = framesForStep(frames, step.frames);
    // A target whose frames moved is still worth looking for anywhere in the tab.
    const ids = matched.length > 0 ? matched : frames.map((f) => f.frameId);
    // A frame given the new seek drops its old one itself, keeping a target it already found for this token.
    for (const f of frames)
      if (!ids.includes(f.frameId))
        host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
    await host.inject(rec.tabId, ids, false);
    const cmd = seekCommand(rec);
    if (cmd) for (const id of ids) host.sendToFrame(rec.tabId, id, cmd);
    // A target inside a frame is lit by that frame's own overlay, normally loaded with the frame; if not, while it searches.
    if (step.frames.length > 0) await preloadOverlay(rec, frames, matched);
    rec.idleFrameId =
      step.frames.length > 0 && matched.length === 1 ? matched[0] : null;
    const token = rec.token;
    rec.seekAt = host.now();
    host.backstop();
    host.setTimer(waitFor(step), () => {
      void serial(rec.tabId, async () => {
        const now = await load(rec.tabId);
        if (now && now.token === token)
          await dispatch(now, { type: 'timeout' });
      });
    });
  }

  /** Hands the current seek to a frame that appeared after it began, without restarting it. */
  async function seekInNewFrame(rec: TabRecord, frameId: number) {
    const step = rec.state.tour.steps[rec.state.index];
    if (!step || !rec.token) return;
    const frames = await host.frames(rec.tabId);
    const ids = framesForStep(frames, step.frames);
    if (ids.length > 0 && !ids.includes(frameId)) return;
    const cmd = seekCommand(rec);
    if (cmd) host.sendToFrame(rec.tabId, frameId, cmd);
  }

  async function dispatch(
    rec: TabRecord,
    event: PlaybackEvent,
    frameId: number | null = null
  ) {
    if (event.type === 'page' && leavesArm(rec, event.url))
      rec.state = { ...rec.state, status: 'seeking' };
    if (event.type === 'page' && isWebPage(event.url)) {
      rec.visited = [
        ...(rec.visited ?? []).filter((u) => u !== event.url),
        event.url,
      ].slice(-VISITED_KEPT);
      const site = hostOf(event.url);
      if (rec.siteTabs?.[site] !== rec.tabId)
        rec.siteTabs = { ...rec.siteTabs, [site]: rec.tabId };
    }
    const before = rec.state;
    const withUrl: PlaybackEvent =
      event.type === 'next' || event.type === 'back' || event.type === 'ahead'
        ? { ...event, url: rec.url }
        : event;
    rec.state = reducePlayback(before, withUrl);
    if (rec.state.status !== 'armed') delete rec.arm;
    else if (event.type === 'page') await armedPage(rec, event.url);
    if (event.type === 'found' && rec.state.status === 'shown')
      rec.targetFrameId = frameId;
    postProgress(rec, before);
    if (event.type === 'page' && rec.state.status === 'wrong-page')
      rec.wrongPageIndex = rec.state.index;
    const moved =
      rec.state.index !== before.index ||
      (rec.state.status === 'seeking' && before.status !== 'seeking') ||
      event.type === 'page';
    if (rec.state.status === 'exited' || rec.state.status === 'done') {
      for (const f of await host.frames(rec.tabId)) {
        host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
      }
    } else if (moved) {
      await seek(rec);
    }
    // A run that was only playing up to a step ends on that step's page, and its tab goes to the fix or recording.
    if (
      rec.check &&
      rec.stopAt !== undefined &&
      (rec.state.status === 'done' ||
        (rec.state.index >= rec.stopAt &&
          (rec.state.status === 'seeking' ||
            rec.state.status === 'shown' ||
            rec.state.status === 'fallback')))
    ) {
      await stopTab(rec);
      await host.arrived?.(rec.tabId, rec.state.tour.id);
      return;
    }
    await render(rec);
    if (rec.state.status === 'exited') {
      await forget(rec);
    } else {
      await store(rec);
      // A check run crosses to the next site by itself, so one Check tour covers every site (X5).
      if (rec.check && rec.state.status === 'switch') await goSite(rec);
      // A check that runs itself has nothing to do on a message but move on.
      else if (
        rec.check &&
        rec.auto &&
        rec.state.status === 'shown' &&
        rec.state.tour.steps[rec.state.index]?.message
      )
        await dispatch(rec, { type: 'next' });
    }
  }

  async function stopTab(rec: TabRecord) {
    for (const f of await host.frames(rec.tabId)) {
      host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
      host.sendToFrame(rec.tabId, f.frameId, { type: 'overlay/unmount' });
    }
    await forget(rec);
  }

  /** A finished tour lets go of the tab once the learner leaves its last targeted step's page (T8). */
  const leftFinished = (rec: TabRecord, url: string) => {
    const last = rec.state.tour.steps.filter((s) => !isMessage(s)).at(-1);
    return (
      rec.state.status === 'done' &&
      !!last &&
      !matchesUrlPattern(last.urlPattern, url)
    );
  };

  async function forget(rec: TabRecord) {
    await host.remove([
      tabKey(rec.tabId),
      ...rec.state.tour.steps.map((s) => picKey(rec.tabId, s.id)),
    ]);
    await trackTab(rec.tabId, false);
  }

  /** `inPlace`: the tab is already where the run starts, so nothing is opened; the caller reports its page. */
  async function startNow(
    parsed: ParsedStart,
    inTab?: number,
    inPlace = false
  ): Promise<number> {
    for (const other of (await host.load<number[]>(TABS_KEY)) ?? []) {
      await serial(other, async () => {
        const rec = await load(other);
        if (!rec) return;
        if (rec.state.status !== 'done') {
          postWrongPageMiss(rec, rec.state);
          // A run replaced by a new start must not pull the editor over the new site tab.
          postEnd(rec, 'exit', rec.state.index, false);
        }
        await stopTab(rec);
      });
    }
    // The record is saved before the page loads, so its first commit always finds it.
    const tabId = inTab ?? (await host.openTab('about:blank'));
    // A start on a later site's step waits on that site instead of the tour's start (X8).
    const firstIndex = targetedFrom(parsed.tour.steps, parsed.stepIndex);
    const first = parsed.tour.steps[firstIndex];
    // The tour's own first step opens the start url as given, which may be a start page on another host.
    const later =
      first &&
      firstIndex !== targetedFrom(parsed.tour.steps, 0) &&
      patternHost(first.urlPattern) !== hostOf(parsed.tour.startUrl)
        ? goUrlOf(first)
        : null;
    const armUrl = later ?? parsed.tour.startUrl;
    return serial(tabId, async () => {
      const state = startPlayback(
        parsed.tour,
        parsed.tour.startUrl,
        host.now()
      );
      const rec: TabRecord = {
        tabId,
        state: {
          ...state,
          index: parsed.stepIndex,
          furthest: parsed.stepIndex,
          status: 'armed',
        },
        token: '',
        seq: 0,
        targetFrameId: null,
        litFrameId: null,
        url: 'about:blank',
        seekAt: 0,
        posted: {},
        postedIndex: -1,
        arm: {
          since: host.now(),
          host: hostOf(armUrl),
          leftHost: false,
          navigated: false,
          goStart: false,
          ...(later ? { url: later } : {}),
        },
        ...(parsed.check
          ? {
              check: true,
              runId: parsed.runId ?? '',
              results: {},
              ...(parsed.auto ? { auto: true } : {}),
              ...(parsed.editorTabId !== undefined
                ? { editorTabId: parsed.editorTabId }
                : {}),
              ...(parsed.fastTo !== undefined ? { fastTo: parsed.fastTo } : {}),
              ...(parsed.stopAt !== undefined ? { stopAt: parsed.stopAt } : {}),
            }
          : {}),
      };
      let room = SESSION_BUDGET - JSON.stringify(rec).length;
      const pictures: Record<string, WebTourPictureBytes> = {};
      for (const [id, pic] of Object.entries(parsed.pictures)) {
        const size = pic.data.length + 200;
        if (size > room) continue;
        pictures[picKey(tabId, id)] = pic;
        room -= size;
      }
      const kept = new Set(Object.keys(pictures));
      rec.state.tour.steps = rec.state.tour.steps.map((s) => ({
        ...s,
        hasPicture: kept.has(picKey(tabId, s.id)),
      }));
      try {
        await host.save(pictures);
        await store(rec);
        await trackTab(tabId, true);
      } catch (err) {
        await forget(rec).catch(() => undefined);
        if (inTab === undefined)
          await host.closeTab(tabId).catch(() => undefined);
        throw err;
      }
      if (!inPlace) await host.navigate(tabId, armUrl);
      host.backstop();
      host.setTimer(ARM_MS, () => void expireArmed());
      return tabId;
    });
  }

  const controller = {
    /** Opens the tour's first page in a new tab, or `inTab` (H5), and starts playing there; one tour plays at a time. */
    start(parsed: ParsedStart, inTab?: number): Promise<number> {
      return serial(START_QUEUE, () => startNow(parsed, inTab));
    },

    /** Starts at `parsed.stepIndex` in `inTab` as it stands, without opening anything: an author's run resuming where the last one left the site. */
    async resume(parsed: ParsedStart, inTab: number, url: string) {
      await serial(START_QUEUE, () => startNow(parsed, inTab, true));
      await controller.committed(inTab, 0, url);
      return inTab;
    },

    /** A new document committed in a frame of the tab (navigation, reload or a new frame). */
    committed: (tabId: number, frameId: number, url: string) =>
      serial(tabId, async () => {
        if (!isWebPage(url)) return;
        let rec = await load(tabId);
        if (!rec && frameId === 0) {
          const from = await armedTabFor(tabId, url);
          if (from !== null) rec = (await adopt(from, tabId)) ?? undefined;
        }
        if (!rec && frameId === 0) {
          const from = await switchTabFor(tabId, url);
          if (from !== null)
            rec = (await follow(from, tabId, url)) ?? undefined;
        }
        if (!rec) return;
        if (frameId === 0 && leftFinished(rec, url)) {
          await stopTab(rec);
          return;
        }
        await host.inject(tabId, [frameId], frameId === 0);
        // A frame some step's target is in gets its overlay as it loads, not when the step is reached.
        let preloaded = false;
        if (
          frameId !== 0 &&
          rec.state.tour.steps.some((s) => s.frames.length > 0)
        ) {
          const frames = await host.frames(tabId);
          if (rec.overlayFrames?.[frameId] !== undefined) {
            const { [frameId]: _gone, ...rest } = rec.overlayFrames;
            rec.overlayFrames = rest;
          }
          if (targetFrames(rec, frames).has(frameId))
            preloaded = await preloadOverlay(rec, frames, [frameId]);
        }
        if (frameId === 0) {
          rec.url = url;
          await dispatch(rec, { type: 'page', url });
        } else if (frameId === rec.targetFrameId) {
          // The frame holding the target loaded a new document, so the target is gone.
          await dispatch(rec, { type: 'lost' });
        } else if (
          rec.state.status === 'seeking' ||
          rec.state.status === 'fallback'
        ) {
          await seekInNewFrame(rec, frameId);
          await store(rec);
        } else if (preloaded) {
          await store(rec);
        }
      }),

    /** A single-page app changed its address without loading a new document. */
    historyChanged: (tabId: number, frameId: number, url: string) =>
      serial(tabId, async () => {
        if (frameId !== 0) return;
        const rec = await load(tabId);
        if (!rec || url === rec.url) return;
        if (leftFinished(rec, url)) {
          await stopTab(rec);
          return;
        }
        // A reused tab whose start URL changed only the fragment never commits, so it needs the overlay here.
        if (rec.url === 'about:blank') await host.inject(tabId, [0], true);
        rec.url = url;
        await dispatch(rec, { type: 'page', url });
      }),

    frameReport: (tabId: number, frameId: number, report: FrameReport) =>
      serial(tabId, async () => {
        const rec = await load(tabId);
        if (!rec || report.token !== rec.token) return;
        if (report.type === 'wt:found') {
          if (rec.state.status === 'shown' && rec.targetFrameId !== frameId)
            return;
          const index = rec.state.index;
          const fix =
            report.weak && report.fix
              ? await fixFrom(rec, frameId, report.fix)
              : null;
          // The spotlight is drawn inside the frame that holds the target, by its overlay (usually preloaded with the seek).
          if (frameId !== 0 && !report.overlay)
            await host.inject(tabId, [frameId], true);
          await dispatch(
            rec,
            { type: 'found', match: report.weak ? 'score' : 'role' },
            frameId
          );
          if (
            fix &&
            rec.state.index === index &&
            rec.state.status === 'shown'
          ) {
            postSuggest(rec, index, fix);
            await store(rec);
          }
        } else if (report.type === 'wt:candidate') {
          const fix = await fixFrom(rec, frameId, report.fix);
          if (!fix || rec.state.status === 'shown') return;
          rec.candidate = { token: report.token, fix };
          // A step that already fell back gets the fix now.
          const step = rec.state.tour.steps[rec.state.index];
          if (step && rec.posted[step.id] === 'none')
            postSuggest(rec, rec.state.index, fix);
          await store(rec);
        } else if (report.type === 'wt:ahead') {
          // The learner did this step, or one after the current, before the tour lit it (P2).
          if (rec.state.tour.steps[report.index]?.id !== report.stepId) return;
          await dispatch(rec, { type: 'ahead', index: report.index });
        } else if (report.type === 'wt:auto') {
          // The frame did the step for an author's check; only such a run moves on from it.
          if (
            !rec.check ||
            !rec.auto ||
            rec.state.status !== 'shown' ||
            frameId !== rec.targetFrameId
          )
            return;
          await dispatch(rec, { type: 'next' });
        } else if (report.type === 'wt:stuck') {
          const step = rec.state.tour.steps[rec.state.index];
          if (
            !rec.check ||
            !rec.auto ||
            !step ||
            rec.state.status !== 'shown' ||
            frameId !== rec.targetFrameId
          )
            return;
          rec.stuckStep = step.id;
          await render(rec);
          await store(rec);
        } else if (report.type === 'wt:ambiguous') {
          if (!rec.check || rec.ambiguousToken === report.token) return;
          rec.ambiguousToken = report.token;
          // A step that already timed out is re-reported as ambiguous.
          if (rec.state.status === 'fallback') {
            postStep(rec, rec.state.index, 'none');
            await render(rec);
          }
          await store(rec);
        } else if (frameId === rec.targetFrameId) {
          await dispatch(rec, {
            type: report.type === 'wt:lost' ? 'lost' : 'acted',
          });
        }
      }),

    overlayAction: (tabId: number, frameId: number, action: OverlayAction) =>
      serial(tabId, async () => {
        if (frameId !== 0) return;
        const rec = await load(tabId);
        if (!rec) return;
        if (action === 'takeBack') {
          const url = takeBackFor(rec);
          const step = rec.state.tour.steps[rec.state.index];
          if (!url || !step) return;
          rec.tookBack = [...(rec.tookBack ?? []), step.id];
          await store(rec);
          await render(rec);
          await host.navigate(tabId, url);
          return;
        }
        if (action === 'start') {
          if (rec.state.status !== 'armed' || !rec.arm) return;
          const url = rec.arm.url ?? rec.state.tour.startUrl;
          rec.arm = { ...rec.arm, navigated: true, goStart: false };
          await store(rec);
          await render(rec);
          await host.navigate(tabId, url);
          return;
        }
        if (action === 'go') {
          await goSite(rec);
          return;
        }
        if (action === 'pick') {
          const step = rec.state.tour.steps[rec.state.index];
          if (!rec.check || !rec.auto || !step || !host.pickHere) return;
          const taken = await host.pickHere(
            tabId,
            rec.state.tour.id,
            step.id,
            rec.state.index + 1
          );
          if (!taken) return;
          // The author stays on the site to pick; the check runs again once the fix lands.
          delete rec.editorTabId;
          await dispatch(rec, { type: 'exit' });
          return;
        }
        await dispatch(rec, { type: action });
      }),

    tabClosed: (tabId: number) =>
      serial(tabId, async () => {
        const rec = await load(tabId);
        if (!rec) return;
        if (rec.state.status !== 'done' && rec.state.status !== 'exited') {
          postWrongPageMiss(rec, rec.state);
          postEnd(rec, 'closed', rec.state.index);
        }
        await forget(rec);
      }),

    /** What a page that starts watching mid-tour has missed: the current step's latest match, or done; a check run's every result and its end. */
    async replay(setId: string): Promise<ProgressPost[]> {
      const out: ProgressPost[] = [];
      const live = new Set<string>();
      for (const tabId of (await host.load<number[]>(TABS_KEY)) ?? []) {
        const rec = await load(tabId);
        if (!rec || rec.state.tour.id !== setId) continue;
        const { state } = rec;
        const step = state.tour.steps[state.index];
        const match = step ? rec.posted[step.id] : undefined;
        if (rec.check) {
          // An ended run (done or exited) replays from the ended list below.
          if (state.status === 'done' || state.status === 'exited') continue;
          live.add(rec.runId ?? '');
          out.push(...checkResultPosts(rec), ...suggestPosts(rec));
        } else if (state.status === 'done') {
          out.push({ type: 'web-tour/done', setId });
        } else if (step && match) {
          out.push({
            type: 'web-tour/step',
            setId,
            stepIndex: state.index,
            stepId: step.id,
            match,
          });
          // After the step, so the page has its miss to attach the fix to.
          out.push(...suggestPosts(rec));
        }
      }
      const ended = await serial(CHECK_ENDS_QUEUE, loadEnded);
      for (const e of ended) {
        if (e.setId === setId && !live.has(e.runId)) out.push(...e.posts);
      }
      return out;
    },

    /** Times out seeks and armed waits whose timers died with a restarted worker. */
    async sweep() {
      if (await expireArmed()) host.backstop();
      for (const tabId of (await host.load<number[]>(TABS_KEY)) ?? []) {
        await serial(tabId, async () => {
          const rec = await load(tabId);
          if (!rec) return trackTab(tabId, false);
          if (
            rec.state.status === 'seeking' &&
            rec.seekAt > 0 &&
            host.now() - rec.seekAt >=
              waitFor(rec.state.tour.steps[rec.state.index])
          ) {
            await dispatch(rec, { type: 'timeout' });
          }
        });
      }
    },

    async isPlaying(tabId: number): Promise<boolean> {
      return (await load(tabId)) !== undefined;
    },
  };
  return controller;
}

export type PlaybackController = ReturnType<typeof createPlaybackController>;
