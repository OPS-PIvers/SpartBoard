import { accessibleName, roleOf } from './resolveTourAnchor';

const POPUP =
  '[role="menu"], [role="listbox"], [role="dialog"]:not([aria-modal="true"])';

const CONTROL =
  'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"]';

const CONTAINER_ANCHORS = new Set(['widget.window']);

export function untaggedControlOf(
  target: Element,
  tagged: Element | null
): HTMLElement | null {
  const control = target.closest<HTMLElement>(CONTROL);
  if (!control || control === tagged || control.closest('[data-tour-ignore]'))
    return null;
  if (tagged && !tagged.contains(control)) return null;
  if (!roleOf(control) || !accessibleName(control)) return null;
  if (!tagged) return control;
  if (CONTAINER_ANCHORS.has(tagged.getAttribute('data-tour') ?? ''))
    return control;
  const popup = control.closest(POPUP);
  return popup && popup !== tagged && tagged.contains(popup) ? control : null;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const isInPopup = (el: Element): boolean => el.closest(POPUP) !== null;

export function openPopupBoxes(inside?: Element | null, beside = false): Box[] {
  if (typeof document === 'undefined') return [];
  const els = new Set<Element>(document.querySelectorAll(POPUP));
  document
    .querySelectorAll('[aria-expanded="true"][aria-controls]')
    .forEach((opener) => {
      const id = opener.getAttribute('aria-controls')?.split(/\s+/)[0];
      const el = id ? document.getElementById(id) : null;
      if (el && !(inside && el.contains(inside))) els.add(el);
    });
  const area = window.innerWidth * window.innerHeight;
  const boxes: Box[] = [];
  els.forEach((el) => {
    if (el.closest('[data-tour-ignore], [data-tour-overlay]')) return;
    if (beside && inside && el.contains(inside)) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.width * r.height > area / 2) return;
    boxes.push({ x: r.x, y: r.y, w: r.width, h: r.height });
  });
  return boxes;
}

const NEAR = 24;

export function withNearbyPopups(target: Box, popups: readonly Box[]): Box {
  let out = target;
  for (const p of popups) {
    const near =
      p.x < out.x + out.w + NEAR &&
      p.x + p.w > out.x - NEAR &&
      p.y < out.y + out.h + NEAR &&
      p.y + p.h > out.y - NEAR;
    if (!near) continue;
    const x = Math.min(out.x, p.x);
    const y = Math.min(out.y, p.y);
    out = {
      x,
      y,
      w: Math.max(out.x + out.w, p.x + p.w) - x,
      h: Math.max(out.y + out.h, p.y + p.h) - y,
    };
  }
  return out;
}

export function withLabel(target: Box, el: Element): Box {
  const label = el.closest('label');
  if (!label) return target;
  const r = label.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return target;
  const x = Math.min(target.x, r.x);
  const y = Math.min(target.y, r.y);
  return {
    x,
    y,
    w: Math.max(target.x + target.w, r.x + r.width) - x,
    h: Math.max(target.y + target.h, r.y + r.height) - y,
  };
}

const SHIELDED = ['pointerdown', 'mousedown', 'touchstart'] as const;

const NOT_TYPED = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'image',
  'file',
  'color',
  'hidden',
]);

export function isTypingField(el: Element | null): el is HTMLElement {
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NOT_TYPED.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable === true;
}

export const isBlankField = (el: HTMLElement): boolean =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    ? el.value === ''
    : !el.textContent?.trim();

const FOCUS_TARGET = 'input, textarea, select, label, [contenteditable]';

const keepBlankField = (e: Event) => {
  const hit = e.target instanceof Element ? e.target : null;
  if (!hit?.closest('[data-tour-ignore]') || hit.closest(FOCUS_TARGET)) return;
  const active = document.activeElement;
  if (!isTypingField(active) || active.closest('[data-tour-ignore]')) return;
  if (isBlankField(active)) e.preventDefault();
};

export function shieldTourUi(): () => void {
  const stop = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('[data-tour-ignore]'))
      e.stopPropagation();
  };
  SHIELDED.forEach((type) => document.body.addEventListener(type, stop));
  const keep = (e: Event) => keepBlankField(e);
  document.body.addEventListener('mousedown', keep);
  return () => {
    SHIELDED.forEach((type) => document.body.removeEventListener(type, stop));
    document.body.removeEventListener('mousedown', keep);
  };
}
