import React, { useEffect, useRef, useState } from 'react';
import type { WidgetType } from '@/types';
import type {
  SketchFixture,
  SketchPoint,
} from '@/functions/src/shared/sketch/types';
import {
  CLICK_AT_MESSAGE,
  readClickAtResult,
  readFlagsAskedMessage,
  type AskedFlag,
  type FrameFlags,
  WINDOW_COLOR_MESSAGE,
  WINDOW_COLOR_READY,
  workingWidgetFrameSize,
  workingWidgetUrl,
} from './workingWidget/frameParams';
import { usePlaygroundHost } from './playgroundHost';
import type { LiveEdit } from './liveEdits';
import { LIVE_EDITS_MESSAGE } from './workingWidget/liveEditsPage';

export interface WorkingWidgetFrameProps {
  widgetType: WidgetType;
  fixture: SketchFixture;
  w: number;
  h: number;
  showChrome: boolean;
  showSettings: boolean;
  showToolbar?: boolean;
  view?: string;
  windowColor?: string;
  edits?: readonly LiveEdit[];
  interactive?: boolean;
  live?: boolean;
  onPressInside?: () => void;
  onSelect?: () => void;
  onEnteredChange?: (entered: boolean) => void;
  clicks?: readonly SketchPoint[];
  flags?: FrameFlags;
  onFlagsAsked?: (flags: AskedFlag[]) => void;
  testClick?: (SketchPoint & { n: number; enter?: boolean }) | null;
  onTestClick?: (clicked: boolean) => void;
  className?: string;
}

const sameOriginWindow = (w: Window | null | undefined): Window | null => {
  try {
    return w?.document ? w : null;
  } catch {
    return null;
  }
};

const scrollsInside = (e: WheelEvent): boolean => {
  const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
  const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
  for (
    let el = e.target instanceof Element ? e.target : null;
    el;
    el = el.parentElement
  ) {
    const style = el.ownerDocument.defaultView?.getComputedStyle(el);
    if (!style) break;
    const y = /(auto|scroll)/.test(style.overflowY);
    const x = /(auto|scroll)/.test(style.overflowX);
    if (y && dy < 0 && el.scrollTop > 0) return true;
    if (y && dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1)
      return true;
    if (x && dx < 0 && el.scrollLeft > 0) return true;
    if (x && dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
      return true;
  }
  return false;
};

const openDialog = (w: Window | null | undefined): boolean =>
  !!sameOriginWindow(w)?.document.querySelector('[aria-modal="true"]');

export const WorkingWidgetFrame = React.forwardRef<
  HTMLIFrameElement,
  WorkingWidgetFrameProps
>(function WorkingWidgetFrame(
  {
    widgetType,
    fixture,
    w,
    h,
    showChrome,
    showSettings,
    showToolbar = false,
    view,
    windowColor,
    edits,
    interactive = true,
    live = false,
    onPressInside,
    onSelect,
    onEnteredChange,
    clicks,
    flags,
    onFlagsAsked,
    testClick,
    onTestClick,
    className = '',
  },
  forwardedRef
) {
  const host = usePlaygroundHost();
  const rootRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [enteredState, setEnteredState] = useState(false);
  const [loads, setLoads] = useState(0);
  if (!interactive && enteredState) setEnteredState(false);
  const [enterN, setEnterN] = useState<number | undefined>(undefined);
  if (testClick?.enter && testClick.n !== enterN) {
    setEnterN(testClick.n);
    setEnteredState(true);
  }
  const entered = (live || enteredState) && interactive;
  const src = host.widgetSrc(
    workingWidgetUrl({
      widgetType,
      fixture,
      w,
      h,
      showChrome,
      showSettings,
      showToolbar,
      view: view ?? null,
      clicks,
      flags,
    })
  );
  const size = workingWidgetFrameSize({
    w,
    h,
    showChrome,
    showSettings,
    showToolbar,
  });

  const onEnteredChangeRef = useRef(onEnteredChange);
  const onTestClickRef = useRef(onTestClick);
  const onFlagsAskedRef = useRef(onFlagsAsked);
  const onPressInsideRef = useRef(onPressInside);
  React.useLayoutEffect(() => {
    onPressInsideRef.current = onPressInside;
    onEnteredChangeRef.current = onEnteredChange;
    onTestClickRef.current = onTestClick;
    onFlagsAskedRef.current = onFlagsAsked;
  });
  const [readySrc, setReadySrc] = useState<string | null>(null);
  const pageReady = readySrc === src;
  const sentClick = useRef<number | null>(null);
  const setEntered = (next: boolean) => {
    setEnteredState(next);
    onEnteredChangeRef.current?.(next);
  };

  useEffect(() => {
    if (!entered || live) return;
    iframeRef.current?.focus();
    const frameWindow = iframeRef.current?.contentWindow;
    const exit = () => {
      setEnteredState(false);
      onEnteredChangeRef.current?.(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (openDialog(frameWindow)) return;
      exit();
    };
    const onOutside = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) exit();
    };
    const ownWindow = sameOriginWindow(frameWindow);
    ownWindow?.addEventListener('keydown', onKey, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onOutside, true);
    return () => {
      ownWindow?.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onOutside, true);
    };
  }, [entered, live, loads]);

  useEffect(() => {
    if (!live) return;
    const iframe = iframeRef.current;
    const page = sameOriginWindow(iframe?.contentWindow);
    if (!iframe || !page) return;
    const onPress = () => onPressInsideRef.current?.();
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) && scrollsInside(e)) return;
      e.preventDefault();
      const box = iframe.getBoundingClientRect();
      const scale = iframe.offsetWidth ? box.width / iframe.offsetWidth : 1;
      iframe.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: box.left + e.clientX * scale,
          clientY: box.top + e.clientY * scale,
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaMode: e.deltaMode,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
        })
      );
    };
    page.addEventListener('pointerdown', onPress, true);
    page.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      page.removeEventListener('pointerdown', onPress, true);
      page.removeEventListener('wheel', onWheel);
    };
  }, [live, loads]);

  const testN = testClick?.n;
  const testX = testClick?.x;
  const testY = testClick?.y;
  const testEnter = testClick?.enter === true;
  useEffect(() => {
    const target = iframeRef.current?.contentWindow;
    const origin = host.widgetOrigin();
    const onMessage = (e: MessageEvent) => {
      if (e.source !== target || e.origin !== origin) return;
      if ((e.data as { type?: unknown } | null)?.type === WINDOW_COLOR_READY)
        setReadySrc(src);
      const result = readClickAtResult(e.data);
      if (!result || result.n !== testN) return;
      if (result.clicked) {
        setEnteredState(true);
        onEnteredChangeRef.current?.(true);
        iframeRef.current?.focus();
      }
      onTestClickRef.current?.(result.clicked);
    };
    window.addEventListener('message', onMessage);
    if (
      pageReady &&
      !testEnter &&
      testN !== undefined &&
      sentClick.current !== testN
    ) {
      sentClick.current = testN;
      target?.postMessage(
        { type: CLICK_AT_MESSAGE, n: testN, x: testX, y: testY },
        origin
      );
    }
    return () => window.removeEventListener('message', onMessage);
  }, [testN, testX, testY, testEnter, pageReady, host, src]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (
        e.source !== iframeRef.current?.contentWindow ||
        e.origin !== host.widgetOrigin()
      )
        return;
      const asked = readFlagsAskedMessage(e.data);
      if (asked) onFlagsAskedRef.current?.(asked);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [host]);

  useEffect(() => {
    const target = iframeRef.current?.contentWindow;
    const origin = host.widgetOrigin();
    const post = () =>
      target?.postMessage(
        { type: WINDOW_COLOR_MESSAGE, color: windowColor },
        origin
      );
    post();
    const onReady = (e: MessageEvent) => {
      if (
        e.source === target &&
        e.origin === origin &&
        (e.data as { type?: unknown } | null)?.type === WINDOW_COLOR_READY
      )
        post();
    };
    window.addEventListener('message', onReady);
    return () => window.removeEventListener('message', onReady);
  }, [windowColor, loads, host]);

  const editsJson = edits?.length ? JSON.stringify(edits) : '';
  const sentEdits = useRef(false);
  useEffect(() => {
    if (!editsJson && !sentEdits.current) return;
    sentEdits.current = true;
    const target = iframeRef.current?.contentWindow;
    const origin = host.widgetOrigin();
    const post = () =>
      target?.postMessage(
        {
          type: LIVE_EDITS_MESSAGE,
          edits: editsJson ? (JSON.parse(editsJson) as unknown) : [],
        },
        origin
      );
    post();
    const onReady = (e: MessageEvent) => {
      if (
        e.source === target &&
        e.origin === origin &&
        (e.data as { type?: unknown } | null)?.type === WINDOW_COLOR_READY
      )
        post();
    };
    window.addEventListener('message', onReady);
    return () => window.removeEventListener('message', onReady);
  }, [editsJson, loads, host]);

  const setIframe = (node: HTMLIFrameElement | null) => {
    iframeRef.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  };

  return (
    <div
      ref={rootRef}
      className={`relative ${className}`}
      style={{ width: size.w, height: size.h }}
      data-working-widget-frame={widgetType}
      data-entered={entered ? 'true' : 'false'}
    >
      <iframe
        ref={setIframe}
        src={src}
        title={`${widgetType} widget`}
        className="block border-0 bg-transparent"
        style={{
          width: size.w,
          height: size.h,
          pointerEvents: entered ? 'auto' : 'none',
        }}
        tabIndex={entered ? 0 : -1}
        onLoad={() => {
          setLoads((n) => n + 1);
          if (entered && !live) iframeRef.current?.focus();
        }}
      />
      {!entered && !live && (
        // no-tour-anchor: admin-only design tool; tours don't walk the Playground canvas
        <div
          className="absolute inset-0 cursor-default"
          data-working-widget-cover=""
          onClick={onSelect}
          onDoubleClick={() => {
            if (!interactive) return;
            setEntered(true);
            iframeRef.current?.focus();
          }}
        />
      )}
      {entered && !live && (
        <div
          className="pointer-events-none absolute inset-0 rounded-sm ring-2 ring-brand-blue-primary"
          aria-hidden="true"
        />
      )}
    </div>
  );
});
