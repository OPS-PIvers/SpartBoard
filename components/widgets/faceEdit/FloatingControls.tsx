import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Z_INDEX } from '@/config/zIndex';

interface FloatingControlsProps {
  widgetId: string;
  side: 'right' | 'below';
  hug?: boolean;
  children: React.ReactNode;
}

const GAP = 10;
const MARGIN = 8;

type Rect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width'>;
const sameRect = (a: Rect | null, b: Rect) =>
  !!a &&
  a.left === b.left &&
  a.top === b.top &&
  a.right === b.right &&
  a.bottom === b.bottom;

const hugPosition = (
  rect: Rect,
  width: number,
  height: number
): React.CSSProperties => {
  const maxLeft = window.innerWidth - MARGIN - width;
  const maxTop = window.innerHeight - MARGIN - height;
  const besideTop = Math.max(MARGIN, Math.min(rect.top, maxTop));
  if (rect.bottom + GAP > maxTop) {
    if (rect.right + GAP <= maxLeft)
      return { left: rect.right + GAP, top: besideTop };
    if (rect.left - GAP - width >= MARGIN)
      return { left: rect.left - GAP - width, top: besideTop };
  }
  return {
    left: Math.max(
      MARGIN,
      Math.min(rect.left + (rect.width - width) / 2, maxLeft)
    ),
    top: Math.min(rect.bottom + GAP, maxTop),
  };
};

export const FloatingControls: React.FC<FloatingControlsProps> = ({
  widgetId,
  side,
  hug = false,
  children,
}) => {
  const [rect, setRect] = useState<Rect | null>(null);
  const [height, setHeight] = useState(0);
  const [panelWidth, setPanelWidth] = useState(120);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let last: Rect | null = null;
    const tick = () => {
      const el = document.querySelector<HTMLElement>(
        `[data-draggable-window][data-widget-id="${CSS.escape(widgetId)}"]`
      );
      if (el) {
        const r = el.getBoundingClientRect();
        if (!sameRect(last, r)) {
          last = {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
          };
          setRect(last);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [widgetId]);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const measure = () => {
      setHeight(el.offsetHeight);
      setPanelWidth(el.offsetWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (side !== 'below') return;
    window.dispatchEvent(
      new CustomEvent('widget-toolbar-reservation', {
        detail: { widgetId, side: 'below', height, gap: GAP },
      })
    );
  }, [side, widgetId, height]);
  useEffect(
    () => () => {
      if (side !== 'below') return;
      window.dispatchEvent(
        new CustomEvent('widget-toolbar-reservation', {
          detail: { widgetId, side: null },
        })
      );
    },
    [side, widgetId]
  );

  const position: React.CSSProperties = !rect
    ? { visibility: 'hidden' }
    : hug
      ? hugPosition(rect, panelWidth, height)
      : side === 'right'
        ? {
            left:
              rect.right + GAP + panelWidth <= window.innerWidth - MARGIN ||
              rect.left - GAP - panelWidth < MARGIN
                ? Math.min(
                    rect.right + GAP,
                    window.innerWidth - MARGIN - panelWidth
                  )
                : rect.left - GAP - panelWidth,
            top: Math.max(MARGIN, rect.top),
          }
        : {
            left: Math.max(MARGIN, rect.left),
            width: Math.min(
              Math.max(rect.width, 280),
              window.innerWidth - 2 * MARGIN
            ),
            top: Math.min(
              rect.bottom + GAP,
              window.innerHeight - height - MARGIN
            ),
          };

  // allow-popover: floating widget controls, not an anchored panel
  return createPortal(
    <div
      ref={panelRef}
      data-click-outside-ignore="true"
      data-widget-portal=""
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed animate-in fade-in duration-150"
      style={{ ...position, zIndex: Z_INDEX.toolMenu }}
    >
      {children}
    </div>,
    document.body
  );
};
