export const CORNER_BOTTOM_PX = 16;
// The window's corner resize grip covers the inner 24px, so the side inset keeps the button (and its 44px hit area) clear of it.
export const cornerSideInset = (size: number): number =>
  Math.max(26, 46 - size / 2);
export const MIN_CTRL_PX = 24;
export const MAX_CTRL_PX = 56;

// Largest square that fits in a bottom corner without touching the visual ring (outer radius 101/220 of 96% of the short side).
const ringCornerFit = (w: number, h: number): number => {
  const clearance = (101 / 220) * 0.96 * Math.min(w, h) + 4;
  let lo = 0;
  let hi = Math.min(w, h) / 2;
  for (let i = 0; i < 16; i++) {
    const s = (lo + hi) / 2;
    const dx = Math.max(0, w / 2 - cornerSideInset(s) - s);
    const dy = Math.max(0, h / 2 - CORNER_BOTTOM_PX - s);
    if (Math.hypot(dx, dy) >= clearance) lo = s;
    else hi = s;
  }
  return lo;
};

export const ringCtrlSizes = (w: number, h: number) => {
  const center = Math.max(
    MIN_CTRL_PX,
    Math.min(0.12 * Math.min(w, h), MAX_CTRL_PX)
  );
  const fit = ringCornerFit(w, h);
  // Too small to clear the ring, the +/- buttons join play/reset inside it.
  const inCorners = fit >= MIN_CTRL_PX;
  const corner = inCorners ? Math.min(center, fit) : center;
  // Widest gap that keeps the four-button row under the time inside the ring's bottom chord.
  const short = 0.96 * Math.min(w, h);
  const radius = (101 / 220) * short - 4;
  const rowBottom = 0.65 * Math.min(0.22 * Math.min(w, h), 192) + center;
  const half = Math.sqrt(Math.max(0, radius * radius - rowBottom * rowBottom));
  const rowGap = Math.max(2, (2 * half - 4 * center) / 3);
  return {
    center: Math.round(center),
    corner: Math.round(corner),
    inCorners,
    rowGap: Math.floor(rowGap),
  };
};
