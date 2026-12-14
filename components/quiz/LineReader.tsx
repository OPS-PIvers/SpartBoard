import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripHorizontal, GripVertical, ScanLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tourAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

type Box = { top: number; left: number; width: number; height: number };

const MIN_BAND = 28;
const DEFAULT_BAND = 56;
const KEY_STEP = 12;

/** The part of `el` a student can see: clipped by every scrolling ancestor and the window. */
function visibleBox(el: HTMLElement): Box | null {
  const r = el.getBoundingClientRect();
  let top = r.top;
  let left = r.left;
  let right = r.right;
  let bottom = r.bottom;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const pr = p.getBoundingClientRect();
    top = Math.max(top, pr.top);
    left = Math.max(left, pr.left);
    right = Math.min(right, pr.right);
    bottom = Math.min(bottom, pr.bottom);
  }
  top = Math.max(top, 0);
  left = Math.max(left, 0);
  right = Math.min(right, window.innerWidth);
  bottom = Math.min(bottom, window.innerHeight);
  if (bottom - top < MIN_BAND || right - left < 40) return null;
  return { top, left, width: right - left, height: bottom - top };
}

export const LINE_READER_TARGET_ATTR = 'data-line-reader-target';

const targetOf = (host: HTMLElement | null): HTMLElement | null =>
  host?.querySelector<HTMLElement>(`[${LINE_READER_TARGET_ATTR}]`) ?? host;

const sameBox = (a: Box | null, b: Box | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height);

/** A reading band over a passage or PDF; everything else in it is shaded. Text scrolls under the band. */
export const LineReader: React.FC<{
  /** The stimulus; the band covers its `data-line-reader-target` body. */
  hostRef: React.RefObject<HTMLElement | null>;
}> = ({ hostRef }) => {
  const { t } = useTranslation();
  const [box, setBox] = useState<Box | null>(null);
  const [band, setBand] = useState({ top: 48, height: DEFAULT_BAND });
  const [drag, setDrag] = useState<{
    kind: 'move' | 'resize';
    y: number;
    top: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = targetOf(hostRef.current);
        const next = el ? visibleBox(el) : null;
        setBox((prev) => (sameBox(prev, next) ? prev : next));
      });
    };
    measure();
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    const target = targetOf(hostRef.current);
    if (target) ro?.observe(target);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      ro?.disconnect();
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [hostRef]);

  if (!box) return null;

  const height = Math.min(Math.max(band.height, MIN_BAND), box.height);
  const top = Math.min(Math.max(band.top, 0), box.height - height);
  const set = (nextTop: number, nextHeight: number) => {
    const h = Math.min(Math.max(nextHeight, MIN_BAND), box.height);
    setBand({ top: Math.min(Math.max(nextTop, 0), box.height - h), height: h });
  };

  const startDrag = (
    kind: 'move' | 'resize',
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ kind, y: e.clientY, top, height });
  };
  const onDragMove = (e: React.PointerEvent) => {
    const d = drag;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (d.kind === 'move') set(d.top + dy, d.height);
    else set(d.top, d.height + dy);
  };
  const endDrag = () => setDrag(null);
  const onKey = (kind: 'move' | 'resize') => (e: React.KeyboardEvent) => {
    const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    if (kind === 'move' && !e.shiftKey) set(top + dir * KEY_STEP, height);
    else set(top, height + dir * KEY_STEP);
  };

  const shade = 'absolute left-0 right-0 bg-slate-900/60 pointer-events-none';
  const handle =
    'pointer-events-auto absolute! shadow-md ring-2 ring-white touch-none [-webkit-tap-highlight-color:transparent]';

  // allow-popover: reading guide overlay, not an anchored panel
  return createPortal(
    <div
      data-testid="line-reader"
      className="fixed z-900 pointer-events-none"
      style={box}
    >
      <div className={`${shade} top-0`} style={{ height: top }} />
      <div
        className="absolute left-0 right-0 border-y-2 border-brand-blue-primary pointer-events-none"
        style={{ top, height }}
      >
        <IconButton
          {...tourAttr('student.quiz.line-reader-move')}
          icon={<GripVertical className="h-4 w-4" aria-hidden />}
          label={t('quizLineReader.move', 'Move guide bar')}
          variant="primary"
          size="sm"
          className={`${handle} right-1 top-1/2 h-8 w-8 -translate-y-1/2 cursor-grab active:cursor-grabbing`}
          onPointerDown={(e) => startDrag('move', e)}
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKey('move')}
        />
        <IconButton
          {...tourAttr('student.quiz.line-reader-resize')}
          icon={<GripHorizontal className="h-4 w-4" aria-hidden />}
          label={t('quizLineReader.resize', 'Resize guide bar')}
          variant="primary"
          size="sm"
          className={`${handle} left-1/2 -bottom-3 h-6 w-10 -translate-x-1/2 cursor-ns-resize`}
          onPointerDown={(e) => startDrag('resize', e)}
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKey('resize')}
        />
      </div>
      <div className={`${shade} bottom-0`} style={{ top: top + height }} />
    </div>,
    document.body
  );
};

/** Line reader on/off, in a stimulus's tool bar. */
export const LineReaderToggle: React.FC<{
  on: boolean;
  onChange: (on: boolean) => void;
  light: boolean;
}> = ({ on, onChange, light }) => {
  const { t } = useTranslation();
  return (
    <button
      {...tourAttr('student.quiz.line-reader')}
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`relative touch-target-expand inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 font-bold transition-colors [-webkit-tap-highlight-color:transparent] ${
        on
          ? 'bg-brand-blue-primary text-white'
          : light
            ? 'text-slate-600 hover:bg-slate-500/15'
            : 'text-slate-200 hover:bg-slate-500/25'
      }`}
    >
      <ScanLine className="h-3.5 w-3.5" aria-hidden />
      {t('quizLineReader.label', 'Guide bar')}
    </button>
  );
};
