// The selected widget's own components, read from a fresh copy of the real widget, each added on click or dragged onto a Frame.
import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { tokenHex } from '@/config/playgroundTokens';
import { Button } from '@/components/common/Button';
import type { SketchFrame } from '@/types/sketch';
import { logError } from '@/utils/logError';
import { pieceStyleProps } from '@/utils/pieceStyle';
import { WorkingWidgetFrame } from './WorkingWidgetFrame';
import { ComponentPreview } from './MyComponentsGallery';
import { COMPONENT_DRAG_TYPE } from './savedComponents';
import { widgetWindowSize } from './sketchOps';
import { findWidgetRoot, sceneReady, unpackFrame } from './unpackFrame';
import {
  cachedWidgetParts,
  rememberWidgetParts,
  widgetParts,
  widgetPartsKey,
  type WidgetPart,
  type WidgetRead,
} from './widgetParts';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { GALLERY_GAP } from './galleryWidth';

const PAD = 16;
// A long part this much wider than tall gets the whole row, so it is not drawn too small to see.
const WIDE = 3;
const TILE_H = 88;
const LOAD_LIMIT_MS = 30_000;
const QUIET_MS = 800;
const QUIET_LIMIT_MS = 4_000;
const SPINNER_LIMIT_MS = 10_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves once the page has stopped changing for a moment, or after a limit for pages that never do. */
const settled = (doc: Document): Promise<void> =>
  new Promise((resolve) => {
    const View = doc.defaultView;
    if (!View) return resolve();
    let timer = setTimeout(done, QUIET_MS);
    const limit = setTimeout(done, QUIET_LIMIT_MS);
    const watch = new View.MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(done, QUIET_MS);
    });
    watch.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    function done() {
      clearTimeout(timer);
      clearTimeout(limit);
      watch.disconnect();
      resolve();
    }
  });

const hashKey = (key: string): string => {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

type Read = { key: string; parts: WidgetRead } | { key: string; failed: true };
type Show = 'components' | 'pieces';
const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: 'components', label: 'Components' },
  { value: 'pieces', label: 'Elements' },
];

const PartTile: React.FC<{
  part: WidgetPart;
  disabled: boolean;
  cellW: number;
  fullW: number;
  onAdd: (p: WidgetPart) => void;
}> = ({ part, disabled, cellW, fullW, onAdd }) => {
  const add = () => {
    if (!disabled) onAdd(part);
  };
  const wide = part.w / part.h >= WIDE && part.w > cellW * 2;
  const tileW = wide ? fullW : cellW;
  const backdrop = pieceStyleProps(
    part.backdrop ? { bg: part.backdrop } : undefined
  );
  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      style={wide ? { gridColumn: '1 / -1' } : undefined}
    >
      {/* A div, not a button: the preview holds real buttons, which can't nest in one. */}
      <div
        {...tourFieldAttr('playground.add-widget-part', 'playground', part.id)}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={part.name}
        title={part.name}
        draggable={!disabled}
        onDragStart={(e) => {
          e.dataTransfer.setData(COMPONENT_DRAG_TYPE, part.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={add}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
            e.preventDefault();
            add();
          }
        }}
        className={`flex cursor-grab items-center justify-center overflow-hidden rounded-lg p-2 ${backdrop.className || 'bg-slate-50'} outline-hidden ring-1 ring-slate-200 transition-colors hover:ring-2 hover:ring-brand-blue-primary focus-visible:ring-2 focus-visible:ring-brand-blue-primary active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-40`}
        style={{ ...backdrop.style, height: TILE_H }}
      >
        <ComponentPreview
          component={part}
          maxW={tileW - PAD}
          maxH={TILE_H - PAD}
        />
      </div>
      <span className="line-clamp-2 min-w-0 text-xs font-medium leading-tight text-slate-600 [overflow-wrap:anywhere]">
        {part.name}
      </span>
    </div>
  );
};

export const WidgetPartsGallery: React.FC<{
  frame: SketchFrame;
  canAdd: boolean;
  cols: number;
  cellW: number;
  /** The panel's content width, for parts that take a whole row. */
  width: number;
  onAdd: (p: WidgetPart) => void;
}> = ({ frame, canAdd, cols, cellW, width, onAdd }) => {
  const key = widgetPartsKey(frame) ?? '';
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [show, setShow] = useState<Show>('components');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const cached = cachedWidgetParts(key);
  const shown: Read | null = cached
    ? { key, parts: cached }
    : read?.key === key
      ? read
      : null;

  const readWidget = useEffectEvent(async (isStopped: () => boolean) => {
    const start = Date.now();
    let doc: Document | null;
    for (;;) {
      if (isStopped()) return;
      doc = iframeRef.current?.contentDocument ?? null;
      // A spinner means the widget's sample data is still arriving.
      if (
        doc &&
        findWidgetRoot(doc) &&
        sceneReady(doc) &&
        (!doc.querySelector('.animate-spin') ||
          Date.now() - start > SPINNER_LIMIT_MS)
      )
        break;
      if (Date.now() - start > LOAD_LIMIT_MS)
        throw new Error('The widget did not load');
      await wait(250);
    }
    await settled(doc);
    if (isStopped()) return;
    const out = await unpackFrame(frame, doc);
    if (isStopped()) return;
    const page = doc.documentElement;
    const size = { w: page.clientWidth, h: page.clientHeight };
    const id = hashKey(key);
    const parts: WidgetRead = {
      components: widgetParts(out.pieces, size, `wp-${id}`, key),
      pieces: widgetParts(out.pieces, size, `wpp-${id}`, key, true),
    };
    rememberWidgetParts(key, parts);
    setRead({ key, parts });
  });

  useEffect(() => {
    if (!key || cachedWidgetParts(key)) return;
    let stopped = false;
    readWidget(() => stopped).catch((err: unknown) => {
      if (stopped) return;
      logError('playground.widgetParts', err);
      setRead({ key, failed: true });
    });
    return () => {
      stopped = true;
    };
  }, [key, attempt]);

  const widget = frame.content.kind === 'widget' ? frame.content : null;
  const win = widgetWindowSize(frame);
  const reading = !shown && widget;

  return (
    <div className="flex flex-col gap-3" data-testid="widget-parts">
      <SegmentedControl
        value={show}
        onChange={setShow}
        options={SHOW_OPTIONS}
        role="radiogroup"
        ariaLabel="Show"
        fullWidth
        anchor={tourAttr('playground.widget-parts-show')}
      />
      {reading && (
        <div
          aria-hidden
          inert
          data-sketch-picture="exclude"
          className="pointer-events-none fixed left-[-20000px] top-0 opacity-0"
        >
          <WorkingWidgetFrame
            // A new widget gets a new page, so the last one is never read for it.
            key={key}
            ref={iframeRef}
            widgetType={widget.widgetType}
            fixture={widget.fixture}
            w={win.w}
            h={win.h}
            showChrome={frame.showChrome}
            showSettings={frame.showSettings}
            showToolbar={widget.toolbar === true}
            view={widget.view}
            clicks={widget.clicks}
            flags={widget.flags}
            interactive={false}
            windowColor={tokenHex(frame.fill)}
          />
        </div>
      )}
      {!shown ? (
        <p role="status" className="py-6 text-center text-sm text-slate-500">
          Loading components
        </p>
      ) : 'failed' in shown ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <p role="alert" className="text-sm text-red-700">
            Couldn&apos;t load this widget&apos;s components.
          </p>
          <Button
            {...tourAttr('playground.widget-parts-retry')}
            type="button"
            variant="outline"
            textCase="sentence"
            size="sm"
            onClick={() => {
              setRead(null);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
        </div>
      ) : shown.parts[show].length === 0 ? (
        <p className="py-6 text-center text-sm font-semibold text-slate-700">
          {show === 'pieces' ? 'No elements found' : 'No components found'}
        </p>
      ) : (
        <div
          className="grid gap-y-3"
          style={{
            columnGap: GALLERY_GAP,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          }}
        >
          {shown.parts[show].map((p) => (
            <PartTile
              key={p.id}
              part={p}
              disabled={!canAdd}
              cellW={cellW}
              fullW={width}
              onAdd={onAdd}
            />
          ))}
        </div>
      )}
    </div>
  );
};
