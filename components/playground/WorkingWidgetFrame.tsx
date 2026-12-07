// A working widget inside a Playground Frame: an isolated same-origin iframe (UI_PLAYGROUND.md D24 to D27).

import React, { useEffect, useRef, useState } from 'react';
import type { WidgetType } from '@/types';
import type { SketchFixture, SketchPoint } from '@/types/sketch';
import {
  CLICK_AT_MESSAGE,
  readClickAtResult,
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
  /** The widget window's size in design pixels. */
  w: number;
  h: number;
  showChrome: boolean;
  showSettings: boolean;
  /** The widget starts selected, with its floating toolbars. */
  showToolbar?: boolean;
  /** A view from widgetViews.ts; absent is the widget itself. */
  view?: string;
  /** Hex colour for the widget window's surface; undefined keeps its own. */
  windowColor?: string;
  /** An edited Frame's changes, made on the live widget as it runs. */
  edits?: readonly LiveEdit[];
  /** False keeps the widget a picture: double-click does nothing. */
  interactive?: boolean;
  /** Single click (D27). */
  onSelect?: () => void;
  /** Fires when double-click enters the widget and when Esc or an outside click steps out. */
  onEnteredChange?: (entered: boolean) => void;
  /** Page points clicked in order once the widget loads. */
  clicks?: readonly SketchPoint[];
  /** A click to make on the live widget; a new `n` sends another. With `enter`, it only enters the widget. */
  testClick?: (SketchPoint & { n: number; enter?: boolean }) | null;
  /** Whether anything responded to the test click; when it did, the widget is entered. */
  onTestClick?: (clicked: boolean) => void;
  className?: string;
}

/** The widget page's window when this page may read it, else null. */
const sameOriginWindow = (w: Window | null | undefined): Window | null => {
  try {
    return w?.document ? w : null;
  } catch {
    return null;
  }
};

const openDialog = (w: Window | null | undefined): boolean =>
  !!sameOriginWindow(w)?.document.querySelector('[aria-modal="true"]');

/**
 * The iframe keeps pointer events off until double-click enters it.
 * The forwarded ref is the iframe, so Unpack can read `contentDocument`.
 */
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
    onSelect,
    onEnteredChange,
    clicks,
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
  // Bumps on every page load, so the Esc listener follows a reloaded page.
  const [loads, setLoads] = useState(0);
  if (!interactive && enteredState) setEnteredState(false);
  const [enterN, setEnterN] = useState<number | undefined>(undefined);
  if (testClick?.enter && testClick.n !== enterN) {
    setEnterN(testClick.n);
    setEnteredState(true);
  }
  const entered = enteredState && interactive;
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
  React.useLayoutEffect(() => {
    onEnteredChangeRef.current = onEnteredChange;
    onTestClickRef.current = onTestClick;
  });
  // The page asks for its colour once its script runs, which also means it can take a test click.
  const [readySrc, setReadySrc] = useState<string | null>(null);
  const pageReady = readySrc === src;
  const sentClick = useRef<number | null>(null);
  const setEntered = (next: boolean) => {
    setEnteredState(next);
    onEnteredChangeRef.current?.(next);
  };

  // Esc inside the widget or a press anywhere outside the Frame steps out.
  useEffect(() => {
    if (!entered) return;
    iframeRef.current?.focus();
    const frameWindow = iframeRef.current?.contentWindow;
    const exit = () => {
      setEnteredState(false);
      onEnteredChangeRef.current?.(false);
    };
    // Esc closes a widget's own open dialog first; the next Esc steps out.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (openDialog(frameWindow)) return;
      exit();
    };
    const onOutside = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) exit();
    };
    // A widget page on another origin (the canvas in a Claude chat) keeps its keys; an outside click still steps out.
    const ownWindow = sameOriginWindow(frameWindow);
    ownWindow?.addEventListener('keydown', onKey, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onOutside, true);
    return () => {
      ownWindow?.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onOutside, true);
    };
  }, [entered, loads]);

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
    // Each test click goes once, however often the host re-renders.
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

  // The window colour goes in by message so a new colour doesn't reload the widget.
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

  // Edits go in by message too, so the page keeps them on the widget as it changes.
  const editsJson = edits?.length ? JSON.stringify(edits) : '';
  const sentEdits = useRef(false);
  useEffect(() => {
    // Once edits went in, an empty list goes too, so the page takes them off.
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
          if (entered) iframeRef.current?.focus();
        }}
      />
      {!entered && (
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
      {entered && (
        <div
          className="pointer-events-none absolute inset-0 rounded-sm ring-2 ring-brand-blue-primary"
          aria-hidden="true"
        />
      )}
    </div>
  );
});
