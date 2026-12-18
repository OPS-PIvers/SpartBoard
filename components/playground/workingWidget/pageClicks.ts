import { clickableAncestor } from '@/utils/clickable';
import {
  CLICK_AT_RESULT,
  readClickAtMessage,
  type WorkingWidgetParams,
} from './frameParams';

const POLL_MS = 100;
const LOAD_TIMEOUT_MS = 15000;
const SETTLE_MS = 400;
const TARGET_TIMEOUT_MS = 3000;

export const CLICKS_DONE_ATTR = 'data-playground-clicks-done';

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

const loaded = (doc: Document): boolean => {
  const host = doc.querySelector('[data-playground-widget-root]');
  if (!host) return false;
  const view = host.getAttribute('data-playground-view');
  return (
    !view ||
    view === 'widget' ||
    !!host.querySelector('[data-playground-scene-ready]')
  );
};

const waitFor = async (ok: () => boolean, timeout: number) => {
  const end = performance.now() + timeout;
  while (!ok()) {
    if (performance.now() > end) return false;
    await sleep(POLL_MS);
  }
  return true;
};

export function clickAt(doc: Document, x: number, y: number): boolean {
  const view = doc.defaultView;
  const el = doc.elementFromPoint(x, y);
  if (!view || !el || !clickableAncestor(el, view)) return false;
  const base = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: x,
    clientY: y,
    button: 0,
  };
  const pointer = {
    ...base,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  };
  const P = view.PointerEvent ?? view.MouseEvent;
  el.dispatchEvent(new P('pointerdown', { ...pointer, buttons: 1 }));
  el.dispatchEvent(new view.MouseEvent('mousedown', { ...base, buttons: 1 }));
  if (el instanceof view.HTMLElement) el.focus({ preventScroll: true });
  el.dispatchEvent(new P('pointerup', pointer));
  el.dispatchEvent(new view.MouseEvent('mouseup', base));
  el.dispatchEvent(new view.MouseEvent('click', { ...base, detail: 1 }));
  return true;
}

const hitsControl = (doc: Document, x: number, y: number): boolean => {
  const el = doc.elementFromPoint(x, y);
  return !!el && !!doc.defaultView && !!clickableAncestor(el, doc.defaultView);
};

let replay: Promise<void> | null = null;
let doneAt = 0;

export const replayClicks = (params: WorkingWidgetParams): Promise<void> => {
  replay ??= (async () => {
    const doc = document;
    let landed = await waitFor(() => loaded(doc), LOAD_TIMEOUT_MS);
    for (const c of params.clicks ?? []) {
      if (!landed) break;
      await waitFor(() => hitsControl(doc, c.x, c.y), TARGET_TIMEOUT_MS);
      landed = clickAt(doc, c.x, c.y);
      await sleep(SETTLE_MS);
    }
    const done = doc.createElement('span');
    done.hidden = true;
    done.setAttribute(CLICKS_DONE_ATTR, landed ? '' : 'missed');
    doc.body.appendChild(done);
    doneAt = performance.now();
  })();
  return replay;
};

const AUDIO_WAIT_MS = 100;

export const unblockAudio = (win: Window = window): void => {
  const Ctx = (win as Window & { AudioContext?: typeof AudioContext })
    .AudioContext;
  if (!Ctx) return;
  const resume = Object.getOwnPropertyDescriptor(Ctx.prototype, 'resume')
    ?.value as ((this: AudioContext) => Promise<void>) | undefined;
  if (!resume) return;
  Ctx.prototype.resume = function (this: AudioContext) {
    return Promise.race([
      resume.call(this),
      new Promise<void>((r) => win.setTimeout(r, AUDIO_WAIT_MS)),
    ]);
  };
};

export const listenForTestClicks = (
  params: WorkingWidgetParams,
  inChat: boolean
): void => {
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    if (!inChat && e.origin !== window.location.origin) return;
    const msg = readClickAtMessage(e.data);
    if (!msg) return;
    void replayClicks(params).then(async () => {
      const wait = doneAt + TARGET_TIMEOUT_MS - performance.now();
      if (wait > 0)
        await waitFor(() => hitsControl(document, msg.x, msg.y), wait);
      const clicked = clickAt(document, msg.x, msg.y);
      window.parent.postMessage(
        { type: CLICK_AT_RESULT, n: msg.n, clicked },
        inChat ? '*' : window.location.origin
      );
    });
  });
};
