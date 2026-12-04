import React, { useRef, useCallback, useEffect } from 'react';
import { WidgetData } from '@/types';
import { widgetRefRegistry, setWidgetOverride } from './widgetRefRegistry';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { Z_INDEX } from '@/config/zIndex';
import { useGroupDragPositions } from './groupDragPositions';
import { getWorldBounds, type Bounds } from '@/utils/zoomPanMath';

interface GroupBoundingBoxProps {
  groupWidgets: WidgetData[];
  zoom: number;
}

const PADDING = 12; // px padding around the bounding box
const HANDLE_SIZE = 44; // minimum touch target size
// RGB components of brand-blue-light (#4356a0) for group styling
const GROUP_BRAND_RGB = '67, 86, 160';

// Maximum uniform scale that keeps the group's far bbox edge inside world
// bounds. Mirrors DraggableWindow's clampWidgetToWorld for single-widget
// resize — group resize scales every member uniformly from one anchor
// corner, so clamping the shared bbox's far corner bounds every member.
function computeMaxGroupScale(
  corner: 'se' | 'sw' | 'ne' | 'nw',
  anchorX: number,
  anchorY: number,
  bboxW: number,
  bboxH: number,
  bounds: Bounds
): number {
  const growsRight = corner === 'se' || corner === 'ne';
  const growsDown = corner === 'se' || corner === 'sw';
  const availableX = growsRight ? bounds.maxX - anchorX : anchorX - bounds.minX;
  const availableY = growsDown ? bounds.maxY - anchorY : anchorY - bounds.minY;
  const maxScaleX = bboxW > 0 ? availableX / bboxW : Infinity;
  const maxScaleY = bboxH > 0 ? availableY / bboxH : Infinity;
  return Math.max(0, Math.min(maxScaleX, maxScaleY));
}

/** Computes the pixel bounding box of a set of widgets */
function computeBBox(widgets: WidgetData[]) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const w of widgets) {
    left = Math.min(left, w.x);
    top = Math.min(top, w.y);
    right = Math.max(right, w.x + w.w);
    bottom = Math.max(bottom, w.y + w.h);
  }
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

export const GroupBoundingBox: React.FC<GroupBoundingBoxProps> = ({
  groupWidgets,
  zoom,
}) => {
  const { updateWidgets } = useDashboardActions();
  const resizeState = useRef<{
    anchorX: number;
    anchorY: number;
    bboxW: number;
    bboxH: number;
    startPointerX: number;
    startPointerY: number;
    widgets: Array<{
      id: string;
      startX: number;
      startY: number;
      startW: number;
      startH: number;
      el: HTMLDivElement | null;
    }>;
  } | null>(null);
  // Store cleanup function for active resize listeners
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  // Clean up listeners on unmount to prevent leaks
  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
    };
  }, []);

  // Follow a drag of exactly these widgets; another group's drag leaves this box alone.
  const dragPositions = useGroupDragPositions();
  const following =
    !!dragPositions && groupWidgets.every((w) => dragPositions.has(w.id));
  const bbox =
    groupWidgets.length === 0
      ? null
      : computeBBox(
          following
            ? groupWidgets.map((w) => ({ ...w, ...dragPositions.get(w.id) }))
            : groupWidgets
        );

  const handleResizeStart = useCallback(
    (e: React.PointerEvent, corner: 'se' | 'sw' | 'ne' | 'nw') => {
      e.stopPropagation();
      e.preventDefault();

      // A second pointerdown supersedes any in-flight resize; tear it down first.
      resizeCleanupRef.current?.();

      const target = e.currentTarget as HTMLElement;
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      // Anchor is the opposite corner of the resize handle
      const currentBbox = computeBBox(groupWidgets);
      let anchorX: number;
      let anchorY: number;
      if (corner === 'se') {
        anchorX = currentBbox.left;
        anchorY = currentBbox.top;
      } else if (corner === 'sw') {
        anchorX = currentBbox.right;
        anchorY = currentBbox.top;
      } else if (corner === 'ne') {
        anchorX = currentBbox.left;
        anchorY = currentBbox.bottom;
      } else {
        anchorX = currentBbox.right;
        anchorY = currentBbox.bottom;
      }

      resizeState.current = {
        anchorX,
        anchorY,
        bboxW: currentBbox.width,
        bboxH: currentBbox.height,
        startPointerX: e.clientX,
        startPointerY: e.clientY,
        widgets: groupWidgets.map((w) => ({
          id: w.id,
          startX: w.x,
          startY: w.y,
          startW: w.w,
          startH: w.h,
          el: widgetRefRegistry.get(w.id) ?? null,
        })),
      };

      document.body.classList.add('is-dragging-widget');

      let animFrame: number | null = null;

      const onMove = (me: PointerEvent) => {
        if (me.pointerId !== e.pointerId) return;
        if (animFrame !== null) cancelAnimationFrame(animFrame);
        animFrame = requestAnimationFrame(() => {
          const rs = resizeState.current;
          if (!rs) return;

          const dx = (me.clientX - rs.startPointerX) / zoom;
          const dy = (me.clientY - rs.startPointerY) / zoom;

          // Uniform scale: use the diagonal ratio
          let scaleX: number;
          let scaleY: number;
          if (corner === 'se') {
            scaleX = (rs.bboxW + dx) / rs.bboxW;
            scaleY = (rs.bboxH + dy) / rs.bboxH;
          } else if (corner === 'sw') {
            scaleX = (rs.bboxW - dx) / rs.bboxW;
            scaleY = (rs.bboxH + dy) / rs.bboxH;
          } else if (corner === 'ne') {
            scaleX = (rs.bboxW + dx) / rs.bboxW;
            scaleY = (rs.bboxH - dy) / rs.bboxH;
          } else {
            scaleX = (rs.bboxW - dx) / rs.bboxW;
            scaleY = (rs.bboxH - dy) / rs.bboxH;
          }

          // Uniform: average of x and y scale, clamped
          // Compute minimum scale so no widget goes below min dimensions
          let minScale = 0.2;
          for (const w of rs.widgets) {
            minScale = Math.max(minScale, 150 / w.startW, 100 / w.startH);
          }
          // Cap growth so the group can't be resized past the world bounds
          // every drag/single-widget-resize path already respects.
          const maxScale = computeMaxGroupScale(
            corner,
            rs.anchorX,
            rs.anchorY,
            rs.bboxW,
            rs.bboxH,
            getWorldBounds(window.innerWidth, window.innerHeight)
          );
          // minScale is capped at maxScale first so the world-bounds cap
          // always wins when the two floors conflict (mirrors DraggableWindow's
          // availableW/availableH clamp for the same single-widget case).
          const scale = Math.max(
            Math.min(minScale, maxScale),
            Math.min(
              maxScale,
              Math.sqrt(Math.max(0, scaleX) * Math.max(0, scaleY))
            )
          );

          // Apply to each widget via direct DOM manipulation. The DOM write
          // is the fast path; setWidgetOverride is the correctness path that
          // survives any React re-render that lands mid-resize (siblings'
          // DraggableWindow renders from the override instead of widget.x/y).
          for (const w of rs.widgets) {
            const relX = w.startX - rs.anchorX;
            const relY = w.startY - rs.anchorY;
            const newX = rs.anchorX + relX * scale;
            const newY = rs.anchorY + relY * scale;
            const newW = w.startW * scale;
            const newH = w.startH * scale;
            if (w.el) {
              w.el.style.left = `${newX}px`;
              w.el.style.top = `${newY}px`;
              w.el.style.width = `${newW}px`;
              w.el.style.height = `${newH}px`;
            }
            setWidgetOverride(w.id, {
              x: newX,
              y: newY,
              w: newW,
              h: newH,
            });
          }
        });
      };

      const onUp = (ue: PointerEvent) => {
        if (ue.pointerId !== e.pointerId) return;
        if (animFrame !== null) cancelAnimationFrame(animFrame);
        document.body.classList.remove('is-dragging-widget');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);

        try {
          if (target.hasPointerCapture(e.pointerId)) {
            target.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }

        const rs = resizeState.current;
        if (!rs) return;

        // A cancelled gesture reports 0,0; revert instead of committing from it.
        if (ue.type === 'pointercancel') {
          for (const w of rs.widgets) setWidgetOverride(w.id, null);
          resizeState.current = null;
          resizeCleanupRef.current = null;
          return;
        }

        const fdx = (ue.clientX - rs.startPointerX) / zoom;
        const fdy = (ue.clientY - rs.startPointerY) / zoom;
        let fScaleX: number;
        let fScaleY: number;
        if (corner === 'se') {
          fScaleX = (rs.bboxW + fdx) / rs.bboxW;
          fScaleY = (rs.bboxH + fdy) / rs.bboxH;
        } else if (corner === 'sw') {
          fScaleX = (rs.bboxW - fdx) / rs.bboxW;
          fScaleY = (rs.bboxH + fdy) / rs.bboxH;
        } else if (corner === 'ne') {
          fScaleX = (rs.bboxW + fdx) / rs.bboxW;
          fScaleY = (rs.bboxH - fdy) / rs.bboxH;
        } else {
          fScaleX = (rs.bboxW - fdx) / rs.bboxW;
          fScaleY = (rs.bboxH - fdy) / rs.bboxH;
        }
        // Compute minimum scale so no widget goes below min dimensions
        let minFinalScale = 0.2;
        for (const w of rs.widgets) {
          minFinalScale = Math.max(
            minFinalScale,
            150 / w.startW,
            100 / w.startH
          );
        }
        // Same world-bounds cap as onMove — keeps the committed size in sync
        // with the last live-drag frame instead of snapping back on release.
        const maxFinalScale = computeMaxGroupScale(
          corner,
          rs.anchorX,
          rs.anchorY,
          rs.bboxW,
          rs.bboxH,
          getWorldBounds(window.innerWidth, window.innerHeight)
        );
        // Use the same geometric-mean formula as onMove so the committed
        // dimensions match the last drag-frame exactly. The previous
        // arithmetic mean ((fScaleX + fScaleY) / 2) differed from the
        // geometric mean (√(fScaleX · fScaleY)) by up to ~6% on
        // non-proportional drags, causing a visible widget jump on release.
        // minFinalScale is capped at maxFinalScale first so the world-bounds
        // cap always wins on conflict, same as onMove's scale above.
        const finalScale = Math.max(
          Math.min(minFinalScale, maxFinalScale),
          Math.min(
            maxFinalScale,
            Math.sqrt(Math.max(0, fScaleX) * Math.max(0, fScaleY))
          )
        );

        // Commit all positions+dimensions in one batch, then clear each
        // widget's transient override. Both the commit and the last move-frame
        // now use the same geometric-mean scale, so post-commit props match
        // the last override exactly. Clearing unconditionally also ensures
        // read-only boards (where updateWidgets no-ops) fail loudly: widgets
        // snap back to their original size instead of silently appearing resized.
        updateWidgets(
          rs.widgets.map((w) => {
            const relX = w.startX - rs.anchorX;
            const relY = w.startY - rs.anchorY;
            return {
              id: w.id,
              changes: {
                x: rs.anchorX + relX * finalScale,
                y: rs.anchorY + relY * finalScale,
                w: w.startW * finalScale,
                h: w.startH * finalScale,
              },
            };
          })
        );
        for (const w of rs.widgets) {
          setWidgetOverride(w.id, null);
        }
        resizeState.current = null;
        resizeCleanupRef.current = null;
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);

      // Store cleanup so unmount can remove listeners. Also clear any
      // overrides written by an in-flight resize so they don't outlive
      // the GroupBoundingBox (the per-DraggableWindow unmount cleanup
      // only fires when the widget itself unmounts).
      resizeCleanupRef.current = () => {
        if (animFrame !== null) cancelAnimationFrame(animFrame);
        document.body.classList.remove('is-dragging-widget');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (resizeState.current) {
          for (const w of resizeState.current.widgets) {
            setWidgetOverride(w.id, null);
          }
        }
        resizeState.current = null;
      };
    },
    [groupWidgets, zoom, updateWidgets]
  );

  const handleStyle: React.CSSProperties = {
    position: 'absolute',
    width: HANDLE_SIZE,
    height: HANDLE_SIZE,
    borderRadius: '50%',
    background: `rgba(${GROUP_BRAND_RGB}, 0.3)`,
    border: `2px solid rgba(${GROUP_BRAND_RGB}, 0.7)`,
    cursor: 'nwse-resize',
    touchAction: 'none',
    zIndex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  };

  if (!bbox) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: bbox.left - PADDING,
        top: bbox.top - PADDING,
        width: bbox.width + PADDING * 2,
        height: bbox.height + PADDING * 2,
        border: `2px dashed rgba(${GROUP_BRAND_RGB}, 0.5)`,
        borderRadius: 8,
        zIndex: Z_INDEX.snapPreview,
        pointerEvents: 'none',
      }}
    >
      {/* Corner resize handles — pointer events enabled */}
      {(['se', 'sw', 'ne', 'nw'] as const).map((corner) => {
        const isRight = corner.includes('e');
        const isBottom = corner.includes('s');
        return (
          <div
            key={corner}
            data-testid={`group-resize-handle-${corner}`}
            style={{
              ...handleStyle,
              pointerEvents: 'auto',
              ...(isRight
                ? { right: -HANDLE_SIZE / 2 }
                : { left: -HANDLE_SIZE / 2 }),
              ...(isBottom
                ? { bottom: -HANDLE_SIZE / 2 }
                : { top: -HANDLE_SIZE / 2 }),
              cursor:
                corner === 'se' || corner === 'nw'
                  ? 'nwse-resize'
                  : 'nesw-resize',
            }}
            onPointerDown={(e) => handleResizeStart(e, corner)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2 10L10 2M5 10L10 5M8 10L10 8"
                stroke={`rgba(${GROUP_BRAND_RGB},0.8)`}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
        );
      })}
    </div>
  );
};
