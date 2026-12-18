import { SnapZone } from '@/config/snapLayouts';

export const SNAP_LAYOUT_CONSTANTS = {
  PADDING: 16, // Gap from edges of the screen
  GAP: 12, // Gap between widgets (slightly larger for touch)
  DOCK_HEIGHT: 100, // Reserved space for the bottom dock
  EDGE_THRESHOLD: 15, // Tightened threshold for less intrusive snapping
};

export const calculateSnapBounds = (zone: SnapZone) => {
  if (typeof window === 'undefined') {
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  const { PADDING, GAP } = SNAP_LAYOUT_CONSTANTS;
  const safeWidth = Math.max(0, window.innerWidth - PADDING * 2);
  const safeHeight = Math.max(0, window.innerHeight - PADDING * 2);

  const rawX = PADDING + zone.x * safeWidth;
  const rawY = PADDING + zone.y * safeHeight;
  const rawW = zone.w * safeWidth;
  const rawH = zone.h * safeHeight;

  return {
    x: Math.round(rawX + (zone.x > 0 ? GAP / 2 : 0)),
    y: Math.round(rawY + (zone.y > 0 ? GAP / 2 : 0)),
    w: Math.round(
      Math.max(
        0,
        rawW - (zone.x > 0 ? GAP / 2 : 0) - (zone.x + zone.w < 1 ? GAP / 2 : 0)
      )
    ),
    h: Math.round(
      Math.max(
        0,
        rawH - (zone.y > 0 ? GAP / 2 : 0) - (zone.y + zone.h < 1 ? GAP / 2 : 0)
      )
    ),
  };
};
