import { isBlurSettings } from '../recorder/blurSettings';
import { frameElementIn } from '../recorder/frameCover';
import type { FrameRef } from '../recorder/messages';
import { applyPageBlur, blurElements } from '../recorder/pageBlur';
import type { Size } from '../recorder/geometry';
import { OVERLAY_HOST_SELECTOR } from '../overlay/loaded';

export type ShotMessage =
  | { type: 'wt:shoot'; blur: unknown }
  | { type: 'wt:cover'; frames: FrameRef[] }
  | { type: 'wt:shot' };

const isFrameRef = (v: unknown): v is FrameRef =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as FrameRef).url === 'string' &&
  Number.isInteger((v as FrameRef).index);

export function isShotMessage(msg: unknown): msg is ShotMessage {
  if (!msg || typeof msg !== 'object') return false;
  const m = msg as Record<string, unknown>;
  if (m.type === 'wt:shot') return true;
  if (m.type === 'wt:shoot') return isBlurSettings(m.blur);
  return (
    m.type === 'wt:cover' &&
    Array.isArray(m.frames) &&
    m.frames.length <= 50 &&
    m.frames.every(isFrameRef)
  );
}

const nextPaint = (win: Window) =>
  new Promise<void>((resolve) =>
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()))
  );

function hideOverlay(doc: Document): () => void {
  const hosts = Array.from(
    doc.querySelectorAll<HTMLElement>(OVERLAY_HOST_SELECTOR)
  );
  const before = hosts.map((h) => h.style.getPropertyValue('visibility'));
  for (const h of hosts)
    h.style.setProperty('visibility', 'hidden', 'important');
  return () =>
    hosts.forEach((h, i) => {
      if (before[i]) h.style.setProperty('visibility', before[i], 'important');
      else h.style.removeProperty('visibility');
    });
}

export function createFrameShot(doc: Document) {
  const win = doc.defaultView ?? window;
  let undo: (() => void)[] = [];
  const lift = () => {
    for (const fn of undo.reverse()) fn();
    undo = [];
  };
  return async (msg: ShotMessage): Promise<Size | boolean> => {
    if (msg.type === 'wt:shot') {
      lift();
      return true;
    }
    if (msg.type === 'wt:cover') {
      const els = msg.frames.map((f) => frameElementIn(doc, f.url, f.index));
      if (els.some((el) => !el)) return false;
      undo.push(blurElements(doc, els as Element[]));
      await nextPaint(win);
      return true;
    }
    lift();
    if (!isBlurSettings(msg.blur)) return false;
    undo.push(applyPageBlur(doc, msg.blur), hideOverlay(doc));
    await nextPaint(win);
    return { w: win.innerWidth, h: win.innerHeight };
  };
}
