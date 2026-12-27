import { useEffect, useRef, useState, type RefObject } from 'react';
import { isElementNode, isTextEntryTarget } from '@/utils/domHelpers';
import { refreshPageCovers } from '@/utils/pageCovers';

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';

export const SEVERAL_STOPS_INSIDE =
  'input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], input[type="week"], audio, video';

const FLOATING_UI = '[data-tour-ignore], [data-toast-stack]';

const NESTED_LAYER =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';

interface DialogEntry {
  root: HTMLElement;
  trail: readonly HTMLElement[];
  order: number;
  traps: boolean;
}

interface Opening {
  open: boolean;
  openers: readonly HTMLElement[];
  layersBehind: WeakSet<Element>;
  order: number;
}

let openings = 0;
const openDialogs = new Set<DialogEntry>();

function isDisplayed(el: HTMLElement, root: HTMLElement): boolean {
  if (el.classList.contains('hidden')) return false;
  if (getComputedStyle(el).visibility === 'hidden') return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility();
  for (let n: HTMLElement | null = el; n && n !== root; n = n.parentElement) {
    if (getComputedStyle(n).display === 'none') return false;
  }
  return true;
}

function isPassedOverRadio(el: HTMLElement, root: HTMLElement): boolean {
  if (el.tagName !== 'INPUT') return false;
  const radio = el as HTMLInputElement;
  if (radio.type !== 'radio' || !radio.name || radio.checked) return false;
  const active = el.ownerDocument.activeElement;
  return Array.from(
    root.querySelectorAll<HTMLInputElement>('input[type="radio"]')
  ).some(
    (other) =>
      other !== radio &&
      other.name === radio.name &&
      other.form === radio.form &&
      (other.checked || other === active)
  );
}

function isTabStop(el: HTMLElement, root: HTMLElement): boolean {
  return (
    !(Number(el.getAttribute('tabindex')) < 0) &&
    !el.closest('[inert], [hidden], [aria-hidden="true"]') &&
    !isPassedOverRadio(el, root) &&
    isDisplayed(el, root)
  );
}

const focusCandidates = (root: HTMLElement): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));

export const tabbables = (root: HTMLElement): HTMLElement[] =>
  focusCandidates(root).filter((el) => isTabStop(el, root));

export function nextTabStop(
  root: HTMLElement,
  from: Element | null,
  backwards: boolean
): HTMLElement | null {
  const list = focusCandidates(root);
  if (backwards) list.reverse();
  const side = backwards
    ? Node.DOCUMENT_POSITION_PRECEDING
    : Node.DOCUMENT_POSITION_FOLLOWING;
  return (
    list.find(
      (el) =>
        (!from || (from.compareDocumentPosition(el) & side) !== 0) &&
        isTabStop(el, root)
    ) ?? null
  );
}

function focusFirstThatTakesIt(list: readonly HTMLElement[]): void {
  for (const el of list) {
    el.focus();
    if (el.ownerDocument.activeElement === el) return;
  }
}

function floatingTabStops(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.ownerDocument.querySelectorAll<HTMLElement>(FLOATING_UI)
  )
    .filter((el) => !el.contains(root) && !root.contains(el))
    .flatMap(tabbables);
}

function floatingUiAround(active: Element | null): Element | null {
  const ui = active?.closest(FLOATING_UI) ?? null;
  return ui && active && !innermostDialog(active) ? ui : null;
}

function neighborInRing(
  ring: readonly HTMLElement[],
  active: Element | null,
  back: boolean
): HTMLElement | null {
  const at = ring.findIndex((el) => el === active);
  if (at === -1) return null;
  const next = ring[(at + (back ? -1 : 1) + ring.length) % ring.length];
  return next.tagName === 'IFRAME' ? null : next;
}

function focusContainer(root: HTMLElement): void {
  if (!root.hasAttribute('tabindex')) {
    root.setAttribute('tabindex', '-1');
    const release = () => {
      if (root.ownerDocument.activeElement === root) return;
      root.removeAttribute('tabindex');
      root.removeEventListener('blur', release);
    };
    root.addEventListener('blur', release);
  }
  root.style.outlineStyle = 'none';
  root.focus({ preventScroll: true });
}

export const hasOpenDialog = (): boolean => openDialogs.size > 0;

const entryFor = (root: Element): DialogEntry | undefined =>
  Array.from(openDialogs).find((entry) => entry.root === root);

function innermostDialog(el: Element): DialogEntry | null {
  let found: DialogEntry | null = null;
  for (const entry of openDialogs) {
    if (!entry.root.contains(el)) continue;
    if (!found || found.root.contains(entry.root)) found = entry;
  }
  return found;
}

function topDialog(doc: Document): DialogEntry | null {
  let top: DialogEntry | null = null;
  for (const entry of openDialogs) {
    if (entry.root.ownerDocument !== doc) continue;
    if (entry.root.closest('[inert]')) continue;
    if (!top || entry.order > top.order) top = entry;
  }
  return top;
}

function captureOpening(open: boolean, doc: Document | undefined): Opening {
  if (!open || !doc)
    return { open, openers: [], layersBehind: new WeakSet(), order: 0 };
  const active = doc.activeElement;
  const behind = isElementNode(active) ? innermostDialog(active) : null;
  return {
    open,
    openers: [
      ...(isElementNode(active) && active !== doc.body ? [active] : []),
      ...(behind ? [behind.root, ...behind.trail] : []),
    ],
    layersBehind: new WeakSet(doc.querySelectorAll(NESTED_LAYER)),
    order: ++openings,
  };
}

const isCoveredByAnother = (
  doc: Document,
  layersBehind: WeakSet<Element>
): boolean =>
  Array.from(doc.querySelectorAll('[aria-modal="true"]')).some(
    (el) => !layersBehind.has(el) && !innermostDialog(el)
  );

const isUnfocused = (doc: Document): boolean => {
  const active = doc.activeElement;
  return active === null || active === doc.body || !active.isConnected;
};

const isBehind = (active: Element | null, top: DialogEntry | null): boolean =>
  isElementNode(active) &&
  top !== null &&
  top.trail.includes(active) &&
  !top.root.contains(active) &&
  !active.closest(FLOATING_UI);

const mayMoveFocus = (doc: Document): boolean => {
  const win = doc.defaultView;
  return !win || win === win.top || doc.hasFocus();
};

const wouldRaiseKeyboard = (el: HTMLElement): boolean =>
  (isTextEntryTarget(el) || el.tagName === 'MATH-FIELD') &&
  el.ownerDocument.defaultView?.matchMedia?.('(pointer: coarse)').matches ===
    true;

function returnFocus(trail: readonly HTMLElement[]): void {
  for (const el of trail) {
    const doc = el.ownerDocument;
    if (!el.isConnected || el.tagName === 'IFRAME') continue;
    if (!isUnfocused(doc) || !mayMoveFocus(doc)) return;
    if (wouldRaiseKeyboard(el)) continue;
    if (entryFor(el)) focusContainer(el);
    else el.focus({ preventScroll: true });
    if (doc.activeElement === el) return;
  }
}

const enterHeld = new WeakSet<Document>();
const watched = new WeakSet<Document>();

function watchEnter(doc: Document): void {
  if (watched.has(doc)) return;
  watched.add(doc);
  const win = doc.defaultView ?? window;
  win.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter') enterHeld.add(doc);
      else enterHeld.delete(doc);
    },
    true
  );
  win.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Enter') enterHeld.delete(doc);
    },
    true
  );
  win.addEventListener('blur', () => enterHeld.delete(doc));
}

function returnFocusOnceEnterIsUp(trail: readonly HTMLElement[]): void {
  const doc = trail[0]?.ownerDocument;
  const win = doc?.defaultView;
  if (!doc || !win || !enterHeld.has(doc)) {
    returnFocus(trail);
    return;
  }
  const waiting = new AbortController();
  const options = { capture: true, signal: waiting.signal };
  win.addEventListener(
    'keyup',
    (e) => {
      if (e.key !== 'Enter') return;
      waiting.abort();
      returnFocus(trail);
    },
    options
  );
  for (const type of ['blur', 'pointerdown', 'focusin'])
    win.addEventListener(type, () => waiting.abort(), options);
}

interface DialogFocusOptions {
  open: boolean;
  rootRef: RefObject<HTMLElement | null>;
  doc?: Document;
  trap?: boolean;
}

export function useDialogFocus({
  open,
  rootRef,
  doc = typeof document === 'undefined' ? undefined : document,
  trap = true,
}: DialogFocusOptions): void {
  const [opening, setOpening] = useState(() => captureOpening(open, doc));
  if (opening.open !== open) setOpening(captureOpening(open, doc));
  const trailRef = useRef<readonly HTMLElement[]>([]);

  useEffect(() => {
    if (!opening.open) return undefined;
    trailRef.current = opening.openers;
    return () => returnFocusOnceEnterIsUp(trailRef.current);
  }, [opening]);

  useEffect(() => {
    const root = rootRef.current;
    if (!opening.open || !doc || !root) return;
    refreshPageCovers();
    if (root.closest('[inert]')) return;
    const active = doc.activeElement;
    if (root.contains(active)) return;
    if (isElementNode(active) && active !== doc.body) {
      const layer = active.closest(NESTED_LAYER);
      if (layer && !opening.layersBehind.has(layer)) return;
      if (active.closest(FLOATING_UI) && !root.closest(FLOATING_UI)) return;
      if (!trailRef.current.includes(active)) {
        const [opener, ...behind] = trailRef.current;
        trailRef.current = opener ? [opener, active, ...behind] : [active];
      }
    }
    if (mayMoveFocus(doc)) focusContainer(root);
  }, [opening, doc, rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!opening.open || !doc || !root) return undefined;
    const entry: DialogEntry = {
      root,
      trail: trailRef.current,
      order: opening.order,
      traps: trap,
    };
    openDialogs.add(entry);
    watchEnter(doc);
    let pressed: Element | null = null;

    const onPointerDown = (e: Event) => {
      pressed =
        isElementNode(e.target) && root.contains(e.target) ? e.target : null;
    };
    const onFocusIn = (e: Event) => {
      if (e.target !== root) pressed = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.isComposing) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const active = doc.activeElement;
      const top = topDialog(doc);
      const floatingUi = floatingUiAround(active);
      const strayed = isUnfocused(doc) || isBehind(active, top);
      const owner =
        strayed || floatingUi ? top : active && innermostDialog(active);
      if (owner !== entry || !entry.traps) return;
      if (isCoveredByAnother(doc, opening.layersBehind)) return;

      const back = e.shiftKey;
      if (floatingUi) {
        const ring = [...floatingTabStops(root), ...tabbables(root)];
        const next = neighborInRing(ring, active, back);
        if (!next || floatingUi.contains(next)) return;
        e.preventDefault();
        next.focus();
        return;
      }

      const onControl = !strayed && active !== root;
      if (onControl && active?.matches(SEVERAL_STOPS_INSIDE)) return;
      const spot = pressed?.isConnected ? pressed : null;
      const next = nextTabStop(root, onControl ? active : spot, back);
      const browserGetsItRight = onControl || (!strayed && !back && !spot);
      if (next && browserGetsItRight) return;

      const inside = tabbables(root);
      const floating = floatingTabStops(root);
      const around = back
        ? [...inside, ...floating].reverse()
        : [...floating, ...inside];
      const targets = (next ? [next, ...around] : around).filter(
        (el) => el.tagName !== 'IFRAME'
      );
      if (targets.length === 0 && inside.length > 0) return;
      e.preventDefault();
      focusFirstThatTakesIt(targets);
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('focusin', onFocusIn, true);
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      openDialogs.delete(entry);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('focusin', onFocusIn, true);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [opening, doc, rootRef, trap]);
}
