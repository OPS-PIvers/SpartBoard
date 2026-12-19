import type { SettleHost } from './playbackEngine';

export const SETTLE_MARGIN_PX = 48;
export const SETTLE_MAX_RECORDS = 40;
const FRAME_FALLBACK_MS = 16;

export interface DomSettleOptions {
  near: () => Element | null;
  margin?: number;
  ignore?: (el: Element) => boolean;
}

const LAYOUT_ATTRS = new Set([
  'class',
  'style',
  'hidden',
  'open',
  'aria-expanded',
  'aria-hidden',
  'data-state',
]);

const textOnly = (r: MutationRecord) =>
  r.type === 'characterData' ||
  (r.type === 'childList' &&
    [...r.addedNodes, ...r.removedNodes].every((n) => n.nodeType === 3));

const elementOf = (node: Node): Element | null =>
  node instanceof Element ? node : node.parentElement;

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const sameBox = (a: DOMRect, b: DOMRect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function domSettleHost(
  doc: Document,
  { near, margin = SETTLE_MARGIN_PX, ignore }: DomSettleOptions
): SettleHost {
  const view = doc.defaultView;
  const MO = view?.MutationObserver ?? globalThis.MutationObserver;
  const set = view?.setTimeout.bind(view) ?? setTimeout;
  const clear = view?.clearTimeout.bind(view) ?? clearTimeout;
  const nextFrame = (cb: () => void): (() => void) => {
    if (typeof view?.requestAnimationFrame === 'function') {
      const id = view.requestAnimationFrame(cb);
      return () => view.cancelAnimationFrame(id);
    }
    const id = set(cb, FRAME_FALLBACK_MS);
    return () => clear(id);
  };
  return {
    now: () => Date.now(),
    setTimer(ms, cb) {
      const id = set(cb, ms);
      return () => clear(id);
    },
    watch(onChange) {
      const counts = (records: MutationRecord[]) => {
        if (records.length > SETTLE_MAX_RECORDS) return true;
        const target = near();
        const layout = records.filter(
          (r) =>
            r.type !== 'attributes' || LAYOUT_ATTRS.has(r.attributeName ?? '')
        );
        if (!target?.isConnected)
          return layout.some((r) => {
            const el = elementOf(r.target);
            return !!el && !ignore?.(el) && !textOnly(r);
          });
        let box: DOMRect | null = null;
        const seen = new Set<Element>();
        for (const r of layout) {
          const el = elementOf(r.target);
          if (!el || ignore?.(el)) continue;
          if (textOnly(r)) {
            if (target.contains(el)) return true;
            continue;
          }
          if (seen.has(el)) continue;
          seen.add(el);
          if (target.contains(el) || el.contains(target)) return true;
          if (!el.isConnected) return true;
          if (!box) {
            const r0 = target.getBoundingClientRect();
            box = new DOMRect(
              r0.x - margin,
              r0.y - margin,
              r0.width + margin * 2,
              r0.height + margin * 2
            );
          }
          if (overlaps(el.getBoundingClientRect(), box)) return true;
        }
        return false;
      };
      const observer = MO
        ? new MO((records) => {
            if (counts(records)) onChange();
          })
        : null;
      observer?.observe(doc.documentElement ?? doc, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      let last: { el: Element | null; box: DOMRect | null } = {
        el: near(),
        box: null,
      };
      last.box = last.el?.isConnected ? last.el.getBoundingClientRect() : null;
      let stopFrame: (() => void) | null = null;
      const sample = () => {
        const el = near();
        const box = el?.isConnected ? el.getBoundingClientRect() : null;
        const moved =
          el !== last.el ||
          (box === null) !== (last.box === null) ||
          (!!box && !!last.box && !sameBox(box, last.box));
        last = { el, box };
        if (moved) onChange();
        stopFrame = nextFrame(sample);
      };
      stopFrame = nextFrame(sample);
      return () => {
        observer?.disconnect();
        stopFrame?.();
        stopFrame = null;
      };
    },
  };
}
