import { RefObject, useEffect } from 'react';

type ScrollAxis = 'x' | 'y';
type DragState = 'idle' | 'undecided' | 'scrolling' | 'passthrough';

interface UseDragScrollOptions {
  disabled?: boolean;
  minDistance?: number;
}

export function useDragScroll(
  ref: RefObject<HTMLElement | null>,
  axis: ScrollAxis = 'x',
  options: UseDragScrollOptions = {}
) {
  const { disabled = false, minDistance = 8 } = options;

  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;

    let state: DragState = 'idle';
    let startX = 0;
    let startY = 0;
    let startScrollLeft = 0;
    let startScrollTop = 0;
    let activePointerId: number | null = null;

    const resetGesture = () => {
      state = 'idle';
      activePointerId = null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (activePointerId !== null) return;

      state = 'undecided';
      startX = e.clientX;
      startY = e.clientY;
      startScrollLeft = el.scrollLeft;
      startScrollTop = el.scrollTop;
      activePointerId = e.pointerId;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (state === 'idle' || state === 'passthrough') return;
      if (e.pointerId !== activePointerId) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      if (state === 'undecided') {
        if (Math.sqrt(dx * dx + dy * dy) < minDistance) return;

        const primaryDelta = axis === 'x' ? adx : ady;
        const secondaryDelta = axis === 'x' ? ady : adx;

        if (primaryDelta >= secondaryDelta) {
          state = 'scrolling';
          try {
            el.setPointerCapture(e.pointerId);
          } catch (_err) {
            // Capture may fail on some browsers — scroll still works without it.
            // The window-level pointerup/pointercancel listeners below ensure
            // gesture state is reset even when capture is unavailable.
          }
        } else {
          state = 'passthrough';
          return;
        }
      }

      if (state === 'scrolling') {
        e.stopPropagation();
        e.preventDefault();

        if (axis === 'x') {
          el.scrollLeft = startScrollLeft - dx;
        } else {
          el.scrollTop = startScrollTop - dy;
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== activePointerId) return;
      if (state === 'scrolling') {
        try {
          el.releasePointerCapture(e.pointerId);
        } catch (_err) {
          // Ignore — pointer may already be released
        }
      }
      resetGesture();
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove, { passive: false });
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [ref, axis, disabled, minDistance]);
}
