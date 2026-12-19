import { assessTarget, rootsOf, type WebLocatorClues } from './locate';
import { ownRootsIn } from '../ownRoots';
import type { WebStepAction } from './progress';
import { captureTarget } from '../recorder/captureTarget';
import { toBox } from '../recorder/geometry';
import { fixKey } from '@/components/tours/web/fixClues';
import { BENCH, benchMark } from '../bench';
import { overlayLoaded } from '../overlay/loaded';
import {
  matchLookahead,
  waitForSettle,
  type SettleWait,
} from '@/components/tours/playbackEngine';
import { domSettleHost } from '@/components/tours/settleDom';

export interface SeekStep {
  token: string;
  clues: WebLocatorClues;
  action: WebStepAction;
  index?: number;
  stepId?: string;
  press?: string;
  hurry?: true;
}

export interface AheadStep {
  index: number;
  stepId: string;
  clues: WebLocatorClues;
  action: WebStepAction;
}

const AUTO_PRESS_MS = 700;
const HURRY_PRESS_MS = 150;

const setNative = (
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
) => {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  // The page's framework watches the element's own setter, so the value goes in underneath it.
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the element just below
  const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (set) set.call(el, value);
  else el.value = value;
};

const changed = (el: Element) => {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

export function perform(
  el: Element,
  action: WebStepAction,
  value: string
): boolean {
  if (action === 'observe') return true;
  if (action === 'click') {
    if (el instanceof HTMLElement) el.click();
    else
      el.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    return true;
  }
  if (el instanceof HTMLSelectElement) {
    const want = value.trim().toLowerCase();
    const option = Array.from(el.options).find(
      (o) =>
        o.value.toLowerCase() === want ||
        (o.textContent ?? '').trim().toLowerCase() === want
    );
    if (!option) return false;
    el.value = option.value;
    changed(el);
    return true;
  }
  if (el instanceof HTMLInputElement && el.type === 'password') return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.focus();
    setNative(el, value);
    changed(el);
    return true;
  }
  if (el instanceof HTMLElement && el.isContentEditable) {
    el.focus();
    el.textContent = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (!(el instanceof HTMLElement)) return false;
  el.click();
  return true;
}

export type FrameCommand =
  | ({
      type: 'wt:seek';
      next?: SeekStep;
      ahead?: AheadStep[];
      press?: string;
      hurry?: true;
    } & SeekStep)
  | { type: 'wt:stop' };

export type FrameReport =
  | {
      type: 'wt:found';
      token: string;
      weak: boolean;
      url: string;
      fix?: WebLocatorClues;
      overlay?: boolean;
    }
  /** This frame did the step for an author's check. */
  | { type: 'wt:auto'; token: string }
  /** This frame could not do the step for an author's check (a select with no matching option). */
  | { type: 'wt:stuck'; token: string }
  /** Nothing cleared the floor; the closest identified element's clues, sent when they change. */
  | { type: 'wt:candidate'; token: string; fix: WebLocatorClues }
  /** Candidates tie and none is nearest the recorded box; sent once per seek. */
  | { type: 'wt:ambiguous'; token: string }
  | { type: 'wt:lost'; token: string }
  | { type: 'wt:acted'; token: string }
  /** The learner acted on step `index` before the tour lit it; sent once the page around it settles (P1, P2). */
  | { type: 'wt:ahead'; token: string; index: number; stepId: string };

export interface FrameTarget {
  token: string;
  el: Element;
  els?: Element[];
}

declare global {
  var __sbWebTourFrame:
    | {
        target: FrameTarget | null;
        onTarget?: () => void;
      }
    | undefined;
}

export function cluesOf(el: Element): WebLocatorClues {
  const { locator, rect, viewport } = captureTarget(el);
  const box = toBox(rect, viewport);
  return { ...locator, ...(box ? { box } : {}) };
}

const ACT_EVENTS: Record<WebStepAction, string[]> = {
  observe: [],
  click: ['pointerdown', 'mousedown', 'click'],
  type: ['change', 'input'],
  select: ['change', 'input'],
};

const INPUT_SETTLE_MS = 1200;

const RESEEK_COST_RATIO = 4;
const RESEEK_MAX_MS = 1000;
const RESEEK_FALLBACK_MS = 100;
const AHEAD_AFTER_SEEK_MS = 200;
const AHEAD_RETRY_MS = 250;
const AHEAD_RETRY_MAX_MS = 4000;
const ROOTS_RESCAN_MS = 1000;

const OBSERVE: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  characterData: true,
};

const PRESS_MS = 1000;

const isStepShape = (m: Record<string, unknown>) =>
  typeof m.clues === 'object' &&
  m.clues !== null &&
  typeof m.action === 'string' &&
  m.action in ACT_EVENTS;

const isSeekStep = (m: Record<string, unknown>) =>
  typeof m.token === 'string' &&
  isStepShape(m) &&
  (m.index === undefined || typeof m.index === 'number') &&
  (m.stepId === undefined || typeof m.stepId === 'string');

const isAheadStep = (m: unknown) =>
  !!m &&
  typeof m === 'object' &&
  isStepShape(m as Record<string, unknown>) &&
  typeof (m as Record<string, unknown>).index === 'number' &&
  typeof (m as Record<string, unknown>).stepId === 'string';

const AHEAD_EVENTS: Record<string, WebStepAction[]> = {
  pointerdown: ['click'],
  mousedown: ['click'],
  click: ['click'],
  change: ['type', 'select'],
};

export function isFrameCommand(msg: unknown): msg is FrameCommand {
  if (!msg || typeof msg !== 'object') return false;
  const m = msg as Record<string, unknown>;
  if (m.type === 'wt:stop') return true;
  const next = m.next as Record<string, unknown> | null | undefined;
  return (
    m.type === 'wt:seek' &&
    isSeekStep(m) &&
    (next === undefined ||
      (typeof next === 'object' && next !== null && isSeekStep(next))) &&
    (m.ahead === undefined ||
      (Array.isArray(m.ahead) && m.ahead.every(isAheadStep)))
  );
}

export function installFrameSeeker(
  doc: Document,
  send: (report: FrameReport) => void
): (cmd: FrameCommand) => void {
  const shared = (globalThis.__sbWebTourFrame ??= { target: null });
  let seek: Extract<FrameCommand, { type: 'wt:seek' }> | null = null;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  let detach: (() => void) | null = null;
  let toldAmbiguous = false;
  let toldCandidate = '';
  let autoTimer: ReturnType<typeof setTimeout> | null = null;
  let anyLit = false;
  let listChanged = true;
  let roots = new Set<Document | ShadowRoot>();
  let rootsAt = 0;
  let lastCost = 0;
  let lastEnd = -Infinity;
  let aheadHit: { index: number; stepId: string; el: Element } | null = null;
  let aheadWait: SettleWait | null = null;
  let aheadPress: { at: number; el: EventTarget | null } = {
    at: -Infinity,
    el: null,
  };
  let watchingAhead = false;
  let aheadEls = new Map<
    number,
    {
      stepId: string;
      el: Element | null;
      all?: Element[];
      at: number;
      misses: number;
      retryAt: number;
    }
  >();
  let aheadFrom = 0;
  let domVersion = 0;
  let aheadTimer: ReturnType<typeof setTimeout> | null = null;
  let aheadCost = 0;
  let aheadEnd = -Infinity;

  const watchRoot = (root: Document | ShadowRoot) => {
    if (roots.has(root)) return;
    roots.add(root);
    observer?.observe(root, OBSERVE);
  };

  const rescanRoots = () => {
    rootsAt = performance.now();
    for (const root of rootsOf(doc)) watchRoot(root);
  };

  const addedRoots = (records: MutationRecord[]) => {
    let own: ShadowRoot[] | null = null;
    for (const r of records) {
      for (const node of r.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.shadowRoot) watchRoot(node.shadowRoot);
        for (const el of node.querySelectorAll('*'))
          if (el.shadowRoot) watchRoot(el.shadowRoot);
        own ??= ownRootsIn(doc);
        for (const root of own) if (node.contains(root.host)) watchRoot(root);
      }
    }
  };

  const clearTarget = () => {
    detach?.();
    detach = null;
    shared.target = null;
    if (autoTimer !== null) clearTimeout(autoTimer);
    autoTimer = null;
  };

  const autoPress = (el: Element, token: string, value: string) => {
    if (autoTimer !== null) clearTimeout(autoTimer);
    autoTimer = setTimeout(
      () => {
        autoTimer = null;
        const now = shared.target;
        if (seek?.token !== token || now?.token !== token || !el.isConnected)
          return;
        send({
          type: perform(el, seek.action, value) ? 'wt:auto' : 'wt:stuck',
          token,
        });
      },
      seek?.hurry ? HURRY_PRESS_MS : AUTO_PRESS_MS
    );
  };

  const attach = (
    el: Element,
    token: string,
    action: WebStepAction,
    all?: Element[]
  ) => {
    let settle: ReturnType<typeof setTimeout> | null = null;
    let pressedAt = -Infinity;
    const onAct = (e: Event) => {
      if (!e.isTrusted) return;
      if (e instanceof MouseEvent && e.button !== 0) return;
      if (settle) clearTimeout(settle);
      settle = null;
      if (e.type !== 'input') {
        const now = performance.now();
        if (action === 'click' && now - pressedAt < PRESS_MS) return;
        pressedAt = now;
        acted(token);
        return;
      }
      settle = setTimeout(() => {
        settle = null;
        acted(token);
      }, INPUT_SETTLE_MS);
    };
    const events = ACT_EVENTS[action];
    const els = all?.length ? all : [el];
    for (const one of els)
      for (const name of events) one.addEventListener(name, onAct, true);
    detach = () => {
      if (settle) clearTimeout(settle);
      for (const one of els)
        for (const name of events) one.removeEventListener(name, onAct, true);
    };
    if (all?.length) anyLit = true;
    shared.target = { token, el, ...(all?.length ? { els: all } : {}) };
    shared.onTarget?.();
  };

  const begin = (
    step: Extract<FrameCommand, { type: 'wt:seek' }>,
    later = false
  ) => {
    seek = step;
    toldAmbiguous = false;
    toldCandidate = '';
    anyLit = false;
    listChanged = true;
    benchMark('seek', { token: step.token });
    if (later) queue();
    else run();
    aheadFrom = performance.now() + AHEAD_AFTER_SEEK_MS;
    scheduleAhead();
  };

  const acted = (token: string) => {
    benchMark('acted', { token });
    send({ type: 'wt:acted', token });
    const next = seek?.token === token ? seek.next : undefined;
    if (!next) return;
    const ahead = seek?.ahead?.filter(
      (a) => next.index === undefined || a.index > next.index
    );
    clearTarget();
    begin({ type: 'wt:seek', ...next, ...(ahead ? { ahead } : {}) }, true);
  };

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (frame) doc.defaultView?.cancelAnimationFrame(frame);
    frame = 0;
  };

  const queue = () => {
    if (timer !== null || frame) return;
    const wait = Math.min(
      RESEEK_MAX_MS,
      lastEnd + lastCost * RESEEK_COST_RATIO - performance.now()
    );
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = null;
        queue();
      }, wait);
      return;
    }
    const go = () => {
      cancel();
      run();
    };
    frame = doc.defaultView?.requestAnimationFrame(go) ?? 0;
    timer = setTimeout(go, RESEEK_FALLBACK_MS);
  };

  const run = () => {
    if (!seek) return;
    const current = shared.target;
    if (current && current.token === seek.token) {
      if (current.els ? refreshAll(current) : current.el.isConnected) return;
      clearTarget();
      send({ type: 'wt:lost', token: seek.token });
    }
    const began = performance.now();
    for (const r of roots)
      if (r instanceof ShadowRoot && !r.host.isConnected) roots.delete(r);
    const out = assessTarget(
      doc,
      anyLit ? { ...seek.clues, anyOnly: true } : seek.clues,
      [...roots]
    );
    lastEnd = performance.now();
    lastCost = lastEnd - began;
    if (out.kind !== 'match' && lastEnd - rootsAt > ROOTS_RESCAN_MS)
      rescanRoots();
    if (BENCH)
      benchMark('run', { token: seek.token, ms: lastCost, kind: out.kind });
    if (out.kind === 'ambiguous' && !toldAmbiguous) {
      toldAmbiguous = true;
      send({ type: 'wt:ambiguous', token: seek.token });
    }
    if (out.kind === 'none' && out.candidate) {
      const fix = cluesOf(out.candidate);
      const said = fixKey(fix);
      if (said !== toldCandidate) {
        toldCandidate = said;
        send({ type: 'wt:candidate', token: seek.token, fix });
      }
    }
    if (out.kind !== 'match') return;
    const hit = out.match;
    benchMark('match', { token: seek.token });
    attach(hit.el, seek.token, seek.action, hit.all);
    if (seek.press !== undefined && !hit.weak)
      autoPress(hit.el, seek.token, seek.press);
    send({
      type: 'wt:found',
      token: seek.token,
      overlay: overlayLoaded(),
      weak: hit.weak,
      url: doc.location?.href ?? '',
      ...(hit.weak ? { fix: cluesOf(hit.el) } : {}),
    });
  };

  const refreshAll = (current: FrameTarget): boolean => {
    if (!seek) return true;
    if (!listChanged) return (current.els ?? []).some((el) => el.isConnected);
    listChanged = false;
    const began = performance.now();
    const out = assessTarget(doc, { ...seek.clues, anyOnly: true }, [...roots]);
    lastEnd = performance.now();
    lastCost = lastEnd - began;
    const all = out.kind === 'match' ? (out.match.all ?? []) : [];
    if (all.length === 0) return false;
    const had = current.els ?? [];
    if (all.length === had.length && all.every((el, i) => el === had[i]))
      return true;
    detach?.();
    attach(all[0], seek.token, seek.action, all);
    return true;
  };

  const aheadTodo = (): AheadStep | undefined =>
    seek?.ahead?.find((a) => {
      const c = aheadEls.get(a.index);
      if (!c || c.stepId !== a.stepId) return true;
      if (c.el) return !c.el.isConnected;
      return c.at < domVersion && performance.now() >= c.retryAt;
    });

  const scheduleAhead = () => {
    if (aheadTimer !== null || !watchingAhead || !aheadTodo()) return;
    const wait = Math.max(
      0,
      aheadFrom - performance.now(),
      Math.min(
        RESEEK_MAX_MS,
        aheadEnd + aheadCost * RESEEK_COST_RATIO - performance.now()
      )
    );
    aheadTimer = setTimeout(() => {
      const view = doc.defaultView;
      const go = () => {
        aheadTimer = null;
        resolveAhead();
      };
      if (typeof view?.requestIdleCallback === 'function')
        view.requestIdleCallback(go, { timeout: 500 });
      else go();
    }, wait);
  };

  const resolveAhead = () => {
    if (timer !== null || frame) {
      scheduleAhead();
      return;
    }
    const step = aheadTodo();
    if (!step) return;
    const began = performance.now();
    const out = assessTarget(doc, step.clues, [...roots]);
    aheadEnd = performance.now();
    aheadCost = aheadEnd - began;
    if (BENCH)
      benchMark('aheadrun', {
        index: step.index,
        ms: aheadCost,
        kind: out.kind,
      });
    const had = aheadEls.get(step.index);
    const misses =
      out.kind === 'match'
        ? 0
        : (had?.stepId === step.stepId ? had.misses : 0) + 1;
    aheadEls.set(step.index, {
      stepId: step.stepId,
      el: out.kind === 'match' ? out.match.el : null,
      ...(out.kind === 'match' && out.match.all ? { all: out.match.all } : {}),
      at: domVersion,
      misses,
      retryAt:
        aheadEnd + Math.min(AHEAD_RETRY_MAX_MS, AHEAD_RETRY_MS * 2 ** misses),
    });
    scheduleAhead();
  };

  const dropAhead = () => {
    aheadWait?.cancel();
    aheadWait = null;
    aheadHit = null;
  };

  const settleAhead = () => {
    if (aheadWait || !aheadHit) return;
    const began = BENCH ? performance.now() : 0;
    const wait = waitForSettle(
      domSettleHost(doc, { near: () => aheadHit?.el ?? null })
    );
    if (BENCH) benchMark('settlestart', { ms: performance.now() - began });
    aheadWait = wait;
    void wait.done.then(() => {
      if (aheadWait !== wait) return;
      aheadWait = null;
      const hit = aheadHit;
      aheadHit = null;
      if (!hit || !seek) return;
      benchMark('ahead', { token: seek.token, index: hit.index });
      send({
        type: 'wt:ahead',
        token: seek.token,
        index: hit.index,
        stepId: hit.stepId,
      });
    });
  };

  const onAnyAct = (e: Event) => {
    if (!e.isTrusted || !seek) return;
    if (e instanceof MouseEvent && e.button !== 0) return;
    const kinds = AHEAD_EVENTS[e.type];
    if (!kinds) return;
    const path = e.composedPath();
    if (kinds.includes('click')) {
      const now = performance.now();
      const el = path[0] ?? null;
      const same = aheadPress.el === el && now - aheadPress.at < PRESS_MS;
      aheadPress = { at: now, el };
      if (same) return;
    }
    const current = shared.target?.token === seek.token ? shared.target : null;
    if (
      current &&
      (current.els ?? [current.el]).some((el) => path.includes(el))
    )
      return;
    const watched: AheadStep[] = [
      ...(seek.index !== undefined && seek.stepId !== undefined && !current
        ? [
            {
              index: seek.index,
              stepId: seek.stepId,
              clues: seek.clues,
              action: seek.action,
            },
          ]
        : []),
      ...(seek.ahead ?? []),
    ];
    const found: { el?: Element } = {};
    const k = matchLookahead(
      watched,
      0,
      (step) => {
        if (!kinds.includes(step.action)) return false;
        const c = aheadEls.get(step.index);
        if (c?.stepId !== step.stepId) return false;
        const el = (c.all ?? (c.el ? [c.el] : [])).find(
          (one) => one.isConnected && path.includes(one)
        );
        if (!el) return false;
        found.el = el;
        return true;
      },
      watched.length
    );
    if (k === null || !found.el) return;
    const hit = watched[k];
    if (!aheadHit || hit.index > aheadHit.index)
      aheadHit = { index: hit.index, stepId: hit.stepId, el: found.el };
    setTimeout(settleAhead, 0);
  };

  const onPress = BENCH
    ? (e: Event) => {
        const began = performance.now();
        onAnyAct(e);
        if (e.isTrusted)
          benchMark('press', { type: e.type, ms: performance.now() - began });
      }
    : onAnyAct;

  const watchAhead = (on: boolean) => {
    if (on === watchingAhead) return;
    watchingAhead = on;
    for (const name of Object.keys(AHEAD_EVENTS)) {
      if (on) doc.addEventListener(name, onPress, true);
      else doc.removeEventListener(name, onPress, true);
    }
  };

  const schedule = (records: MutationRecord[]) => {
    addedRoots(records);
    if (records.some((r) => r.type === 'childList')) listChanged = true;
    domVersion += 1;
    if (
      records.some(
        (r) =>
          r.type === 'childList' &&
          [...r.addedNodes].some((n) => n.nodeType === 1)
      )
    )
      for (const [i, c] of aheadEls)
        if (!c.el) aheadEls.set(i, { ...c, misses: 0, retryAt: 0 });
    queue();
    scheduleAhead();
  };

  const stop = () => {
    dropAhead();
    watchAhead(false);
    if (aheadTimer !== null) clearTimeout(aheadTimer);
    aheadTimer = null;
    seek = null;
    toldAmbiguous = false;
    toldCandidate = '';
    observer?.disconnect();
    observer = null;
    roots = new Set();
    cancel();
    clearTarget();
  };

  return (cmd) => {
    if (cmd.type === 'wt:seek' && seek && cmd.token === seek.token) {
      seek = { ...seek, next: cmd.next, ahead: cmd.ahead };
      scheduleAhead();
      return;
    }
    const pending =
      cmd.type === 'wt:seek' &&
      aheadHit &&
      cmd.index !== undefined &&
      aheadHit.index >= cmd.index
        ? aheadHit
        : null;
    stop();
    if (cmd.type === 'wt:stop') {
      aheadEls = new Map();
      return;
    }
    const MO = doc.defaultView?.MutationObserver ?? MutationObserver;
    observer = new MO(schedule);
    rescanRoots();
    watchAhead(cmd.index !== undefined || !!cmd.ahead?.length);
    begin(cmd);
    if (pending) {
      aheadHit = pending;
      settleAhead();
    }
  };
}
