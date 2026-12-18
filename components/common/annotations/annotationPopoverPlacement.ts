import type React from 'react';

const PANEL_WIDTH = 288;
const GAP = 4;
const EDGE = 8;

export type AnnotationAnchorRect = Pick<
  DOMRect,
  'top' | 'bottom' | 'left' | 'width'
>;

export function annotationPopoverStyle(
  rect: AnnotationAnchorRect,
  panelHeight: number,
  prefer: 'above' | 'below',
  view: { width: number; height: number }
): React.CSSProperties {
  const roomAbove = rect.top - GAP - EDGE;
  const roomBelow = view.height - rect.bottom - GAP - EDGE;
  const fitsAbove = roomAbove >= panelHeight;
  const fitsBelow = roomBelow >= panelHeight;
  const below =
    prefer === 'below'
      ? fitsBelow || !fitsAbove
      : !fitsAbove && (fitsBelow || roomBelow > roomAbove);
  const half = PANEL_WIDTH / 2;
  const left = Math.min(
    Math.max(rect.left + rect.width / 2, half + EDGE),
    view.width - half - EDGE
  );
  return below
    ? {
        left,
        top: Math.max(
          EDGE,
          Math.min(rect.bottom + GAP, view.height - panelHeight - EDGE)
        ),
        maxHeight: view.height - EDGE * 2,
      }
    : {
        left,
        bottom: Math.max(EDGE, view.height - rect.top + GAP),
        maxHeight: Math.max(roomAbove, 160),
      };
}
