import type { BlurSettings } from './blurSettings';
import {
  applyPageBlur,
  blurElements,
  ensureBlurStyle,
  HOVER_ATTR,
  markPicks,
  PICK_ATTR,
} from './pageBlur';

const HOVER_CSS = `[${HOVER_ATTR}]{outline:2px solid #2d3f89!important;outline-offset:2px!important;cursor:crosshair!important}`;

export interface Shooter {
  picking: () => boolean;
  setPicking: (on: boolean, picks: readonly string[]) => void;
  togglePick: (el: Element) => boolean;
  shoot: (settings: BlurSettings, picks: readonly string[]) => Promise<void>;
  cover: (els: readonly Element[]) => Promise<void>;
  done: () => Promise<void>;
  dispose: () => void;
}

const nextPaint = (win: Window) =>
  new Promise<void>((resolve) =>
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()))
  );

export function createShooter(
  doc: Document,
  setPill: (shown: boolean) => Promise<void>
): Shooter {
  const win = doc.defaultView ?? window;
  let picking = false;
  let undo: (() => void) | null = null;
  let hovered: Element | null = null;
  let removeHoverStyle: (() => void) | null = null;

  const setHover = (el: Element | null) => {
    hovered?.removeAttribute(HOVER_ATTR);
    hovered = el;
    el?.setAttribute(HOVER_ATTR, '');
  };
  const onOver = (e: Event) => {
    if (
      e.target instanceof Element &&
      !e.target.closest('[data-spart-extension]')
    )
      setHover(e.target);
  };

  const setPicking = (on: boolean, picks: readonly string[]) => {
    markPicks(doc, picks);
    if (on === picking) return;
    picking = on;
    if (on) {
      const style = doc.createElement('style');
      style.textContent = HOVER_CSS;
      (doc.head ?? doc.documentElement).appendChild(style);
      removeHoverStyle = () => style.remove();
      doc.addEventListener('pointerover', onOver, true);
    } else {
      doc.removeEventListener('pointerover', onOver, true);
      setHover(null);
      removeHoverStyle?.();
      removeHoverStyle = null;
    }
  };

  return {
    picking: () => picking,
    setPicking,
    togglePick: (el) => {
      if (el.hasAttribute(PICK_ATTR)) {
        el.removeAttribute(PICK_ATTR);
        return false;
      }
      ensureBlurStyle(doc, PICK_ATTR);
      el.setAttribute(PICK_ATTR, '');
      return true;
    },
    shoot: async (settings, picks) => {
      undo?.();
      const wasHovered = hovered;
      setHover(null);
      const blur = applyPageBlur(doc, settings, picks);
      undo = () => {
        blur();
        if (picking && wasHovered?.isConnected) setHover(wasHovered);
      };
      await Promise.all([setPill(false), nextPaint(win)]);
    },
    cover: async (els) => {
      const lift = blurElements(doc, els);
      const prev = undo;
      undo = () => {
        lift();
        prev?.();
      };
      await nextPaint(win);
    },
    done: async () => {
      undo?.();
      undo = null;
      await setPill(true);
    },
    dispose: () => {
      undo?.();
      undo = null;
      setPicking(false, []);
      doc
        .querySelectorAll(`[${PICK_ATTR}]`)
        .forEach((el) => el.removeAttribute(PICK_ATTR));
    },
  };
}
