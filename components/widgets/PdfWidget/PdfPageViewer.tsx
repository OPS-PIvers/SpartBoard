import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
} from 'pdfjs-dist';
import type { PdfPageStroke, Point } from '@/types';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { driveMediaUrl } from '@/utils/quizStimuli';
import { tourAttr } from '@/config/tourAnchors';
import { useWidgetPageAnnotation } from '@/components/common/widgetPageAnnotation';
import {
  driveFileIdFromUrl,
  paintStroke,
  paintStrokes,
  toPageStroke,
} from './pdfStrokes';
import { Spinner } from '@/components/common/Spinner';

/** Zoom steps relative to fitting the page to the widget width. */
const PDF_ZOOM_STEPS = [1, 1.25, 1.5, 2, 3] as const;
const PAGE_GAP_PX = 8;
const SIDE_PAD_PX = 8;
const CORNER_GRIP_INSET_PX = 28;
/** Keeps one page canvas under the browser's canvas size limits. */
const MAX_CANVAS_SIDE = 4096;
const MAX_CANVAS_AREA = 16_000_000;

type PdfSource = ArrayBuffer;

async function loadPdfBytes(
  url: string,
  download: ((fileId: string) => Promise<Blob>) | null
): Promise<PdfSource> {
  const fileId = driveFileIdFromUrl(url);
  if (fileId) {
    if (download) {
      try {
        return await (await download(fileId)).arrayBuffer();
      } catch {
        // A file shared with the teacher but not owned can still be link-readable.
      }
    }
    const media = driveMediaUrl(fileId);
    if (!media) throw new Error('No Drive access');
    const res = await fetch(media);
    if (!res.ok) throw new Error(`PDF fetch failed (${res.status})`);
    return res.arrayBuffer();
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`PDF fetch failed (${res.status})`);
  return res.arrayBuffer();
}

/** Device pixels per CSS pixel for a page canvas, capped to the canvas limits. */
function canvasScale(cssW: number, cssH: number): number {
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  let s = dpr;
  if (cssW * s > MAX_CANVAS_SIDE) s = MAX_CANVAS_SIDE / cssW;
  if (cssH * s > MAX_CANVAS_SIDE) s = MAX_CANVAS_SIDE / cssH;
  if (cssW * cssH * s * s > MAX_CANVAS_AREA) {
    s = Math.sqrt(MAX_CANVAS_AREA / (cssW * cssH));
  }
  return Math.max(s, 0.25);
}

interface PageProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  cssWidth: number;
  cssHeight: number;
  scrollRoot: HTMLDivElement | null;
  strokes: PdfPageStroke[];
  drawing: { color: string; width: number } | null;
  /** Returns false when the stroke was not saved. */
  onStroke: (pageNumber: number, points: Point[], cssWidth: number) => boolean;
}

const PdfPage: React.FC<PageProps> = ({
  doc,
  pageNumber,
  cssWidth,
  cssHeight,
  scrollRoot,
  strokes,
  drawing,
  onStroke,
}) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const livePoints = useRef<Point[] | null>(null);
  const activePointer = useRef<number | null>(null);
  const strokesRef = useRef(strokes);
  useLayoutEffect(() => {
    strokesRef.current = strokes;
  });

  useEffect(() => {
    const el = boxRef.current;
    if (!el || !scrollRoot || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => setVisible(entries.some((e) => e.isIntersecting)),
      { root: scrollRoot, rootMargin: '100% 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [scrollRoot]);

  const scale = canvasScale(cssWidth, cssHeight);
  const pxW = Math.max(1, Math.round(cssWidth * scale));
  const pxH = Math.max(1, Math.round(cssHeight * scale));

  // Paint the page itself; waits for the size to settle so a resize drag doesn't re-render every frame.
  useEffect(() => {
    if (!visible || cssWidth <= 0) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const page = await doc.getPage(pageNumber);
          const canvas = pdfCanvasRef.current;
          if (cancelled || !canvas) return;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: pxW / base.width });
          const off = document.createElement('canvas');
          off.width = pxW;
          off.height = pxH;
          const offCtx = off.getContext('2d');
          if (!offCtx) return;
          offCtx.fillStyle = '#fff';
          offCtx.fillRect(0, 0, pxW, pxH);
          task = page.render({ canvasContext: offCtx, canvas: off, viewport });
          await task.promise;
          if (cancelled) return;
          canvas.width = pxW;
          canvas.height = pxH;
          canvas.getContext('2d')?.drawImage(off, 0, 0);
          off.width = 0;
          off.height = 0;
          page.cleanup();
        } catch {
          // A cancelled render rejects; the next size or visibility change paints again.
        }
      })();
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
    };
  }, [doc, pageNumber, visible, pxW, pxH, cssWidth]);

  // Off-screen pages give back their canvas memory and repaint when they return.
  useEffect(() => {
    if (visible) return;
    for (const c of [pdfCanvasRef.current, inkCanvasRef.current]) {
      if (c) {
        c.width = 0;
        c.height = 0;
      }
    }
  }, [visible]);

  // Paint the saved drawing at the current size.
  useEffect(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas || !visible) return;
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    if (ctx) paintStrokes(ctx, strokes, pxW);
  }, [strokes, visible, pxW, pxH]);

  const localPoint = (e: React.PointerEvent): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    // The box can be CSS-transformed by board zoom; map back to layout pixels.
    const sx = rect.width > 0 ? cssWidth / rect.width : 1;
    const sy = rect.height > 0 ? cssHeight / rect.height : 1;
    return {
      x: (e.clientX - rect.left) * sx,
      y: (e.clientY - rect.top) * sy,
    };
  };

  const drawSegment = (from: Point, to: Point) => {
    const ctx = inkCanvasRef.current?.getContext('2d');
    if (!ctx || !drawing) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    paintStroke(
      ctx,
      {
        color: drawing.color,
        width: drawing.width / cssWidth,
        points: [
          { x: from.x / cssWidth, y: from.y / cssWidth },
          { x: to.x / cssWidth, y: to.y / cssWidth },
        ],
      },
      pxW
    );
  };

  const finish = (e: React.PointerEvent) => {
    const pts = livePoints.current;
    if (!pts || e.pointerId !== activePointer.current) return;
    livePoints.current = null;
    activePointer.current = null;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Capture was never taken.
    }
    const saved =
      e.type !== 'pointercancel' && onStroke(pageNumber, pts, cssWidth);
    if (!saved) {
      const ctx = inkCanvasRef.current?.getContext('2d');
      if (ctx) paintStrokes(ctx, strokesRef.current, pxW);
    }
  };

  return (
    <div
      ref={boxRef}
      data-pdf-page={pageNumber}
      className="relative bg-white shadow-sm mx-auto shrink-0"
      style={{ width: cssWidth, height: cssHeight }}
    >
      <canvas
        ref={pdfCanvasRef}
        aria-hidden
        className="absolute inset-0 w-full h-full"
      />
      <canvas
        ref={inkCanvasRef}
        aria-hidden
        className="absolute inset-0 w-full h-full"
        style={{
          pointerEvents: drawing ? 'auto' : 'none',
          touchAction: drawing ? 'none' : undefined,
          cursor: drawing ? 'crosshair' : undefined,
        }}
        onPointerDown={(e) => {
          if (!drawing || e.button > 0 || livePoints.current) return;
          e.stopPropagation();
          e.preventDefault();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Drawing still works without capture.
          }
          const p = localPoint(e);
          activePointer.current = e.pointerId;
          livePoints.current = [p];
          drawSegment(p, p);
        }}
        onPointerMove={(e) => {
          const pts = livePoints.current;
          if (!pts || e.pointerId !== activePointer.current) return;
          e.stopPropagation();
          const p = localPoint(e);
          drawSegment(pts[pts.length - 1], p);
          pts.push(p);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
    </div>
  );
};

export interface PdfPageViewerProps {
  url: string;
  title: string;
  widgetId: string;
  widgetType: string;
  strokes: PdfPageStroke[];
  /** Returns false when the stroke was refused. */
  onAddStroke: (stroke: PdfPageStroke) => boolean;
  onUndo: () => void;
  onClearAll: () => void;
  onLoadFailed: () => void;
  /** Header content before the page controls (Library button and file name). */
  leading: React.ReactNode;
}

const iconSize = {
  width: 'min(14px, 3.5cqmin)',
  height: 'min(14px, 3.5cqmin)',
};

export const PdfPageViewer: React.FC<PdfPageViewerProps> = ({
  url,
  title,
  widgetId,
  widgetType,
  strokes,
  onAddStroke,
  onUndo,
  onClearAll,
  onLoadFailed,
  leading,
}) => {
  const { driveService } = useGoogleDrive();
  const annotation = useWidgetPageAnnotation();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageSizes, setPageSizes] = useState<{ w: number; h: number }[]>([]);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [fitWidth, setFitWidth] = useState(0);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const download = useMemo(
    () => (driveService ? (id: string) => driveService.downloadFile(id) : null),
    [driveService]
  );
  const downloadRef = useRef(download);
  const failedRef = useRef(onLoadFailed);
  useLayoutEffect(() => {
    downloadRef.current = download;
    failedRef.current = onLoadFailed;
  });

  // Load the file once per URL; a token refresh must not reload it.
  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | null = null;
    void (async () => {
      try {
        const bytes = await loadPdfBytes(url, downloadRef.current);
        const pdfjs = await import('pdfjs-dist');
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
        task = pdfjs.getDocument({ data: bytes, wasmUrl: '/pdfjs-wasm/' });
        const loaded = await task.promise;
        const sizes: { w: number; h: number }[] = [];
        for (let n = 1; n <= loaded.numPages && !cancelled; n++) {
          const page = await loaded.getPage(n);
          const vp = page.getViewport({ scale: 1 });
          sizes.push({ w: vp.width, h: vp.height });
        }
        // The cleanup may have run before the task existed, so destroy it here too.
        if (cancelled) {
          void task.destroy();
          return;
        }
        setPageSizes(sizes);
        setDoc(loaded);
        setCurrentPage(1);
      } catch (err) {
        if (cancelled) return;
        console.warn(
          'PDF page view unavailable, using the browser viewer',
          err
        );
        failedRef.current();
      }
    })();
    return () => {
      cancelled = true;
      setDoc(null);
      void task?.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!scrollEl) return;
    const measure = () => setFitWidth(scrollEl.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(scrollEl);
    return () => ro.disconnect();
  }, [scrollEl]);

  const zoom = PDF_ZOOM_STEPS[zoomIndex];
  const pageBoxes = useMemo(() => {
    const base = Math.max(fitWidth - SIDE_PAD_PX * 2, 0);
    const boxes: { top: number; w: number; h: number }[] = [];
    for (const s of pageSizes) {
      const prev = boxes[boxes.length - 1];
      const w = Math.floor(base * zoom);
      boxes.push({
        top: prev ? prev.top + prev.h + PAGE_GAP_PX : PAGE_GAP_PX,
        w,
        h: Math.round((w * s.h) / s.w),
      });
    }
    return boxes;
  }, [pageSizes, fitWidth, zoom]);

  const pageAt = useCallback(
    (scrollTop: number, viewH: number) => {
      const mid = scrollTop + viewH / 3;
      let page = 1;
      for (let i = 0; i < pageBoxes.length; i++) {
        if (pageBoxes[i].top <= mid) page = i + 1;
        else break;
      }
      return page;
    },
    [pageBoxes]
  );

  const goToPage = (n: number) => {
    const box = pageBoxes[n - 1];
    if (!scrollEl || !box) return;
    scrollEl.scrollTo({ top: box.top - PAGE_GAP_PX });
    setCurrentPage(n);
  };

  const changeZoom = (next: number) => {
    if (next < 0 || next >= PDF_ZOOM_STEPS.length || !scrollEl) return;
    // Keep the same spot of the document at the top after the zoom.
    const ratio =
      scrollEl.scrollHeight > 0
        ? scrollEl.scrollTop / scrollEl.scrollHeight
        : 0;
    const leftRatio =
      scrollEl.scrollWidth > 0 ? scrollEl.scrollLeft / scrollEl.scrollWidth : 0;
    setZoomIndex(next);
    requestAnimationFrame(() => {
      scrollEl.scrollTop = ratio * scrollEl.scrollHeight;
      scrollEl.scrollLeft = leftRatio * scrollEl.scrollWidth;
    });
  };

  const strokesByPage = useMemo(() => {
    const map = new Map<number, PdfPageStroke[]>();
    for (const s of strokes) {
      const list = map.get(s.page);
      if (list) list.push(s);
      else map.set(s.page, [s]);
    }
    return map;
  }, [strokes]);

  // While loaded, the window's Annotate tool draws on the pages instead of the window.
  const hostRef = useRef({ onUndo, onClearAll });
  useLayoutEffect(() => {
    hostRef.current = { onUndo, onClearAll };
  });
  const setHost = annotation?.setHost;
  const ready = doc !== null;
  useLayoutEffect(() => {
    if (!setHost || !ready) return;
    setHost({
      undo: () => hostRef.current.onUndo(),
      clearAll: () => hostRef.current.onClearAll(),
    });
    return () => setHost(null);
  }, [setHost, ready]);

  const isAnnotating = annotation?.isAnnotating ?? false;
  const penColor = annotation?.color;
  const penWidth = annotation?.width;
  const drawing = useMemo(
    () =>
      isAnnotating && penColor !== undefined && penWidth !== undefined
        ? { color: penColor, width: penWidth }
        : null,
    [isAnnotating, penColor, penWidth]
  );

  const handleStroke = useCallback(
    (pageNumber: number, points: Point[], cssWidth: number) => {
      if (!drawing) return false;
      const stroke = toPageStroke(
        pageNumber,
        drawing.color,
        drawing.width,
        points,
        cssWidth
      );
      return stroke ? onAddStroke(stroke) : false;
    },
    [drawing, onAddStroke]
  );

  const pageCount = pageSizes.length;
  const btn =
    'text-slate-500 hover:text-slate-800 hover:bg-slate-200 disabled:opacity-30 disabled:hover:bg-transparent rounded-md transition-colors shrink-0 flex items-center touch-target-expand';
  const btnStyle = { padding: 'min(4px, 1cqmin)' };
  const labelStyle = {
    fontSize: 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
  };

  return (
    <div className="w-full h-full flex flex-col">
      <div
        className="shrink-0 bg-slate-50 border-b border-slate-200 flex items-center"
        style={{
          gap: 'min(8px, 2cqmin)',
          // The right inset keeps Zoom in clear of the window's corner resize grip.
          padding: `min(6px, 1.5cqmin) ${CORNER_GRIP_INSET_PX}px min(6px, 1.5cqmin) min(10px, 2.5cqmin)`,
        }}
      >
        {leading}
        {pageCount > 0 && (
          <div
            className="flex items-center shrink-0"
            style={{ gap: 'min(4px, 1cqmin)' }}
          >
            <button
              type="button"
              className={btn}
              style={btnStyle}
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              title="Previous page"
              {...tourAttr('pdf.page-prev', widgetId, widgetType)}
            >
              <ChevronLeft style={iconSize} />
            </button>
            <span
              className="text-slate-600 font-bold tabular-nums whitespace-nowrap"
              style={labelStyle}
              aria-label={`Page ${currentPage} of ${pageCount}`}
            >
              {currentPage} / {pageCount}
            </span>
            <button
              type="button"
              className={btn}
              style={btnStyle}
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= pageCount}
              aria-label="Next page"
              title="Next page"
              {...tourAttr('pdf.page-next', widgetId, widgetType)}
            >
              <ChevronRight style={iconSize} />
            </button>
            <div
              className="bg-slate-300"
              style={{
                width: '1px',
                height: 'min(16px, 4cqmin)',
                margin: '0 min(4px, 1cqmin)',
              }}
            />
            <button
              type="button"
              className={btn}
              style={btnStyle}
              onClick={() => changeZoom(zoomIndex - 1)}
              disabled={zoomIndex === 0}
              aria-label="Zoom out"
              title="Zoom out"
              {...tourAttr('pdf.zoom-out', widgetId, widgetType)}
            >
              <Minus style={iconSize} />
            </button>
            <span
              className="text-slate-600 font-bold tabular-nums whitespace-nowrap text-center"
              style={{ ...labelStyle, minWidth: 'min(36px, 9cqmin)' }}
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className={btn}
              style={btnStyle}
              onClick={() => changeZoom(zoomIndex + 1)}
              disabled={zoomIndex === PDF_ZOOM_STEPS.length - 1}
              aria-label="Zoom in"
              title="Zoom in"
              {...tourAttr('pdf.zoom-in', widgetId, widgetType)}
            >
              <Plus style={iconSize} />
            </button>
          </div>
        )}
      </div>

      <div
        ref={setScrollEl}
        role="document"
        aria-label={title}
        className="flex-1 min-h-0 w-full overflow-auto bg-slate-200"
        onScroll={(e) => {
          const el = e.currentTarget;
          const page = pageAt(el.scrollTop, el.clientHeight);
          if (page !== currentPage) setCurrentPage(page);
        }}
      >
        {!doc ? (
          <div className="w-full h-full flex items-center justify-center text-slate-400">
            <Spinner
              size="ml"
              label="Loading PDF"
              style={{
                width: 'min(28px, 7cqmin)',
                height: 'min(28px, 7cqmin)',
              }}
            />
          </div>
        ) : (
          <div
            className="flex flex-col"
            style={{
              gap: PAGE_GAP_PX,
              padding: `${PAGE_GAP_PX}px ${SIDE_PAD_PX}px`,
              width: 'max-content',
              minWidth: '100%',
            }}
          >
            {pageBoxes.map((box, i) => (
              <PdfPage
                key={i + 1}
                doc={doc}
                pageNumber={i + 1}
                cssWidth={box.w}
                cssHeight={box.h}
                scrollRoot={scrollEl}
                strokes={strokesByPage.get(i + 1) ?? EMPTY}
                drawing={drawing}
                onStroke={handleStroke}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const EMPTY: PdfPageStroke[] = [];
