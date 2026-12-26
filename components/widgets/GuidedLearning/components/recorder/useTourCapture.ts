import {
  optionValueOf,
  accessibleName,
  roleOf,
} from '@/components/tours/resolveTourAnchor';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { GuidedLearningTourBinding } from '@/types';
import { canCaptureDisplay, grabFrame } from '../../utils/displayCapture';
import { redactImage, type RedactRect } from '../../utils/redactImage';
import type { UnmappedAnchorContext } from '@/components/tours/anchorQueue';
import {
  captureUnmappedContext,
  rectToImagePct,
  resolveRecordedAnchor,
  suggestAnchorId,
  type RecordedAnchor,
  type RecordedPlacement,
} from './resolveAnchor';
import {
  collectRedactionRects,
  scrubFallback,
  toFrameRedactions,
  type NameMatcher,
} from './redaction';
import type { RecordedBoardWidget } from './recordedLayouts';

export interface RecordedStep extends RecordedPlacement {
  id: string;
  tour: GuidedLearningTourBinding;
  frameIndex: number;
  untagged: boolean;
  suggestedId?: string;
  widgetId?: string;
  board?: RecordedBoardWidget[];
  context?: UnmappedAnchorContext;
}

export interface TourRecording {
  frames: Blob[];
  redactions: RedactRect[][];
  raw?: Blob[];
  steps: RecordedStep[];
}

const emptyRecording = (): TourRecording => ({
  frames: [],
  redactions: [],
  raw: [],
  steps: [],
});

type Captured = {
  frame: Blob;
  raw: Blob;
  boxes: RedactRect[];
  step: RecordedStep;
};

export type CaptureStatus = 'idle' | 'starting' | 'recording' | 'paused';

export type CaptureError =
  'unsupported' | 'not-chrome' | 'cancelled' | 'not-this-tab';

export const isChromium = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const brands = (
    navigator as Navigator & {
      userAgentData?: { brands?: { brand: string }[] };
    }
  ).userAgentData?.brands;
  if (brands) return brands.some((b) => /Chromium/.test(b.brand));
  return /Chrome\//.test(navigator.userAgent);
};

const CAPTURE_OPTIONS = {
  video: { cursor: 'never' },
  audio: false,
  preferCurrentTab: true,
  selfBrowserSurface: 'include',
} as DisplayMediaStreamOptions;

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export const FRESH_FRAME_TIMEOUT_MS = 300;

const freshFrame = (video: HTMLVideoElement, since: number) =>
  new Promise<void>((resolve) => {
    if (typeof video.requestVideoFrameCallback !== 'function') {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, FRESH_FRAME_TIMEOUT_MS);
    let seen = 0;
    const check: VideoFrameRequestCallback = (_now, meta) => {
      seen++;
      if (
        meta.captureTime === undefined ? seen >= 2 : meta.captureTime > since
      ) {
        clearTimeout(timer);
        resolve();
      } else video.requestVideoFrameCallback(check);
    };
    video.requestVideoFrameCallback(check);
  });

const OPENER =
  '[aria-haspopup]:not([aria-haspopup="false"]), [aria-expanded], [aria-controls]';

export const panelOpenerOf = (target: Element): HTMLElement | null =>
  target.closest('[data-tour-ignore]')
    ? null
    : target.closest<HTMLElement>(OPENER);

export const widgetIdOf = (el: Element): string | undefined =>
  el.closest('[data-tour-widget]')?.getAttribute('data-tour-widget') ??
  undefined;

export function resolveCaptureTarget(target: Element): RecordedAnchor | null {
  const resolved = resolveRecordedAnchor(target);
  const opener = panelOpenerOf(target);
  if (!resolved || !opener || resolved.untagged) return resolved;
  if (opener.contains(resolved.element)) return resolved;
  const role = roleOf(opener);
  const name = accessibleName(opener);
  const fallback = role && name ? { role, name } : undefined;
  return {
    anchor: '',
    fallback,
    untagged: true,
    suggestedId: suggestAnchorId(fallback),
    element: opener,
  };
}

const TOGGLE = '[role="switch"], [role="checkbox"], input[type="checkbox"]';

const isOn = (el: Element): boolean =>
  el instanceof HTMLInputElement
    ? el.checked
    : el.getAttribute('aria-checked') === 'true';

export function toggleOf(
  target: Element,
  afterDefault = false
): { element: Element; value: boolean } | null {
  if (target.closest('[data-tour-ignore]')) return null;
  const label = target.closest('label')?.control;
  const element =
    target.closest(TOGGLE) ??
    (label instanceof HTMLInputElement && label.type === 'checkbox'
      ? label
      : null);
  if (!element || element.matches(':disabled, [aria-disabled="true"]'))
    return null;
  const flipped = afterDefault && element instanceof HTMLInputElement;
  return { element, value: flipped ? isOn(element) : !isOn(element) };
}

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'number',
]);

export const MAX_TYPED_CHARS = 500;

export const typedFieldOf = (
  el: EventTarget | null
): HTMLInputElement | HTMLTextAreaElement | null => {
  if (!(el instanceof Element) || el.closest('[data-tour-ignore]')) return null;
  if (el instanceof HTMLTextAreaElement) return el;
  return el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type)
    ? el
    : null;
};

export const recordableValue = (
  el: Element,
  value: string,
  matcher: NameMatcher | null,
  label = ''
): string =>
  el.closest('[data-pii]') ||
  matcher?.test(value) ||
  (label && matcher?.test(label))
    ? ''
    : value.slice(0, MAX_TYPED_CHARS);

const newId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `rec-${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface Options {
  chromeRef: React.RefObject<HTMLElement | null>;
  matcher: NameMatcher | null;
  onStep?: (count: number, finish: () => Promise<TourRecording>) => void;
  snapshot?: () => RecordedBoardWidget[];
}

export function useTourCapture({
  chromeRef,
  matcher,
  onStep,
  snapshot,
}: Options) {
  const [status, setStatus] = useState<CaptureStatus>('idle');
  const [error, setError] = useState<CaptureError | null>(null);
  const [stepCount, setStepCount] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const recording = useRef<TourRecording>(emptyRecording());
  const hovered = useRef<Element | null>(null);
  const hiddenCount = useRef(0);
  const seq = useRef({ gen: 0, next: 0, flushed: 0 });
  const done = useRef(new Map<number, Captured | null>());
  const inflight = useRef(new Set<Promise<void>>());

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    videoRef.current = null;
  };

  const reset = () => {
    stopStream();
    recording.current = emptyRecording();
    seq.current = { gen: seq.current.gen + 1, next: 0, flushed: 0 };
    done.current.clear();
    setStepCount(0);
    setStatus('idle');
  };

  const sharing = useRef(false);
  const share = async (): Promise<boolean> => {
    const { gen } = seq.current;
    setError(null);
    if (!canCaptureDisplay()) {
      setError('unsupported');
      return false;
    }
    if (!isChromium()) {
      setError('not-chrome');
      return false;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(CAPTURE_OPTIONS);
    } catch {
      setError('cancelled');
      return false;
    }
    const [track] = stream.getVideoTracks();
    const surface = (track?.getSettings() as { displaySurface?: string })
      .displaySurface;
    if (!track || surface !== 'browser') {
      stream.getTracks().forEach((t) => t.stop());
      setError('not-this-tab');
      return false;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    if (seq.current.gen !== gen) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    streamRef.current = stream;
    videoRef.current = video;
    track.onended = () => {
      stopStream();
      setStatus((s) => (s === 'idle' ? s : 'paused'));
    };
    return true;
  };

  const start = async () => {
    setStatus('starting');
    if (!(await share())) {
      setStatus('idle');
      return;
    }
    recording.current = emptyRecording();
    setStepCount(0);
    setStatus('recording');
  };

  const resume = async () => {
    if (sharing.current) return;
    if (!streamRef.current) {
      sharing.current = true;
      try {
        if (!(await share())) return;
      } finally {
        sharing.current = false;
      }
    }
    setStatus((s) => (s === 'paused' ? 'recording' : s));
  };

  const hideChrome = () => {
    const chrome = chromeRef.current;
    if (chrome && hiddenCount.current++ === 0)
      chrome.style.visibility = 'hidden';
  };
  const showChrome = () => {
    const chrome = chromeRef.current;
    if (chrome && --hiddenCount.current === 0) chrome.style.visibility = '';
  };

  const flush = () => {
    const rec = recording.current;
    const before = rec.steps.length;
    while (done.current.has(seq.current.flushed)) {
      const entry = done.current.get(seq.current.flushed);
      done.current.delete(seq.current.flushed);
      seq.current.flushed++;
      if (!entry) continue;
      rec.frames.push(entry.frame);
      rec.redactions.push(entry.boxes);
      rec.raw?.push(entry.raw);
      rec.steps.push({ ...entry.step, frameIndex: rec.frames.length - 1 });
    }
    setStepCount(rec.steps.length);
    if (rec.steps.length > before) onStep?.(rec.steps.length, finish);
  };

  const grab = async (
    target: Element,
    action: GuidedLearningTourBinding['action'],
    value: GuidedLearningTourBinding['value']
  ): Promise<Captured | null> => {
    const video = videoRef.current;
    const resolved = resolveCaptureTarget(target);
    if (!video || !resolved) return null;
    const fallback = scrubFallback(resolved.fallback, matcher);
    const suggestedId = fallback ? resolved.suggestedId : undefined;
    const context = resolved.untagged
      ? captureUnmappedContext(resolved.element, {
          matcher,
          fallback,
          suggestedId,
        })
      : undefined;
    const rect = resolved.element.getBoundingClientRect();
    const board = snapshot?.();
    const viewport = { w: window.innerWidth, h: window.innerHeight };
    const rects = collectRedactionRects(document.body, matcher, viewport);
    let raw: Blob | null;
    hideChrome();
    try {
      await nextFrame();
      rects.push(...collectRedactionRects(document.body, matcher, viewport));
      await freshFrame(video, performance.now());
      raw = await grabFrame(video);
    } finally {
      showChrome();
    }
    if (!raw) return null;
    const size = { w: video.videoWidth, h: video.videoHeight };
    const boxes = toFrameRedactions(rects, viewport, size);
    const frame = await redactImage(raw, boxes, { mode: 'blur' });
    const widgetId = widgetIdOf(resolved.element) ?? widgetIdOf(target);
    return {
      frame,
      raw,
      boxes,
      step: {
        id: newId(),
        ...rectToImagePct(rect, viewport, size),
        tour: {
          anchor: resolved.anchor,
          ...(fallback ? { fallback } : {}),
          action,
          ...(value !== undefined ? { value } : {}),
        },
        frameIndex: -1,
        untagged: resolved.untagged,
        ...(suggestedId ? { suggestedId } : {}),
        ...(widgetId ? { widgetId } : {}),
        ...(board ? { board } : {}),
        ...(context ? { context } : {}),
      },
    };
  };

  const capture = (
    target: Element,
    action: GuidedLearningTourBinding['action'],
    value?: GuidedLearningTourBinding['value']
  ) => {
    const { gen } = seq.current;
    const n = seq.current.next++;
    const job = grab(target, action, value)
      .catch(() => null)
      .then((entry) => {
        if (seq.current.gen !== gen) return;
        done.current.set(n, entry);
        flush();
      });
    inflight.current.add(job);
    void job.finally(() => inflight.current.delete(job));
  };

  const typing = useRef<{
    field: HTMLInputElement | HTMLTextAreaElement;
    changed: boolean;
  } | null>(null);
  const commitTyping = () => {
    const pending = typing.current;
    typing.current = null;
    if (!pending?.changed || !pending.field.isConnected) return;
    const { field } = pending;
    capture(field, 'type', recordableValue(field, field.value, matcher));
  };

  const finish = async (): Promise<TourRecording> => {
    commitTyping();
    setStatus((s) => (s === 'recording' ? 'paused' : s));
    await Promise.all([...inflight.current]);
    const result = recording.current;
    reset();
    return result;
  };

  const lastPointerDown = useRef(-Infinity);
  const onPointerDown = useEffectEvent((e: PointerEvent) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    lastPointerDown.current = performance.now();
    const target = e.target;
    if (typing.current?.field !== typedFieldOf(target)) commitTyping();
    if (typedFieldOf(target) || target.closest('select')) return;
    const toggle = toggleOf(target);
    if (toggle) {
      capture(toggle.element, 'toggle', toggle.value);
      return;
    }
    const option = target.closest('[role="option"]');
    if (option && !option.closest('[data-tour-ignore]')) {
      const label = (option.textContent ?? '').trim();
      capture(
        option,
        'select',
        recordableValue(option, optionValueOf(option), matcher, label)
      );
      return;
    }
    capture(target, 'click');
  });
  const onClick = useEffectEvent((e: MouseEvent) => {
    if (e.detail !== 0 || !(e.target instanceof Element)) return;
    const fromPointer = performance.now() - lastPointerDown.current < 1000;
    const toggle = fromPointer ? null : toggleOf(e.target, true);
    if (toggle) {
      capture(toggle.element, 'toggle', toggle.value);
      return;
    }
    const opener = panelOpenerOf(e.target);
    if (opener) capture(opener, 'click');
  });
  const onChange = useEffectEvent((e: Event) => {
    const select = e.target;
    if (
      !(select instanceof HTMLSelectElement) ||
      select.closest('[data-tour-ignore]')
    )
      return;
    const label = select.selectedOptions[0]?.textContent?.trim() ?? '';
    capture(
      select,
      'select',
      recordableValue(select, select.value, matcher, label)
    );
  });
  const onFocusIn = useEffectEvent((e: FocusEvent) => {
    const field = typedFieldOf(e.target);
    if (field && typing.current?.field !== field) {
      commitTyping();
      typing.current = { field, changed: false };
    }
  });
  const onInput = useEffectEvent((e: Event) => {
    const field = typedFieldOf(e.target);
    if (!field) return;
    if (typing.current?.field !== field) {
      commitTyping();
      typing.current = { field, changed: true };
    } else typing.current.changed = true;
  });
  const onFocusOut = useEffectEvent((e: FocusEvent) => {
    if (typing.current && e.target === typing.current.field) commitTyping();
  });
  const onPointerMove = useEffectEvent((e: PointerEvent) => {
    if (e.target instanceof Element && !e.target.closest('[data-tour-ignore]'))
      hovered.current = e.target;
  });
  const markStep = () => {
    if (status !== 'recording' || !hovered.current) return;
    commitTyping();
    capture(hovered.current, 'observe');
  };
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.key === 'Enter' &&
      e.target instanceof HTMLInputElement &&
      typing.current?.field === e.target
    ) {
      commitTyping();
      typing.current = { field: e.target, changed: false };
      return;
    }
    if (!e.altKey || e.code !== 'KeyM') return;
    e.preventDefault();
    markStep();
  });

  useEffect(() => {
    if (status !== 'recording') return;
    const down = (e: PointerEvent) => onPointerDown(e);
    const move = (e: PointerEvent) => onPointerMove(e);
    const key = (e: KeyboardEvent) => onKeyDown(e);
    const click = (e: MouseEvent) => onClick(e);
    const change = (e: Event) => onChange(e);
    const focusIn = (e: FocusEvent) => onFocusIn(e);
    const input = (e: Event) => onInput(e);
    const focusOut = (e: FocusEvent) => onFocusOut(e);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('click', click, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('change', change, true);
    window.addEventListener('focusin', focusIn, true);
    window.addEventListener('input', input, true);
    window.addEventListener('focusout', focusOut, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('change', change, true);
      window.removeEventListener('focusin', focusIn, true);
      window.removeEventListener('input', input, true);
      window.removeEventListener('focusout', focusOut, true);
    };
  }, [status]);

  useEffect(() => {
    const stream = streamRef;
    const sequence = seq;
    return () => {
      sequence.current.gen++;
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return {
    status,
    error,
    stepCount,
    start,
    pause: () => setStatus((s) => (s === 'recording' ? 'paused' : s)),
    resume: () => void resume(),
    markStep,
    finish,
    discard: reset,
  };
}
