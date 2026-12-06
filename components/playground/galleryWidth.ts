// The piece gallery's width: dragged wider or narrower, remembered, and split into as many columns as fit.
import { useState } from 'react';

export const GALLERY_PAD = 12;
export const GALLERY_GAP = 8;
const MIN_CELL = 96;
const MIN_W = 200;
const MAX_W = 640;
const DEFAULT_W = 248;
const KEY = 'spartboard.playground.galleryWidth';

const clampW = (w: number) => Math.round(Math.min(MAX_W, Math.max(MIN_W, w)));

/** Columns and tile width for a gallery `width` px wide. */
export const galleryColumns = (width: number) => {
  const inner = width - GALLERY_PAD * 2;
  const cols = Math.max(
    2,
    Math.floor((inner + GALLERY_GAP) / (MIN_CELL + GALLERY_GAP))
  );
  return { cols, cellW: (inner - (cols - 1) * GALLERY_GAP) / cols };
};

const readSaved = (): number => {
  try {
    const n = Number(window.localStorage.getItem(KEY));
    return n ? clampW(n) : DEFAULT_W;
  } catch {
    return DEFAULT_W;
  }
};

const save = (w: number) => {
  try {
    window.localStorage.setItem(KEY, String(w));
  } catch {
    // Private browsing: the width just isn't remembered.
  }
};

export function useGalleryWidth() {
  const [width, setWidth] = useState(readSaved);
  const set = (w: number) => {
    const next = clampW(w);
    setWidth(next);
    save(next);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = width;
    const move = (ev: PointerEvent) => setWidth(clampW(w0 + ev.clientX - x0));
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      save(clampW(w0 + ev.clientX - x0));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16;
    if (e.key === 'ArrowLeft') set(width - step);
    else if (e.key === 'ArrowRight') set(width + step);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    width,
    min: MIN_W,
    max: MAX_W,
    ...galleryColumns(width),
    onPointerDown,
    onKeyDown,
    reset: () => set(DEFAULT_W),
  };
}
