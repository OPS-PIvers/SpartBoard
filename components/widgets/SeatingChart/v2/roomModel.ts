import type { FurnitureItem, RoomFrontSide, SeatingChartConfig } from '@/types';
import {
  FURNITURE,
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
export const MIN_PIECE = 30;
export const GUIDE_SNAP = 6;

const num = (n: unknown, fallback = 0): number =>
  typeof n === 'number' && Number.isFinite(n) ? n : fallback;

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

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
        ...(typeof f.seats === 'number' && Number.isFinite(f.seats)
          ? { seats: f.seats }
          : {}),
      },
    ];
  });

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
  const pad = Math.max(40, Math.min(ext.minX, 120));
  return {
    w: clamp(Math.ceil(ext.maxX + pad), MIN_ROOM.w, MAX_ROOM.w),
    h: clamp(Math.ceil(ext.maxY + pad), MIN_ROOM.h, MAX_ROOM.h),
  };
};

export interface RoomBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CROP = { side: 24, front: 44 };

export const chartBox = (
  furniture: FurnitureItem[],
  room: RoomSize,
  front: RoomFrontSide = 'top'
): RoomBox => {
  const ext = furnitureExtents(furniture);
  if (!ext) return { x: 0, y: 0, w: room.w, h: room.h };
  const m = (s: RoomFrontSide) => (s === front ? CROP.front : CROP.side);
  const x = clamp(ext.minX - m('left'), 0, room.w);
  const y = clamp(ext.minY - m('top'), 0, room.h);
  const right = clamp(ext.maxX + m('right'), x + 1, room.w);
  const bottom = clamp(ext.maxY + m('bottom'), y + 1, room.h);
  return { x, y, w: right - x, h: bottom - y };
};

export const MAX_STRETCH = 3;

export const stretchFor = (
  box: { w: number; h: number },
  frame: { w: number; h: number }
) => {
  if (box.w <= 0 || box.h <= 0 || frame.w <= 0 || frame.h <= 0)
    return { ax: 1, ay: 1 };
  const k = frame.w / frame.h / (box.w / box.h);
  return k >= 1
    ? { ax: Math.min(k, MAX_STRETCH), ay: 1 }
    : { ax: 1, ay: Math.min(1 / k, MAX_STRETCH) };
};

export const touchingGroups = (furniture: FurnitureItem[], gap = 4) => {
  const b = furniture.map(pieceBounds);
  const parent = furniture.map((_, i) => i);
  const root = (i: number): number =>
    parent[i] === i ? i : (parent[i] = root(parent[i]));
  for (let i = 0; i < b.length; i++)
    for (let j = i + 1; j < b.length; j++)
      if (
        b[i].minX <= b[j].maxX + gap &&
        b[j].minX <= b[i].maxX + gap &&
        b[i].minY <= b[j].maxY + gap &&
        b[j].minY <= b[i].maxY + gap
      )
        parent[root(i)] = root(j);
  const groups = new Map<number, number[]>();
  furniture.forEach((_, i) => {
    const r = root(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });
  return [...groups.values()];
};

export const stretchChart = (
  furniture: FurnitureItem[],
  box: RoomBox,
  ax: number,
  ay: number
): { furniture: FurnitureItem[]; box: RoomBox } => {
  if (ax === 1 && ay === 1) return { furniture, box };
  const out = [...furniture];
  for (const group of touchingGroups(furniture)) {
    const pieces = group.map((i) => furniture[i]);
    const ext = furnitureExtents(pieces);
    if (!ext) continue;
    const gx = (ext.minX + ext.maxX) / 2;
    const gy = (ext.minY + ext.maxY) / 2;
    const nx = box.x + (gx - box.x) * ax;
    const ny = box.y + (gy - box.y) * ay;
    for (const i of group) {
      const f = furniture[i];
      out[i] = { ...f, x: num(f.x) + nx - gx, y: num(f.y) + ny - gy };
    }
  }
  return {
    furniture: out,
    box: { x: box.x, y: box.y, w: box.w * ax, h: box.h * ay },
  };
};

export const orientLayout = (
  furniture: FurnitureItem[],
  room: RoomSize,
  side: RoomFrontSide
): { furniture: FurnitureItem[]; room: RoomSize } => {
  if (side === 'top') return { furniture, room };
  const { w: W, h: H } = room;
  const turn = side === 'bottom' ? 180 : side === 'right' ? 90 : 270;
  const map = (x: number, y: number) =>
    side === 'bottom'
      ? { x: W - x, y: H - y }
      : side === 'right'
        ? { x: H - y, y: x }
        : { x: y, y: W - x };
  return {
    room: side === 'bottom' ? room : { w: H, h: W },
    furniture: furniture.map((f) => {
      const c = map(f.x + f.width / 2, f.y + f.height / 2);
      return {
        ...f,
        x: Math.round(c.x - f.width / 2),
        y: Math.round(c.y - f.height / 2),
        rotation: (num(f.rotation) + turn) % 360,
      };
    }),
  };
};

export const fitRoom = (
  room: RoomSize | RoomBox,
  viewport: { w: number; h: number },
  pad = 16
) => {
  const box = 'x' in room ? room : { x: 0, y: 0, ...room };
  const availW = Math.max(1, viewport.w - pad * 2);
  const availH = Math.max(1, viewport.h - pad * 2);
  const scale = Math.max(0.05, Math.min(availW / box.w, availH / box.h));
  return {
    scale,
    x: (viewport.w - box.w * scale) / 2 - box.x * scale,
    y: (viewport.h - box.h * scale) / 2 - box.y * scale,
  };
};

export const clampToRoom = (
  f: FurnitureItem,
  room: RoomSize
): FurnitureItem => {
  const b = pieceBounds(f);
  const dx = clamp(b.minX, 0, Math.max(0, room.w - (b.maxX - b.minX))) - b.minX;
  const dy = clamp(b.minY, 0, Math.max(0, room.h - (b.maxY - b.minY))) - b.minY;
  return dx === 0 && dy === 0 ? f : { ...f, x: f.x + dx, y: f.y + dy };
};

export const newPiece = (
  type: FurnitureType,
  room: RoomSize,
  existing: FurnitureItem[]
): FurnitureItem => {
  const size = FURNITURE_SIZES[type];
  let x = snapTo(room.w / 2 - size.w / 2);
  let y = snapTo(room.h / 2 - size.h / 2);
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
  at: number;
}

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
    const b = pieceBounds(o);
    targetsX.push(b.minX, (b.minX + b.maxX) / 2, b.maxX);
    targetsY.push(b.minY, (b.minY + b.maxY) / 2, b.maxY);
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
  ndx = clamp(ndx, -box.x, room.w - box.w - box.x);
  ndy = clamp(ndy, -box.y, room.h - box.h - box.y);
  return { dx: ndx, dy: ndy, guides };
};

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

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
  const shiftLx = (ex * dw) / 2;
  const shiftLy = (ey * dh) / 2;
  const cx = f.x + f.width / 2 + shiftLx * cos - shiftLy * sin;
  const cy = f.y + f.height / 2 + shiftLx * sin + shiftLy * cos;
  return { ...f, width: w, height: h, x: cx - w / 2, y: cy - h / 2 };
};

export interface GroupBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const groupBox = (pieces: FurnitureItem[]): GroupBox => {
  const b = pieces.map(pieceBounds);
  const x = Math.min(...b.map((e) => e.minX));
  const y = Math.min(...b.map((e) => e.minY));
  return {
    x,
    y,
    w: Math.max(...b.map((e) => e.maxX)) - x,
    h: Math.max(...b.map((e) => e.maxY)) - y,
  };
};

export const scaleGroup = (
  pieces: FurnitureItem[],
  box: GroupBox,
  handle: 'ne' | 'nw' | 'se' | 'sw',
  dx: number,
  dy: number
): FurnitureItem[] => {
  const ex = handle.includes('e') ? 1 : -1;
  const ey = handle.includes('s') ? 1 : -1;
  const ax = ex === 1 ? box.x : box.x + box.w;
  const ay = ey === 1 ? box.y : box.y + box.h;
  const raw = ((box.w + ex * dx) / box.w + (box.h + ey * dy) / box.h) / 2;
  const smallest = Math.min(...pieces.map((f) => Math.min(f.width, f.height)));
  const s = Math.max(raw, Math.min(1, MIN_PIECE / smallest), 0.05);
  return pieces.map((f) => {
    const w = Math.round(f.width * s);
    const h = Math.round(f.height * s);
    const cx = ax + (f.x + f.width / 2 - ax) * s;
    const cy = ay + (f.y + f.height / 2 - ay) * s;
    return {
      ...f,
      width: w,
      height: h,
      x: Math.round(cx - w / 2),
      y: Math.round(cy - h / 2),
    };
  });
};

export const rotateGroup = (
  pieces: FurnitureItem[],
  cx: number,
  cy: number,
  deg: number
): FurnitureItem[] => {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return pieces.map((f) => {
    const px = f.x + f.width / 2 - cx;
    const py = f.y + f.height / 2 - cy;
    const nx = cx + px * cos - py * sin;
    const ny = cy + px * sin + py * cos;
    return {
      ...f,
      x: Math.round(nx - f.width / 2),
      y: Math.round(ny - f.height / 2),
      rotation: ((Math.round(f.rotation + deg) % 360) + 360) % 360,
    };
  });
};

export const rotationToward = (
  f: FurnitureItem,
  px: number,
  py: number,
  free = false
): number => {
  const cx = f.x + f.width / 2;
  const cy = f.y + f.height / 2;
  const deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI - 90;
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

export const seatCapacity = (f: FurnitureItem): number => {
  const usual =
    (FURNITURE as Partial<Record<string, { seats: number }>>)[f.type]?.seats ??
    0;
  if (usual === 0) return 0;
  const own = f.seats;
  return typeof own === 'number' &&
    Number.isInteger(own) &&
    own >= 1 &&
    own <= 12
    ? own
    : usual;
};

export const isSeatPiece = (f: FurnitureItem): boolean => seatCapacity(f) > 0;

export type RoomShape = 'landscape' | 'square' | 'portrait';

const SHAPE_RATIO: Record<RoomShape, number> = {
  landscape: 10 / 7,
  square: 1,
  portrait: 7 / 10,
};

export const roomShapeOf = (room: RoomSize): RoomShape => {
  const r = room.w / room.h;
  return r > 1.1 ? 'landscape' : r < 0.9 ? 'portrait' : 'square';
};

const RESHAPE_MARGIN = 60;

export const reshapeRoom = (
  furniture: FurnitureItem[],
  room: RoomSize,
  shape: RoomShape,
  front: RoomFrontSide = 'top'
): { furniture: FurnitureItem[]; room: RoomSize } => {
  const r = SHAPE_RATIO[shape];
  const area = room.w * room.h;
  let w = Math.sqrt(area * r);
  let h = Math.sqrt(area / r);
  const ext = furnitureExtents(furniture);
  if (ext) {
    const needW = ext.maxX - ext.minX + RESHAPE_MARGIN * 2;
    const needH = ext.maxY - ext.minY + RESHAPE_MARGIN * 2;
    const grow = Math.max(1, needW / w, needH / h);
    w *= grow;
    h *= grow;
  }
  const next = {
    w: clamp(snapTo(w), MIN_ROOM.w, MAX_ROOM.w),
    h: clamp(snapTo(h), MIN_ROOM.h, MAX_ROOM.h),
  };
  if (!ext) return { furniture, room: next };
  const across = front === 'top' || front === 'bottom';
  const dx = across
    ? snapTo((next.w - (ext.maxX + ext.minX)) / 2)
    : front === 'right'
      ? next.w - room.w
      : 0;
  const dy = !across
    ? snapTo((next.h - (ext.maxY + ext.minY)) / 2)
    : front === 'bottom'
      ? next.h - room.h
      : 0;
  return {
    furniture: furniture.map((f) =>
      clampToRoom({ ...f, x: f.x + dx, y: f.y + dy }, next)
    ),
    room: next,
  };
};

export const minRoomFor = (furniture: FurnitureItem[]): RoomSize => {
  const ext = furnitureExtents(furniture);
  return {
    w: Math.max(MIN_ROOM.w, ext ? Math.ceil(ext.maxX) : 0),
    h: Math.max(MIN_ROOM.h, ext ? Math.ceil(ext.maxY) : 0),
  };
};

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];

export const handleCursor = (
  hx: number,
  hy: number,
  piece: { width: number; height: number; rotation?: number }
): string => {
  const deg =
    (Math.atan2((hy - 0.5) * piece.height, (hx - 0.5) * piece.width) * 180) /
      Math.PI +
    (piece.rotation ?? 0);
  const step = Math.round((((deg % 180) + 180) % 180) / 45) % 4;
  return RESIZE_CURSORS[step];
};
