import type { FurnitureItem, SeatingChartConfig } from '@/types';
import {
  FURNITURE_SIZES,
  MAX_ROOM,
  ROOM_GRID,
  snapTo,
  type FurnitureType,
  type RoomSize,
} from './roomLayouts';

export {
  FURNITURE_SIZES,
  MAX_ROOM,
  ROOM_GRID,
  snapTo,
  type FurnitureType,
  type RoomSize,
};

export const DEFAULT_ROOM: RoomSize = { w: 1000, h: 700 };
export const MIN_ROOM: RoomSize = { w: 400, h: 300 };
/** Smallest a piece can be resized to. */
export const MIN_PIECE = 30;
/** Distance within which an edge or centre snaps to another piece's. */
export const GUIDE_SNAP = 6;

const num = (n: unknown, fallback = 0): number =>
  typeof n === 'number' && Number.isFinite(n) ? n : fallback;

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

/** Saved furniture coerced to the FurnitureItem shape; config can come from another account's shared board. */
export const normalizeFurniture = (raw: unknown): FurnitureItem[] =>
  (Array.isArray(raw) ? (raw as unknown[]) : []).flatMap((v) => {
    if (!v || typeof v !== 'object') return [];
    const f = v as Record<string, unknown>;
    if (typeof f.id !== 'string') return [];
    if (typeof f.type !== 'string' || !Object.hasOwn(FURNITURE_SIZES, f.type))
      return [];
    const type = f.type as FurnitureType;
    const size = FURNITURE_SIZES[type];
    return [
      {
        id: f.id,
        type,
        x: num(f.x),
        y: num(f.y),
        width: num(f.width, size.w),
        height: num(f.height, size.h),
        rotation: num(f.rotation),
        ...(typeof f.label === 'string' ? { label: f.label.slice(0, 40) } : {}),
      },
    ];
  });

/** Axis-aligned box the piece covers once rotated about its centre. */
export const pieceBounds = (f: FurnitureItem) => {
  const w = Math.max(1, num(f.width, 1));
  const h = Math.max(1, num(f.height, 1));
  const rad = (num(f.rotation) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const cx = num(f.x) + w / 2;
  const cy = num(f.y) + h / 2;
  const hw = (w * cos + h * sin) / 2;
  const hh = (w * sin + h * cos) / 2;
  return { minX: cx - hw, maxX: cx + hw, minY: cy - hh, maxY: cy + hh };
};

export const furnitureExtents = (furniture: FurnitureItem[]) => {
  if (furniture.length === 0) return null;
  const b = furniture.map(pieceBounds);
  return {
    minX: Math.min(...b.map((e) => e.minX)),
    minY: Math.min(...b.map((e) => e.minY)),
    maxX: Math.max(...b.map((e) => e.maxX)),
    maxY: Math.max(...b.map((e) => e.maxY)),
  };
};

/** The saved room, or one sized around legacy furniture laid out in widget pixels. */
export const roomFor = (config: Partial<SeatingChartConfig>): RoomSize => {
  const saved = config.room;
  if (saved && num(saved.w) > 0 && num(saved.h) > 0) {
    return {
      w: clamp(num(saved.w), MIN_ROOM.w, MAX_ROOM.w),
      h: clamp(num(saved.h), MIN_ROOM.h, MAX_ROOM.h),
    };
  }
  const ext = furnitureExtents(config.furniture ?? []);
  if (!ext) return DEFAULT_ROOM;
  // Mirror the left margin on the right so the old layout sits centred.
  const pad = Math.max(40, Math.min(ext.minX, 120));
  return {
    w: clamp(Math.ceil(ext.maxX + pad), MIN_ROOM.w, MAX_ROOM.w),
    h: clamp(Math.ceil(ext.maxY + pad), MIN_ROOM.h, MAX_ROOM.h),
  };
};

/** Scale and offset that fit the room inside a viewport, centred. */
export const fitRoom = (
  room: RoomSize,
  viewport: { w: number; h: number },
  pad = 16
) => {
  const availW = Math.max(1, viewport.w - pad * 2);
  const availH = Math.max(1, viewport.h - pad * 2);
  const scale = Math.max(0.05, Math.min(availW / room.w, availH / room.h));
  return {
    scale,
    x: (viewport.w - room.w * scale) / 2,
    y: (viewport.h - room.h * scale) / 2,
  };
};

/** Keeps a piece's top-left inside the room. */
export const clampToRoom = (
  f: FurnitureItem,
  room: RoomSize
): FurnitureItem => ({
  ...f,
  x: clamp(f.x, 0, Math.max(0, room.w - f.width)),
  y: clamp(f.y, 0, Math.max(0, room.h - f.height)),
});

export const newPiece = (
  type: FurnitureType,
  room: RoomSize,
  existing: FurnitureItem[]
): FurnitureItem => {
  const size = FURNITURE_SIZES[type];
  let x = snapTo(room.w / 2 - size.w / 2);
  let y = snapTo(room.h / 2 - size.h / 2);
  // Step down-right until it doesn't sit exactly on another piece.
  for (let i = 0; i < 20; i++) {
    if (!existing.some((f) => f.x === x && f.y === y)) break;
    x += 20;
    y += 20;
  }
  return clampToRoom(
    {
      id: crypto.randomUUID(),
      type,
      x,
      y,
      width: size.w,
      height: size.h,
      rotation: 0,
    },
    room
  );
};

export const duplicatePieces = (
  furniture: FurnitureItem[],
  ids: ReadonlySet<string>,
  room: RoomSize
): { furniture: FurnitureItem[]; newIds: Set<string> } => {
  const copies = furniture
    .filter((f) => ids.has(f.id))
    .map((f) =>
      clampToRoom(
        { ...f, id: crypto.randomUUID(), x: f.x + 20, y: f.y + 20 },
        room
      )
    );
  return {
    furniture: [...furniture, ...copies],
    newIds: new Set(copies.map((c) => c.id)),
  };
};

export const rotatePieces = (
  furniture: FurnitureItem[],
  ids: ReadonlySet<string>,
  delta: number
): FurnitureItem[] =>
  furniture.map((f) =>
    ids.has(f.id)
      ? { ...f, rotation: (((f.rotation + delta) % 360) + 360) % 360 }
      : f
  );

export const nudgePieces = (
  furniture: FurnitureItem[],
  ids: ReadonlySet<string>,
  dx: number,
  dy: number,
  room: RoomSize
): FurnitureItem[] =>
  furniture.map((f) =>
    ids.has(f.id) ? clampToRoom({ ...f, x: f.x + dx, y: f.y + dy }, room) : f
  );

export interface Guide {
  axis: 'x' | 'y';
  /** Room coordinate of the line. */
  at: number;
}

/**
 * Snaps a moving group (given by its unrotated box) to other pieces' edges and
 * centres, falling back to the grid. Returns the adjusted delta and the guides hit.
 */
export const snapMove = (
  box: { x: number; y: number; w: number; h: number },
  dx: number,
  dy: number,
  others: FurnitureItem[],
  room: RoomSize,
  free = false
): { dx: number; dy: number; guides: Guide[] } => {
  const x = box.x + dx;
  const y = box.y + dy;
  if (free) return { dx, dy, guides: [] };
  const xs = [x, x + box.w / 2, x + box.w];
  const ys = [y, y + box.h / 2, y + box.h];
  const targetsX = [0, room.w / 2, room.w];
  const targetsY = [0, room.h / 2, room.h];
  for (const o of others) {
    targetsX.push(o.x, o.x + o.width / 2, o.x + o.width);
    targetsY.push(o.y, o.y + o.height / 2, o.y + o.height);
  }
  const best = (vals: number[], targets: number[]) => {
    let hit: { shift: number; at: number } | null = null;
    for (const v of vals)
      for (const t of targets) {
        const d = t - v;
        if (
          Math.abs(d) <= GUIDE_SNAP &&
          (!hit || Math.abs(d) < Math.abs(hit.shift))
        )
          hit = { shift: d, at: t };
      }
    return hit;
  };
  const hx = best(xs, targetsX);
  const hy = best(ys, targetsY);
  const guides: Guide[] = [];
  let ndx: number;
  let ndy: number;
  if (hx) {
    ndx = dx + hx.shift;
    guides.push({ axis: 'x', at: hx.at });
  } else ndx = snapTo(x) - box.x;
  if (hy) {
    ndy = dy + hy.shift;
    guides.push({ axis: 'y', at: hy.at });
  } else ndy = snapTo(y) - box.y;
  // Keep the whole group inside the room.
  ndx = clamp(ndx, -box.x, room.w - box.w - box.x);
  ndy = clamp(ndy, -box.y, room.h - box.h - box.y);
  return { dx: ndx, dy: ndy, guides };
};

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * Resizes a piece from one of its handles. `dx`/`dy` are pointer movement in
 * room units; they're turned into the piece's own frame so rotated pieces
 * stretch the way they look. The opposite edge stays put.
 */
export const resizePiece = (
  f: FurnitureItem,
  handle: Handle,
  dx: number,
  dy: number,
  opts: { free?: boolean; square?: boolean } = {}
): FurnitureItem => {
  const rad = (f.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Pointer delta in the piece's local (unrotated) axes.
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const ex = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const ey = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const step = (n: number) => (opts.free ? n : snapTo(n));
  let w = Math.max(MIN_PIECE, step(f.width + ex * lx));
  let h = Math.max(MIN_PIECE, step(f.height + ey * ly));
  if (opts.square && ex !== 0 && ey !== 0) {
    const side = Math.max(w, h);
    w = side;
    h = side;
  }
  const dw = ex === 0 ? 0 : w - f.width;
  const dh = ey === 0 ? 0 : h - f.height;
  if (ex === 0) w = f.width;
  if (ey === 0) h = f.height;
  // The centre moves half the growth toward the dragged side, in room axes.
  const shiftLx = (ex * dw) / 2;
  const shiftLy = (ey * dh) / 2;
  const cx = f.x + f.width / 2 + shiftLx * cos - shiftLy * sin;
  const cy = f.y + f.height / 2 + shiftLx * sin + shiftLy * cos;
  return { ...f, width: w, height: h, x: cx - w / 2, y: cy - h / 2 };
};

/** Angle from the piece centre to a point, snapped to 15° unless free. */
export const rotationToward = (
  f: FurnitureItem,
  px: number,
  py: number,
  free = false
): number => {
  const cx = f.x + f.width / 2;
  const cy = f.y + f.height / 2;
  const deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
  const snapped = free ? Math.round(deg) : Math.round(deg / 15) * 15;
  return ((snapped % 360) + 360) % 360;
};

export type AlignMode =
  'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export const alignPieces = (
  furniture: FurnitureItem[],
  ids: ReadonlySet<string>,
  mode: AlignMode
): FurnitureItem[] => {
  const sel = furniture.filter((f) => ids.has(f.id));
  if (sel.length < 2) return furniture;
  const minX = Math.min(...sel.map((f) => f.x));
  const maxX = Math.max(...sel.map((f) => f.x + f.width));
  const minY = Math.min(...sel.map((f) => f.y));
  const maxY = Math.max(...sel.map((f) => f.y + f.height));
  return furniture.map((f) => {
    if (!ids.has(f.id)) return f;
    switch (mode) {
      case 'left':
        return { ...f, x: minX };
      case 'right':
        return { ...f, x: maxX - f.width };
      case 'hcenter':
        return { ...f, x: (minX + maxX) / 2 - f.width / 2 };
      case 'top':
        return { ...f, y: minY };
      case 'bottom':
        return { ...f, y: maxY - f.height };
      case 'vcenter':
        return { ...f, y: (minY + maxY) / 2 - f.height / 2 };
    }
  });
};

/** Spreads three or more pieces evenly between the outermost two. */
export const distributePieces = (
  furniture: FurnitureItem[],
  ids: ReadonlySet<string>,
  axis: 'x' | 'y'
): FurnitureItem[] => {
  const sel = furniture.filter((f) => ids.has(f.id));
  if (sel.length < 3) return furniture;
  const size = (f: FurnitureItem) => (axis === 'x' ? f.width : f.height);
  const pos = (f: FurnitureItem) => (axis === 'x' ? f.x : f.y);
  const sorted = [...sel].sort((a, b) => pos(a) - pos(b));
  const start = pos(sorted[0]);
  const end = pos(sorted[sorted.length - 1]) + size(sorted[sorted.length - 1]);
  const total = sorted.reduce((s, f) => s + size(f), 0);
  const gap = (end - start - total) / (sorted.length - 1);
  const next = new Map<string, number>();
  let cursor = start;
  for (const f of sorted) {
    next.set(f.id, cursor);
    cursor += size(f) + gap;
  }
  return furniture.map((f) => {
    const p = next.get(f.id);
    if (p === undefined) return f;
    return axis === 'x' ? { ...f, x: p } : { ...f, y: p };
  });
};

/** Grows the room to fit every piece, never shrinking below the default. */
export const roomAround = (
  furniture: FurnitureItem[],
  room: RoomSize
): RoomSize => {
  const ext = furnitureExtents(furniture);
  if (!ext) return room;
  return {
    w: clamp(
      Math.max(room.w, snapTo(ext.maxX + 40, 50)),
      MIN_ROOM.w,
      MAX_ROOM.w
    ),
    h: clamp(
      Math.max(room.h, snapTo(ext.maxY + 40, 50)),
      MIN_ROOM.h,
      MAX_ROOM.h
    ),
  };
};

export const isSeatPiece = (f: FurnitureItem): boolean =>
  f.type === 'desk' || f.type === 'table-rect' || f.type === 'table-round';

/** How many students a piece holds by default. */
export const seatCapacity = (f: FurnitureItem): number => {
  if (f.type === 'desk') return 1;
  if (f.type === 'table-rect' || f.type === 'table-round') return 4;
  return 0;
};
