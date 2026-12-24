interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GAP_X = 4;
const GAP_Y = 6;
const RINGS = 4;
const CASCADE_STEP = 5;
const CASCADE_LENGTH = 6;
const ADD_BUTTON: Box = { x: 0, y: 0, width: 24, height: 14 };

export const clampNodePosition = (
  x: number,
  y: number,
  width: number,
  height: number
) => ({
  x: Math.max(0, Math.min(100 - width, x)),
  y: Math.max(0, Math.min(100 - height, y)),
});

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

export const newNodePosition = (
  nodes: readonly Box[],
  width: number,
  height: number
): { x: number; y: number } => {
  const start = { x: 50 - width / 2, y: 50 - height / 2 };
  const offsets = Array.from({ length: RINGS * 2 + 1 }, (_, i) => i - RINGS);
  const free = offsets
    .flatMap((row) => offsets.map((col) => ({ row, col })))
    .sort(
      (a, b) =>
        Math.hypot(a.col, a.row) - Math.hypot(b.col, b.row) ||
        b.col - a.col ||
        b.row - a.row
    )
    .map(({ row, col }) => ({
      x: start.x + col * (width + GAP_X),
      y: start.y + row * (height + GAP_Y),
      width,
      height,
    }))
    .find(
      (spot) =>
        spot.x >= 0 &&
        spot.y >= 0 &&
        spot.x + width <= 100 &&
        spot.y + height <= 100 &&
        ![ADD_BUTTON, ...nodes].some((node) => overlaps(spot, node))
    );
  if (free) return { x: free.x, y: free.y };
  const shift = ((nodes.length % CASCADE_LENGTH) + 1) * CASCADE_STEP;
  return clampNodePosition(start.x + shift, start.y + shift, width, height);
};
