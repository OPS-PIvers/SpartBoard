export const HELD_EVENTS = [
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
  'dblclick',
] as const;

const OWN_HOST = '[data-spart-extension]';

export const DRAG_PX = 6;

export const MAX_HOLD_MS = 2500;

interface Held {
  target: EventTarget;
  event: MouseEvent;
}

export interface PressHold {
  hold: (first: MouseEvent) => () => void;
  holding: () => boolean;
  dispose: () => void;
}

const mouseInit = (e: MouseEvent): MouseEventInit => ({
  bubbles: e.bubbles,
  cancelable: e.cancelable,
  composed: e.composed,
  view: e.view,
  detail: e.detail,
  screenX: e.screenX,
  screenY: e.screenY,
  clientX: e.clientX,
  clientY: e.clientY,
  ctrlKey: e.ctrlKey,
  shiftKey: e.shiftKey,
  altKey: e.altKey,
  metaKey: e.metaKey,
  button: e.button,
  buttons: e.buttons,
  relatedTarget: e.relatedTarget,
});

function copyOf(e: MouseEvent): MouseEvent {
  if (typeof PointerEvent === 'function' && e instanceof PointerEvent) {
    const p = e;
    return new PointerEvent(p.type, {
      ...mouseInit(p),
      pointerId: p.pointerId,
      width: p.width,
      height: p.height,
      pressure: p.pressure,
      tiltX: p.tiltX,
      tiltY: p.tiltY,
      pointerType: p.pointerType,
      isPrimary: p.isPrimary,
    });
  }
  return new MouseEvent(e.type, mouseInit(e));
}

const PRESS_NATIVE = [
  'input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=image],[type=file],[type=color])',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable=false])',
  '[draggable=true]',
].join(',');

const FOCUSABLE =
  'a[href],area[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable]:not([contenteditable=false])';

export const canHold = (el: Element): boolean => !el.closest(PRESS_NATIVE);

function focusFor(target: EventTarget): void {
  if (!(target instanceof Element)) return;
  const el = target.closest(FOCUSABLE);
  if (el instanceof HTMLElement || el instanceof SVGElement) {
    el.focus({ preventScroll: true });
    return;
  }
  const active = target.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active !== target.ownerDocument.body)
    active.blur();
}

export function createPressHold(
  win: EventTarget,
  isReal: (e: Event) => boolean = (e) => e.isTrusted
): PressHold {
  let queue: Held[] | null = null;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const held = queue ?? [];
    queue = null;
    generation += 1;
    for (const { target, event } of held) {
      if (target instanceof Node && !target.isConnected) continue;
      const copy = copyOf(event);
      target.dispatchEvent(copy);
      if (copy.type === 'mousedown' && !copy.defaultPrevented) focusFor(target);
    }
  };

  const onEvent = (e: Event) => {
    if (!queue || !isReal(e) || !(e instanceof MouseEvent)) return;
    const target = e.composedPath()[0] ?? e.target;
    if (!target || queue.some((h) => h.event === e)) return;
    if (target instanceof Element && target.closest(OWN_HOST)) return;
    queue.push({ target, event: e });
    e.stopImmediatePropagation();
    if (e.type !== 'pointerdown' && e.type !== 'pointerup') e.preventDefault();
  };

  let start: { x: number; y: number } | null = null;
  const onMove = (e: Event) => {
    if (!queue || !start || !isReal(e) || !(e instanceof MouseEvent)) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_PX)
      flush();
  };

  for (const type of HELD_EVENTS)
    win.addEventListener(type, onEvent, { capture: true });
  win.addEventListener('pointermove', onMove, { capture: true });

  return {
    hold: (first) => {
      if (!queue) {
        queue = [];
        timer = setTimeout(flush, MAX_HOLD_MS);
        start = { x: first.clientX, y: first.clientY };
      }
      onEvent(first);
      const mine = generation;
      return () => {
        if (mine === generation) flush();
      };
    },
    holding: () => queue !== null,
    dispose: () => {
      flush();
      for (const type of HELD_EVENTS)
        win.removeEventListener(type, onEvent, { capture: true });
      win.removeEventListener('pointermove', onMove, { capture: true });
    },
  };
}
