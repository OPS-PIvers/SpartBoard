import type {
  GuidedLearningTourBinding,
  GuidedLearningWatchPace,
} from '@/types';
import {
  stepDurationMs,
  type StepDurationInput,
} from '@/components/widgets/GuidedLearning/utils/motion';
import { optionValueOf } from '@/components/tours/resolveTourAnchor';

export const AUTO_LEAD_MIN_MS = 800;
const AUTO_GLIDE_BUDGET_MS = 1500;
export const AUTO_POLL_MS = 100;
export const AUTO_NEXT_WAIT_MS = 10_000;

export const autoObserveMs = (
  step: StepDurationInput,
  watchPace?: GuidedLearningWatchPace
): number => stepDurationMs(step, { watchPace });

export const autoLeadMs = (
  step: StepDurationInput,
  watchPace?: GuidedLearningWatchPace
): number =>
  Math.max(
    AUTO_LEAD_MIN_MS,
    autoObserveMs(step, watchPace) - AUTO_GLIDE_BUDGET_MS
  );

const pointer = (
  type: string,
  init: MouseEventInit & { pointerType?: string; isPrimary?: boolean }
): MouseEvent =>
  typeof PointerEvent === 'function'
    ? new PointerEvent(type, init)
    : new MouseEvent(type, init);

let scripted = 0;

export const isScriptedClick = (): boolean => scripted > 0;

export function asScriptedClick(fn: () => void): void {
  scripted++;
  try {
    fn();
  } finally {
    scripted--;
  }
}

export function dispatchAutoClick(el: HTMLElement): void {
  asScriptedClick(() => autoClick(el));
}

function autoClick(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  const base: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    button: 0,
    clientX: r.x + r.width / 2,
    clientY: r.y + r.height / 2,
  };
  const ptr = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  el.dispatchEvent(pointer('pointerover', ptr));
  el.dispatchEvent(pointer('pointerdown', { ...ptr, buttons: 1 }));
  el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
  el.focus({ preventScroll: true });
  el.dispatchEvent(pointer('pointerup', ptr));
  el.dispatchEvent(new MouseEvent('mouseup', base));
  el.dispatchEvent(new MouseEvent('click', { ...base, detail: 1 }));
}

export function waitFor(
  check: () => boolean,
  timeoutMs: number,
  signal: AbortSignal
): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      if (signal.aborted) return resolve(false);
      if (check()) return resolve(true);
      if (Date.now() >= deadline) return resolve(false);
      setTimeout(tick, AUTO_POLL_MS);
    };
    setTimeout(tick, AUTO_POLL_MS);
  });
}

export function isSettled(el: Element): boolean {
  const all = el.ownerDocument.getAnimations?.() ?? [];
  return !all.some((a) => {
    if (a.playState !== 'running') return false;
    const target = (a.effect as KeyframeEffect | null)?.target;
    if (!target || !(target === el || target.contains(el))) return false;
    return Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity);
  });
}

export const AUTO_TYPE_MS = 35;
const OPTION_WAIT_MS = 1500;

const TOGGLE = '[role="switch"], [role="checkbox"], input[type="checkbox"]';
const FIELD = 'input, textarea';

type StepBinding = Pick<GuidedLearningTourBinding, 'action' | 'value'>;

const isOn = (el: Element): boolean =>
  el instanceof HTMLInputElement
    ? el.checked
    : el.getAttribute('aria-checked') === 'true';

const own = <T extends Element>(el: HTMLElement, selector: string): T | null =>
  (el.matches(selector) ? el : el.querySelector(selector)) as T | null;

const INTERACTIVE =
  'button, a[href], input, select, textarea, label, [tabindex], [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"]';
const PRESSABLE = 'button, a[href], [role="button"]';

export const clickTargetOf = (el: HTMLElement): HTMLElement =>
  el.matches(INTERACTIVE)
    ? el
    : (el.querySelector<HTMLElement>(PRESSABLE) ?? el);

const toggleIn = (el: HTMLElement) => own<HTMLElement>(el, TOGGLE);
const fieldIn = (el: HTMLElement) => {
  const f = own<HTMLInputElement | HTMLTextAreaElement>(el, FIELD);
  return f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement
    ? f
    : null;
};
const selectIn = (el: HTMLElement) => {
  const s = own<HTMLSelectElement>(el, 'select');
  return s instanceof HTMLSelectElement ? s : null;
};

const setNativeValue = (
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
) => {
  if (!Reflect.set(Object.getPrototypeOf(el) as object, 'value', value, el))
    el.value = value;
};

const fire = (el: Element, type: string) =>
  el.dispatchEvent(new Event(type, { bubbles: true }));

export function stepValueMet(
  el: HTMLElement,
  binding: StepBinding
): boolean | null {
  if (binding.value === undefined) return null;
  if (binding.action === 'toggle') {
    const toggle = toggleIn(el);
    return toggle ? isOn(toggle) === (binding.value === true) : null;
  }
  if (binding.action === 'select') {
    const select = selectIn(el);
    return select ? select.value === String(binding.value) : null;
  }
  if (binding.action === 'type') {
    const field = fieldIn(el);
    return field ? field.value === String(binding.value) : null;
  }
  return null;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal.aborted) return resolve();
    const id = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(id);
        resolve();
      },
      { once: true }
    );
  });

async function typeInto(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
  instant: boolean,
  signal: AbortSignal
) {
  field.focus({ preventScroll: true });
  setNativeValue(field, '');
  fire(field, 'input');
  if (instant) {
    setNativeValue(field, text);
    fire(field, 'input');
  } else {
    for (let i = 1; i <= text.length; i++) {
      await pause(AUTO_TYPE_MS, signal);
      if (signal.aborted || !field.isConnected) return;
      setNativeValue(field, text.slice(0, i));
      fire(field, 'input');
    }
  }
  fire(field, 'change');
  field.blur();
}

async function chooseOption(
  el: HTMLElement,
  value: string,
  signal: AbortSignal
): Promise<boolean> {
  const matches = (o: Element) =>
    optionValueOf(o) === value || (o.textContent ?? '').trim() === value;
  if (el.matches('[role="option"]')) {
    dispatchAutoClick(el);
    return true;
  }
  const choice = Array.from(
    el.querySelectorAll<HTMLElement>('[role="radio"], [role="tab"]')
  ).find(matches);
  if (choice) {
    const on =
      choice.getAttribute('aria-checked') === 'true' ||
      choice.getAttribute('aria-selected') === 'true';
    if (!on) dispatchAutoClick(choice);
    return true;
  }
  const find = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      matches
    ) ?? null;
  if (!find()) dispatchAutoClick(el);
  await waitFor(() => !!find(), OPTION_WAIT_MS, signal);
  const option = find();
  if (!option || signal.aborted) return false;
  dispatchAutoClick(option);
  return true;
}

export async function performStep(
  el: HTMLElement,
  binding: StepBinding,
  opts: { instant: boolean; signal: AbortSignal }
): Promise<boolean> {
  const { action, value } = binding;
  if (action === 'observe') return true;
  if (action === 'toggle') {
    const toggle = toggleIn(el) ?? el;
    if (value === undefined || isOn(toggle) !== (value === true))
      dispatchAutoClick(toggle);
    return true;
  }
  if (action === 'select' && value !== undefined) {
    const select = selectIn(el);
    if (!select) return chooseOption(el, String(value), opts.signal);
    if (!Array.from(select.options).some((o) => o.value === String(value)))
      return false;
    if (select.value === String(value)) return true;
    select.focus({ preventScroll: true });
    setNativeValue(select, String(value));
    fire(select, 'input');
    fire(select, 'change');
    return true;
  }
  if (action === 'type') {
    const field = fieldIn(el);
    if (field)
      await typeInto(field, String(value ?? ''), opts.instant, opts.signal);
    return true;
  }
  dispatchAutoClick(clickTargetOf(el));
  return true;
}

export const canPerform = (binding: StepBinding): boolean =>
  binding.action === 'drag' || binding.action === 'resize'
    ? false
    : binding.action === 'select' || binding.action === 'type'
      ? binding.value !== undefined && String(binding.value) !== ''
      : true;
