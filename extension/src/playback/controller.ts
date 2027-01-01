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
  type SuggestPicture,
  type WebTourPictureBytes,
  type WebTourPortPost,
  type WebTourSuggestPost,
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
import type { FrameInfo } from '../recorder/geometry';

export type HostFrame = FrameInfo;

export type OverlayMessage =
  { type: 'overlay/render'; state: OverlayState } | { type: 'overlay/unmount' };

export type ProgressPost = WebTourPortPost;

export interface PlaybackHost {
  openTab(url: string): Promise<number>;
  focusTab(tabId: number): Promise<boolean>;
  arrived?(tabId: number, setId: string): Promise<void>;
  pickHere?(
    tabId: number,
    setId: string,
    stepId: string,
    n: number,
    onward?: boolean
  ): Promise<boolean>;
  tabUrl(tabId: number): Promise<string | null>;
  navigate(tabId: number, url: string): Promise<void>;
  closeTab(tabId: number): Promise<void>;
  frames(tabId: number): Promise<HostFrame[]>;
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
  shootFix?: (
    tabId: number,
    box: NonNullable<WebTourLocator['box']>
  ) => Promise<SuggestPicture | null>;
  readsFixPictures?: (setId: string) => boolean;
  setTimer(ms: number, cb: () => void): void;
  backstop(): void;
  now(): number;
}

interface ArmState {
  since: number;
  host: string;
  leftHost: boolean;
  navigated: boolean;
  goStart: boolean;
  url?: string;
}

interface TabRecord {
  tabId: number;
  state: PlaybackState;
  token: string;
  seq: number;
  targetFrameId: number | null;
  litFrameId: number | null;
  idleFrameId?: number | null;
  overlayFrames?: Record<number, string>;
  url: string;
  seekAt: number;
  posted: Record<string, FoundMatch | 'none'>;
  postedIndex: number;
  wrongPageIndex?: number;
  check?: boolean;
  auto?: boolean;
  editorTabId?: number;
  fastTo?: number;
  stopAt?: number;
  runId?: string;
  results?: Record<string, WebTourCheckResult>;
  stuckStep?: string;
  picking?: true;
  ambiguousToken?: string;
  candidate?: { token: string; fix: WebTourLocator };
  fixes?: Record<string, WebTourLocator>;
  arm?: ArmState;
  visited?: string[];
  tookBack?: string[];
  siteTabs?: Record<string, number>;
  adminRun?: true;
}

export const FALLBACK_MS = WEB_WAITING_AFTER_MS;
export const SHOT_DEADLINE_MS = 4000;
export const CONDITION_WAIT_MS = FALLBACK_MS;
const waitFor = (step: PlaybackStep | undefined) =>
  step && skipsWhenMissing(step) ? CONDITION_WAIT_MS : FALLBACK_MS;
const VISITED_KEPT = 30;
export const ARM_MS = 10 * 60 * 1000;
const tabKey = (tabId: number) => `wt:tab:${tabId}`;
const picKey = (tabId: number, stepId: string) => `wt:pic:${tabId}:${stepId}`;
const TABS_KEY = 'wt:tabs';
const CHECK_ENDS_KEY = 'wt:checkEnds';
export const CHECK_ENDS_KEPT = 5;
export const CHECK_END_KEEP_MS = 10 * 60 * 1000;

interface EndedCheck {
  setId: string;
  runId: string;
  at: number;
  posts: ProgressPost[];
}
const START_QUEUE = -1;
const TABS_QUEUE = -2;
const CHECK_ENDS_QUEUE = -3;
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

export function framesForStep(
  frames: HostFrame[],
  path: { urlPattern: string; index: number }[]
): number[] {
  if (path.length === 0) return [0];
  const byId = new Map(frames.map((f) => [f.frameId, f]));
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
  const position = (f: HostFrame) =>
    frames.filter((o) => o.parentFrameId === f.parentFrameId).indexOf(f);
  const score = (f: HostFrame) =>
    (chain(f) ?? []).filter((cf, i) => position(cf) === path[i].index).length;
  return hits
    .map((f) => ({ f, s: score(f) }))
    .sort((a, b) => b.s - a.s)
    .map(({ f }) => f.frameId);
}

export function openingUrl({ tour, stepIndex, openAt }: ParsedStart): string {
  if (openAt) return openAt;
  const firstIndex = targetedFrom(tour.steps, stepIndex);
  const first = tour.steps[firstIndex];
  const later =
    first &&
    firstIndex !== targetedFrom(tour.steps, 0) &&
    patternHost(first.urlPattern) !== hostOf(tour.startUrl)
      ? goUrlOf(first)
      : null;
  return later ?? tour.startUrl;
}

export function createPlaybackController(host: PlaybackHost) {
  const queues = new Map<number, Promise<unknown>>();
  const shots = new Map<string, Promise<void>>();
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

  function leavesArm(rec: TabRecord, url: string) {
    if (!rec.arm || rec.state.status !== 'armed') return false;
    const trim = (u: string) => u.replace(/\/$/, '');
    return (
      hostOf(url) === rec.arm.host &&
      trim(url) === trim(rec.arm.url ?? rec.state.tour.startUrl)
    );
  }

  async function armedPage(rec: TabRecord, url: string) {
    const arm = rec.arm;
    if (!arm) return;
    const { steps } = rec.state.tour;
    const first = steps[targetedFrom(steps, rec.state.index)];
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

  function adopt(fromTabId: number, toTabId: number) {
    return serial(fromTabId, async (): Promise<TabRecord | null> => {
      const rec = await load(fromTabId);
      if (!rec?.arm || rec.state.status !== 'armed' || armedOut(rec))
        return null;
      return moveRun(rec, toTabId, {
        arm: { ...rec.arm, leftHost: true, navigated: false, goStart: false },
      });
    });
  }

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
    const before = state.tour.steps
      .slice(0, state.index)
      .filter((s) => !isMessage(s))
      .at(-1);
    return before && patternHost(before.urlPattern) !== site
      ? { host: site, index }
      : null;
  }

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

  function checkExtras(
    rec: TabRecord,
    step: PlaybackStep,
    settled: boolean
  ): Pick<OverlayState, 'checkWait' | 'canPick'> {
    if (!rec.check || !rec.auto || !settled || step.message) return {};
    const result = rec.results?.[step.id];
    if (result === 'found') {
      const stuck = rec.stuckStep === step.id;
      if (step.press !== undefined && !stuck) return {};
      if (step.action !== 'type' && step.action !== 'select')
        return { checkWait: 'press' };
      return { checkWait: stuck ? 'stuck' : 'value' };
    }
    return result && host.pickHere ? { canPick: true } : {};
  }

  async function goSite(given: TabRecord): Promise<void> {
    let rec = given;
    if (
      rec.state.status === 'shown' &&
      switchAfter(rec.state.tour.steps, rec.state.index)
    ) {
      await dispatch(rec, { type: 'next' });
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

  const stillThere = (found: TabRecord) => {
    const { tabId, url, check } = found;
    const { index, startedAt } = found.state;
    return serial(tabId, async () => {
      const now = await load(tabId);
      if (check) return !now || now.url === url;
      return (
        !!now &&
        !finishedStatus(now.state) &&
        now.state.startedAt === startedAt &&
        now.state.index === index &&
        now.url === url
      );
    });
  };

  function postSuggest(rec: TabRecord, index: number, fix: WebTourLocator) {
    const step = rec.state.tour.steps[index];
    if (!step) return;
    const had = rec.fixes?.[step.id];
    if (had && fixKey(had) === fixKey(fix)) return;
    rec.fixes = { ...rec.fixes, [step.id]: fix };
    const post = suggestPost(rec, index);
    if (!post) return;
    const setId = rec.state.tour.id;
    const shoot = host.shootFix;
    const reads = host.readsFixPictures?.(setId) ?? true;
    if (!rec.check) host.post(setId, post);
    if (!rec.check && !rec.adminRun) return;
    if (!shoot || !fix.box || !reads) {
      if (rec.check) host.post(setId, post);
      return;
    }
    const key = shotKey(rec);
    const { tabId } = rec;
    const box = fix.box;
    const found = { ...rec };
    const shootThere = async () =>
      (await stillThere(found)) ? shoot(tabId, box) : null;
    const deadline = () =>
      new Promise<null>((resolve) =>
        host.setTimer(SHOT_DEADLINE_MS, () => resolve(null))
      );
    const run = (shots.get(key) ?? Promise.resolve())
      .then(() => Promise.race([shootThere(), deadline()]))
      .catch(() => null)
      .then(async (picture) => {
        if (found.check)
          host.post(setId, picture ? { ...post, picture } : post);
        else if (picture && (await stillThere(found).catch(() => false)))
          host.post(setId, { ...post, picture });
      });
    shots.set(key, run);
    void run.then(() => {
      if (shots.get(key) === run) shots.delete(key);
    });
  }

  const shotKey = (rec: TabRecord) => `${rec.state.tour.id}:${rec.runId ?? ''}`;

  function afterShots(rec: TabRecord, fn: () => void) {
    const pending = shots.get(shotKey(rec));
    if (pending) void pending.then(fn);
    else fn();
  }

  function suggestPost(
    rec: TabRecord,
    index: number
  ): WebTourSuggestPost | null {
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

  const suggestPosts = (rec: TabRecord): ProgressPost[] =>
    rec.state.tour.steps.flatMap((_s, i) => {
      const post = suggestPost(rec, i);
      return post ? [post] : [];
    });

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
      const posts = [...checkResultPosts(rec), ...suggestPosts(rec), end];
      const runId = rec.runId ?? '';
      const editorTabId = refocus ? rec.editorTabId : undefined;
      afterShots(rec, () => {
        host.post(setId, end);
        rememberCheck(setId, runId, posts);
        if (editorTabId !== undefined)
          void host.focusTab(editorTabId).catch(() => false);
      });
    } else if (kind === 'done') {
      host.post(setId, { type: 'web-tour/done', setId });
    } else if (kind === 'exit') {
      host.post(setId, { type: 'web-tour/exit', setId, stepIndex });
    } else {
      host.post(setId, { type: 'web-tour/closed', setId, stepIndex });
    }
  }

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

  function rememberCheck(setId: string, runId: string, posts: ProgressPost[]) {
    void serial(CHECK_ENDS_QUEUE, async () => {
      const kept = [
        ...(await loadEnded()),
        { setId, runId, at: host.now(), posts },
      ];
      await host.save({ [CHECK_ENDS_KEY]: kept.slice(-CHECK_ENDS_KEPT) });
    }).catch(() => undefined);
  }

  function forgetCheckResult(rec: TabRecord, stepId: string) {
    const { [stepId]: _posted, ...posted } = rec.posted;
    const { [stepId]: _result, ...results } = rec.results ?? {};
    const { [stepId]: _matched, ...matched } = rec.state.matched;
    if (rec.stuckStep === stepId) rec.stuckStep = undefined;
    rec.posted = posted;
    rec.results = results;
    rec.state = { ...rec.state, matched };
  }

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

  function targetFrames(rec: TabRecord, frames: HostFrame[]): Set<number> {
    const out = new Set<number>();
    for (const s of rec.state.tour.steps)
      if (s.frames.length > 0)
        for (const id of framesForStep(frames, s.frames)) out.add(id);
    return out;
  }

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

  function seekCommand(
    rec: TabRecord
  ): Extract<FrameCommand, { type: 'wt:seek' }> | null {
    const { state } = rec;
    const step = state.tour.steps[state.index];
    if (!step) return null;
    const after = state.tour.steps[state.index + 1];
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
    const ids = matched.length > 0 ? matched : frames.map((f) => f.frameId);
    for (const f of frames)
      if (!ids.includes(f.frameId))
        host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
    await host.inject(rec.tabId, ids, false);
    const cmd = seekCommand(rec);
    if (cmd) for (const id of ids) host.sendToFrame(rec.tabId, id, cmd);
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

  async function unmount(rec: TabRecord) {
    for (const f of await host.frames(rec.tabId)) {
      host.sendToFrame(rec.tabId, f.frameId, { type: 'wt:stop' });
      host.sendToFrame(rec.tabId, f.frameId, { type: 'overlay/unmount' });
    }
  }

  async function stopTab(rec: TabRecord) {
    await unmount(rec);
    await forget(rec);
  }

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
          postEnd(rec, 'exit', rec.state.index, false);
        }
        await stopTab(rec);
      });
    }
    const tabId = inTab ?? (await host.openTab('about:blank'));
    const armUrl = openingUrl(parsed);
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
          ...(armUrl !== parsed.tour.startUrl ? { url: armUrl } : {}),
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
          : parsed.adminRun
            ? { adminRun: true }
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
    start(parsed: ParsedStart, inTab?: number): Promise<number> {
      return serial(START_QUEUE, () => startNow(parsed, inTab));
    },

    async resume(parsed: ParsedStart, inTab: number, url: string) {
      await serial(START_QUEUE, () => startNow(parsed, inTab, true));
      await controller.committed(inTab, 0, url);
      return inTab;
    },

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
        if (rec.picking) {
          if (frameId !== 0) return;
          rec.url = url;
          await store(rec);
          return;
        }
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

    historyChanged: (tabId: number, frameId: number, url: string) =>
      serial(tabId, async () => {
        if (frameId !== 0) return;
        const rec = await load(tabId);
        if (!rec || url === rec.url) return;
        if (leftFinished(rec, url)) {
          await stopTab(rec);
          return;
        }
        if (rec.url === 'about:blank') await host.inject(tabId, [0], true);
        rec.url = url;
        if (rec.picking) {
          await store(rec);
          return;
        }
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
          const step = rec.state.tour.steps[rec.state.index];
          if (step && rec.posted[step.id] === 'none')
            postSuggest(rec, rec.state.index, fix);
          await store(rec);
        } else if (report.type === 'wt:ahead') {
          if (rec.state.tour.steps[report.index]?.id !== report.stepId) return;
          await dispatch(rec, { type: 'ahead', index: report.index });
        } else if (report.type === 'wt:auto') {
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
        if (!rec || rec.picking) return;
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
          const onward = rec.stopAt !== undefined;
          const taken = await host.pickHere(
            tabId,
            rec.state.tour.id,
            step.id,
            rec.state.index + 1,
            onward
          );
          if (!taken) return;
          if (onward) {
            await unmount(rec);
            await store({
              ...rec,
              picking: true,
              token: '',
              targetFrameId: null,
              litFrameId: null,
              idleFrameId: null,
            });
            return;
          }
          delete rec.editorTabId;
          await dispatch(rec, { type: 'exit' });
          return;
        }
        await dispatch(rec, { type: action });
      }),

    carryOn: (tabId: number, fixed: boolean) =>
      serial(tabId, async () => {
        const rec = await load(tabId);
        if (!rec?.picking) return;
        delete rec.picking;
        await host.inject(tabId, [0], true);
        await dispatch(
          rec,
          fixed ? { type: 'next' } : { type: 'page', url: rec.url }
        );
      }),

    release: (tabId: number) =>
      serial(tabId, async () => {
        const rec = await load(tabId);
        if (rec?.picking) await stopTab(rec);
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
          out.push(...suggestPosts(rec));
        }
      }
      const ended = await serial(CHECK_ENDS_QUEUE, loadEnded);
      for (const e of ended) {
        if (e.setId === setId && !live.has(e.runId)) out.push(...e.posts);
      }
      return out;
    },

    async sweep() {
      if (await expireArmed()) host.backstop();
      for (const tabId of (await host.load<number[]>(TABS_KEY)) ?? []) {
        await serial(tabId, async () => {
          const rec = await load(tabId);
          if (!rec) return trackTab(tabId, false);
          if (
            !rec.picking &&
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
