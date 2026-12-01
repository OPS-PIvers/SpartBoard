// Injected into every frame of the tab being recorded, after the side panel's Record press or for a fix SpartBoard asked for.
import { captureTarget } from './captureTarget';
import { uniqueSelector } from './pageBlur';
import {
  isRecorderInternal,
  type FixBarConfig,
  type FrameRectReply,
} from './messages';
import { loadLexend } from '../fonts';
import { createShooter } from './shooter';
import { canHold, createPressHold } from './pressHold';

const FLAG = '__spartTourRecorder';
// Set by the worker on each frame before this script, or cleared for a plain recording.
const FIX = '__spartFixBar';
// The overlay's own hosts never count as clicks on the site.
const OWN_HOST = '[data-spart-extension]';

type Scope = typeof globalThis & {
  [FLAG]?: () => void;
  [FIX]?: FixBarConfig | null;
};

const PILL_STYLE = [
  'all: initial !important',
  'position: fixed !important',
  'top: 12px !important',
  'left: 50% !important',
  'transform: translateX(-50%) !important',
  'z-index: 2147483647 !important',
  'pointer-events: none !important',
].join(';');

// The bar sits at the foot of the page, clear of the menus most sites keep at the top.
const BAR_STYLE = PILL_STYLE.replace('top: 12px', 'bottom: 16px');

const PILL_CSS = `
.pill { display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px;
  border-radius: 9999px; background: #1d2a5d; color: #fff;
  font: 600 13px/1.2 "Lexend", ui-sans-serif, system-ui, sans-serif;
  box-shadow: 0 1px 2px rgba(2,6,23,.2), 0 12px 24px -6px rgba(2,6,23,.45); }
.dot { width: 8px; height: 8px; border-radius: 9999px; background: #c13435; }
`;

const BAR_CSS = `
.bar { display: flex; align-items: center; gap: 12px; width: max-content; max-width: min(760px, calc(100vw - 32px));
  padding: 10px 12px 10px 16px; border-radius: 16px; background: #1d2a5d; color: #fff;
  font: 500 13px/1.35 "Lexend", ui-sans-serif, system-ui, sans-serif;
  box-shadow: 0 1px 2px rgba(2,6,23,.2), 0 12px 24px -6px rgba(2,6,23,.45); pointer-events: auto; }
.text { display: flex; flex-direction: column; min-width: 0; }
.what { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.how { color: #dbe1f5; }
button { all: unset; box-sizing: border-box; cursor: pointer; white-space: nowrap; padding: 6px 12px;
  border-radius: 8px; font: 600 13px/1.2 "Lexend", ui-sans-serif, system-ui, sans-serif; }
button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.go { background: #fff; color: #1d2a5d; }
.go:hover { background: #e8ecf8; }
.cancel { color: #fff; }
.cancel:hover { background: rgba(255,255,255,.12); }
`;

interface Pill {
  /** Shows that the next click is the pick; a plain Recording pill ignores it. */
  arm?: () => void;
  /** Shows how many steps a recording has added. */
  count?: (n: number) => void;
  remove: () => void;
  /** Resolves once the change has painted, so a screenshot taken after it is right. */
  setShown: (shown: boolean) => Promise<void>;
}

const painted = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );

/** The top frame's "Recording" pill, in a closed shadow root the page can't restyle. */
function showPill(): Pill {
  if (window !== window.top)
    return { remove: () => undefined, setShown: () => Promise.resolve() };
  const host = document.createElement('div');
  host.setAttribute('data-spart-extension', '');
  host.setAttribute('data-tour-ignore', '');
  host.setAttribute('style', PILL_STYLE);
  loadLexend();
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = PILL_CSS;
  const pill = document.createElement('div');
  pill.className = 'pill';
  pill.setAttribute('role', 'status');
  const dot = document.createElement('span');
  dot.className = 'dot';
  pill.append(dot, 'Recording');
  shadow.append(style, pill);
  document.documentElement.appendChild(host);
  return {
    remove: () => host.remove(),
    setShown: (shown) => {
      host.setAttribute(
        'style',
        shown ? PILL_STYLE : `${PILL_STYLE};visibility: hidden !important`
      );
      return painted();
    },
  };
}

const send = (
  type: 'rec/barPick' | 'rec/barCancel' | 'rec/barDone' | 'rec/barRestart'
) => {
  try {
    void chrome.runtime.sendMessage({ type }).catch(() => undefined);
  } catch {
    // A script left behind by an extension update throws here.
  }
};

/** The top frame's Page bar: what is being fixed or recorded, what to do now, and the buttons for it. */
function showFixBar(fix: FixBarConfig): Pill {
  if (window !== window.top)
    return { remove: () => undefined, setShown: () => Promise.resolve() };
  const host = document.createElement('div');
  host.setAttribute('data-spart-extension', '');
  host.setAttribute('data-tour-ignore', '');
  host.setAttribute('style', BAR_STYLE);
  loadLexend();
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = BAR_CSS;
  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.setAttribute('role', 'status');
  const text = document.createElement('div');
  text.className = 'text';
  const what = document.createElement('span');
  what.className = 'what';
  const name = fix.title.trim();
  const tour = name ? ` in ${name}` : '';
  what.textContent = fix.record
    ? fix.n > 0
      ? `Record after step ${fix.n}${tour}`
      : `Record steps${tour}`
    : `${fix.retake ? 'Retake' : 'Fix'} step ${fix.n}${tour}`;
  const how = document.createElement('span');
  how.className = 'how';
  text.append(what, how);
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'go';
  go.textContent = fix.record ? 'Start recording' : 'Pick the control';
  // Only a real press starts the pick; the page can't press this for the author.
  go.addEventListener('click', (e) => {
    if (e.isTrusted) send('rec/barPick');
  });
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'cancel';
  cancel.textContent = 'Cancel';
  let armed = false;
  // Once a recording has started its steps are already in the tour, so the button ends it.
  cancel.addEventListener('click', (e) => {
    if (e.isTrusted)
      send(fix.record && armed ? 'rec/barDone' : 'rec/barCancel');
  });
  const count = (n: number) => {
    how.textContent =
      n === 0
        ? 'Click through the steps on the page.'
        : `Added ${n} ${n === 1 ? 'step' : 'steps'}.`;
  };
  const arm = () => {
    armed = true;
    go.remove();
    restart.remove();
    if (fix.record) {
      cancel.textContent = 'Done';
      cancel.className = 'go';
      count(fix.count ?? 0);
      return;
    }
    how.textContent = fix.retake
      ? 'Click the same control on the page.'
      : 'Click the right control on the page.';
  };
  how.textContent = fix.record
    ? 'Get the page ready. Then press Start recording.'
    : 'Get the control on screen. Then press Pick the control.';
  // Shown until the pick or recording starts, for a site the earlier steps didn't leave where it should be.
  const restart = document.createElement('button');
  restart.type = 'button';
  restart.className = 'cancel';
  restart.textContent = 'Start over';
  restart.addEventListener('click', (e) => {
    if (e.isTrusted) send('rec/barRestart');
  });
  bar.append(text, go, ...(fix.restart ? [restart] : []), cancel);
  if (fix.armed) arm();
  shadow.append(style, bar);
  document.documentElement.appendChild(host);
  return {
    arm,
    count: fix.record ? count : undefined,
    remove: () => host.remove(),
    setShown: (shown) => {
      host.setAttribute(
        'style',
        shown ? BAR_STYLE : `${BAR_STYLE};visibility: hidden !important`
      );
      return painted();
    },
  };
}

const frameElementFor = (url: string, index: number): Element | null => {
  const frames = Array.from(document.querySelectorAll('iframe, frame'));
  const byUrl = frames.filter((f) => {
    const src = (f as HTMLIFrameElement).src;
    return !!src && src === url;
  });
  if (byUrl.length === 1) return byUrl[0];
  return frames[index] ?? null;
};

/** The child frame's content box in this frame's viewport, so the worker can place a click inside it. */
const frameRect = (url: string, index: number): FrameRectReply => {
  const el = frameElementFor(url, index);
  if (!el) return { ok: false };
  const r = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const left =
    parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) || 0;
  const top =
    parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) || 0;
  return {
    ok: true,
    x: r.x + left,
    y: r.y + top,
    viewport: { w: innerWidth, h: innerHeight },
  };
};

// While Click to blur is on, these never reach the page, so a pick can't follow a link.
const SWALLOWED = ['pointerup', 'mousedown', 'mouseup', 'click', 'auxclick'];

/** The element actually pressed, inside any open shadow root. */
const pressed = (e: Event): Element | null => {
  const first = e.composedPath()[0];
  return first instanceof Element ? first : null;
};

function start(): () => void {
  const fix = scope[FIX] ?? null;
  // A fix records nothing until Pick the control is pressed.
  let armed = !fix || fix.armed;
  const pill = fix ? showFixBar(fix) : showPill();
  const shooter = createShooter(document, pill.setShown);
  const press = createPressHold(window);
  const onPointerDown = (e: PointerEvent) => {
    // Only real presses by the admin; the page can't make steps by dispatching events.
    if (!e.isTrusted || e.button !== 0 || !armed) return;
    // A second press while one is held (a double click) joins it as the same step.
    if (press.holding()) return;
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el.closest(OWN_HOST)) return;
    if (shooter.picking()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const selector = uniqueSelector(el);
      const on = shooter.togglePick(el);
      void chrome.runtime
        .sendMessage({ type: 'rec/blurPick', selector, on })
        .catch(() => undefined);
      return;
    }
    const target = captureTarget(el);
    // The page sees a mouse press only after its picture, so the picture shows the page before it.
    const release =
      e.pointerType !== 'touch' && canHold(pressed(e) ?? el)
        ? press.hold(e)
        : null;
    try {
      void chrome.runtime
        .sendMessage({ type: 'rec/click', target })
        .catch(() => undefined)
        .finally(() => release?.());
    } catch {
      // A script left behind by an extension update throws here.
      release?.();
    }
  };
  const swallow = (e: Event) => {
    if (!e.isTrusted || !shooter.picking()) return;
    const el = e.target instanceof Element ? e.target : null;
    if (el?.closest(OWN_HOST)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onMessage = (
    msg: unknown,
    sender: chrome.runtime.MessageSender,
    reply: (r: FrameRectReply | boolean) => void
  ) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return false;
    if (isRecorderInternal(msg, 'rec/frameRect'))
      reply(frameRect(msg.url, msg.index));
    else if (isRecorderInternal(msg, 'rec/stopFrame')) stop();
    else if (isRecorderInternal(msg, 'rec/arm')) {
      armed = true;
      pill.arm?.();
    } else if (isRecorderInternal(msg, 'rec/barCount')) pill.count?.(msg.count);
    else if (isRecorderInternal(msg, 'rec/blurMode'))
      shooter.setPicking(msg.on, msg.picks);
    else if (isRecorderInternal(msg, 'rec/shoot')) {
      void shooter.shoot(msg.blur, msg.picks).then(() => reply(true));
      return true;
    } else if (isRecorderInternal(msg, 'rec/cover')) {
      const els = msg.frames.map((f) => frameElementFor(f.url, f.index));
      if (els.some((el) => !el)) reply(false);
      else void shooter.cover(els as Element[]).then(() => reply(true));
      return true;
    } else if (isRecorderInternal(msg, 'rec/shot')) {
      void shooter.done().then(() => reply(true));
      return true;
    }
    return false;
  };
  const stop = () => {
    pill.remove();
    shooter.dispose();
    press.dispose();
    removeEventListener('pointerdown', onPointerDown, { capture: true });
    for (const type of SWALLOWED)
      removeEventListener(type, swallow, { capture: true });
    chrome.runtime.onMessage.removeListener(onMessage);
    if (scope[FLAG] === stop) delete scope[FLAG];
  };
  addEventListener('pointerdown', onPointerDown, { capture: true });
  for (const type of SWALLOWED)
    addEventListener(type, swallow, { capture: true });
  chrome.runtime.onMessage.addListener(onMessage);
  return stop;
}

const scope = globalThis as Scope;
scope[FLAG]?.();
scope[FLAG] = start();
