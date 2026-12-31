import {
  Canvas,
  encodePng,
  getFonts,
  measure,
  normalizeText,
  type Rgb,
} from './boardWireframe';
import {
  FURNITURE,
  MAX_ROOM,
  type FurnitureType,
} from '../shared/seatingLayouts';

export interface RoomPiece {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  label?: string;
  seats?: number;
}

export interface RoomPictureInput {
  name: string;
  room: { w: number; h: number };
  front?: string;
  furniture: readonly RoomPiece[];
}

export interface RoomPicture {
  png: Buffer;
  seats: number;
  check: string[];
}

const UNITS_PER_FT = 40;
const MAX_W = 1000;
const MAX_H = 720;
const MARGIN = 28;
const HEADER_H = 46;
const FOOTER_H = 30;
const MAX_FINDINGS = 12;

const PAGE: Rgb = [241, 245, 249];
const FLOOR: Rgb = [255, 255, 255];
const WALL: Rgb = [51, 65, 85];
const TEXT: Rgb = [15, 23, 42];
const MUTED: Rgb = [71, 85, 105];
const TABLE_FILL: Rgb = [219, 234, 254];
const TABLE_EDGE: Rgb = [37, 99, 235];
const CHAIR: Rgb = [234, 88, 12];
const FRONT: Rgb = [217, 119, 6];

const LOOK: Partial<Record<string, { fill: Rgb; edge: Rgb }>> = {
  'teacher-desk': { fill: [226, 232, 240], edge: [71, 85, 105] },
  rug: { fill: [248, 250, 252], edge: [148, 163, 184] },
  bookshelf: { fill: [226, 232, 240], edge: [100, 116, 139] },
  cubbies: { fill: [226, 232, 240], edge: [100, 116, 139] },
  cabinet: { fill: [226, 232, 240], edge: [100, 116, 139] },
  counter: { fill: [226, 232, 240], edge: [100, 116, 139] },
  sink: { fill: [224, 242, 254], edge: [56, 189, 248] },
  board: { fill: [51, 65, 85], edge: [30, 41, 59] },
  door: { fill: [254, 243, 199], edge: [245, 158, 11] },
  window: { fill: [224, 242, 254], edge: [56, 189, 248] },
};

const UNDERFOOT = new Set(['rug', 'door', 'window', 'board']);

const num = (n: unknown, fallback = 0) =>
  typeof n === 'number' && Number.isFinite(n) ? n : fallback;

const MAX_DRAWN_PIECES = 200;
const MIN_DRAWN_ROOM = 40;
const DRAW_LIMIT = { w: MAX_ROOM.w * 2, h: MAX_ROOM.h * 2 };

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

const drawableRoom = (room: unknown): { w: number; h: number } => {
  const r =
    typeof room === 'object' && room !== null
      ? (room as Record<string, unknown>)
      : {};
  return {
    w: clamp(num(r.w, 1000), MIN_DRAWN_ROOM, DRAW_LIMIT.w),
    h: clamp(num(r.h, 700), MIN_DRAWN_ROOM, DRAW_LIMIT.h),
  };
};

const drawablePiece = (p: RoomPiece): RoomPiece => ({
  ...p,
  type: String(p.type),
  x: clamp(num(p.x), -DRAW_LIMIT.w, DRAW_LIMIT.w),
  y: clamp(num(p.y), -DRAW_LIMIT.h, DRAW_LIMIT.h),
  width: clamp(num(p.width, 1), 1, DRAW_LIMIT.w),
  height: clamp(num(p.height, 1), 1, DRAW_LIMIT.h),
  rotation: num(p.rotation) % 360,
  label: typeof p.label === 'string' ? p.label : undefined,
});

export const pieceSeats = (p: RoomPiece): number => {
  const usual = FURNITURE[p.type as FurnitureType]?.seats ?? 0;
  if (usual === 0) return 0;
  const own = p.seats;
  return typeof own === 'number' &&
    Number.isInteger(own) &&
    own >= 1 &&
    own <= 12
    ? own
    : usual;
};

const shapeOf = (p: RoomPiece): [number, number][] => {
  const hw = p.width / 2;
  const hh = p.height / 2;
  const ellipse = (dent: number) =>
    Array.from({ length: 40 }, (_, i): [number, number] => {
      const t = (i / 40) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const bump = s < 0 ? dent * Math.exp(-((c / 0.45) ** 2)) : 0;
      return [hw * c, hh * s + hh * bump];
    });
  switch (p.type) {
    case 'table-round':
    case 'beanbag':
      return ellipse(0);
    case 'table-kidney':
      return ellipse(0.55);
    case 'table-trapezoid':
      return [
        [-hw, hh],
        [hw, hh],
        [hw * 0.48, -hh],
        [-hw * 0.48, -hh],
      ];
    default:
      return [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh],
      ];
  }
};

const boundsOf = (p: RoomPiece) => {
  const rad = (num(p.rotation) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const cx = p.x + p.width / 2;
  const cy = p.y + p.height / 2;
  const hw = (p.width * cos + p.height * sin) / 2;
  const hh = (p.width * sin + p.height * cos) / 2;
  return { x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh };
};

const ft = (units: number) => Math.round((units / UNITS_PER_FT) * 10) / 10;

export const checkRoom = (
  furniture: readonly RoomPiece[],
  room: { w: number; h: number }
): string[] => {
  const out: string[] = [];
  const b = furniture.map(boundsOf);
  for (let i = 0; i < furniture.length; i++) {
    if (
      b[i].x0 < -2 ||
      b[i].y0 < -2 ||
      b[i].x1 > room.w + 2 ||
      b[i].y1 > room.h + 2
    )
      out.push(`Piece ${i + 1} runs through a wall.`);
    for (let j = i + 1; j < furniture.length; j++) {
      const a = b[i];
      const c = b[j];
      const ox = Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0);
      const oy = Math.min(a.y1, c.y1) - Math.max(a.y0, c.y0);
      const under =
        UNDERFOOT.has(furniture[i].type) || UNDERFOOT.has(furniture[j].type);
      const nests =
        furniture[i].type === 'table-trapezoid' &&
        furniture[j].type === 'table-trapezoid' &&
        Math.abs(num(furniture[i].rotation) - num(furniture[j].rotation)) %
          360 ===
          180;
      const tuck = nests
        ? 0.27 * Math.min(furniture[i].width, furniture[j].width) + 2
        : 6;
      const turned = Math.round(num(furniture[i].rotation)) % 180 === 90;
      if (!under && (turned ? oy > tuck && ox > 6 : ox > tuck && oy > 6)) {
        out.push(`Pieces ${i + 1} and ${j + 1} overlap.`);
        continue;
      }
      const seated =
        pieceSeats(furniture[i]) > 0 && pieceSeats(furniture[j]) > 0;
      if (!seated) continue;
      const gapX = -ox;
      const gapY = -oy;
      const along = (
        o: number,
        a0: number,
        a1: number,
        c0: number,
        c1: number
      ) => o > 0.4 * Math.min(a1 - a0, c1 - c0);
      if (gapX > 2 && gapX < 40 && along(oy, a.y0, a.y1, c.y0, c.y1))
        out.push(
          `Pieces ${i + 1} and ${j + 1} are ${ft(gapX)} ft apart. Push them together or leave a real aisle.`
        );
      else if (gapY > 2 && gapY < 40 && along(ox, a.x0, a.x1, c.x0, c.x1))
        out.push(
          `Pieces ${i + 1} and ${j + 1} are ${ft(gapY)} ft apart. Push them together or leave a real aisle.`
        );
    }
  }
  if (out.length > MAX_FINDINGS) {
    const more = out.length - MAX_FINDINGS;
    out.splice(MAX_FINDINGS, more, `…and ${more} more.`);
  }
  return out;
};

export const renderRoomPicture = (input: RoomPictureInput): RoomPicture => {
  const font = getFonts().label;
  const room = drawableRoom(input.room);
  const scale = Math.min(MAX_W / room.w, MAX_H / room.h);
  const rw = Math.round(room.w * scale);
  const rh = Math.round(room.h * scale);
  const width = rw + MARGIN * 2;
  const height = HEADER_H + rh + MARGIN + FOOTER_H;
  const canvas = new Canvas(width, height, PAGE);
  const ox = MARGIN;
  const oy = HEADER_H;
  const pieces = (Array.isArray(input.furniture) ? input.furniture : [])
    .slice(0, MAX_DRAWN_PIECES)
    .filter((p) => typeof p === 'object' && p !== null)
    .map(drawablePiece);
  const seats = pieces.reduce((n, p) => n + pieceSeats(p), 0);

  const title = normalizeText(
    `${input.name || 'Room'} (${ft(room.w)} x ${ft(room.h)} ft, ${seats} seats)`,
    font
  );
  canvas.text(title, getFonts().title, MARGIN, 24, TEXT);

  canvas.fill({ x0: ox, y0: oy, x1: ox + rw, y1: oy + rh }, FLOOR);
  canvas.stroke(
    { x0: ox - 3, y0: oy - 3, x1: ox + rw + 3, y1: oy + rh + 3 },
    WALL,
    3
  );
  const front = input.front ?? 'top';
  const bar =
    front === 'bottom'
      ? { x0: ox, y0: oy + rh + 3, x1: ox + rw, y1: oy + rh + 9 }
      : front === 'left'
        ? { x0: ox - 9, y0: oy, x1: ox - 3, y1: oy + rh }
        : front === 'right'
          ? { x0: ox + rw + 3, y0: oy, x1: ox + rw + 9, y1: oy + rh }
          : { x0: ox, y0: oy - 9, x1: ox + rw, y1: oy - 3 };
  canvas.fill(bar, FRONT);

  const toPx = (p: RoomPiece, pts: [number, number][]) => {
    const rad = (num(p.rotation) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const cx = p.x + p.width / 2;
    const cy = p.y + p.height / 2;
    return pts.map(([x, y]): [number, number] => [
      ox + (cx + x * cos - y * sin) * scale,
      oy + (cy + x * sin + y * cos) * scale,
    ]);
  };

  const order = pieces
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(b.p.type === 'rug') - Number(a.p.type === 'rug'));
  for (const { p } of order) {
    const look =
      pieceSeats(p) > 0
        ? { fill: TABLE_FILL, edge: TABLE_EDGE }
        : (LOOK[p.type] ?? { fill: [226, 232, 240] as Rgb, edge: MUTED });
    const shape = toPx(p, shapeOf(p));
    canvas.polygon(shape, look.fill);
    canvas.outline(shape, look.edge, 2);
    const n = pieceSeats(p);
    if (n > 0) {
      const cols = n <= 2 ? n : Math.ceil(n / 2);
      const rows = Math.ceil(n / cols);
      const cell = Math.min(p.width / (cols + 0.6), p.height / (rows + 0.6));
      const chair = Math.max(3 / scale, Math.min(cell * 0.55, 18 / scale));
      for (let k = 0; k < n; k++) {
        const r = Math.floor(k / cols);
        const inRow = r === rows - 1 ? n - r * cols : cols;
        const c = k - r * cols;
        const x = (c - (inRow - 1) / 2) * cell;
        const y = (r - (rows - 1) / 2) * cell;
        const h = chair / 2;
        canvas.polygon(
          toPx(p, [
            [x - h, y - h],
            [x + h, y - h],
            [x + h, y + h],
            [x - h, y + h],
          ]),
          CHAIR
        );
      }
    }
  }

  for (const { p, i } of order) {
    const seated = pieceSeats(p) > 0;
    const b = boundsOf(p);
    const cx = ox + (seated ? b.x0 : (b.x0 + b.x1) / 2) * scale;
    const cy = oy + (seated ? b.y0 : (b.y0 + b.y1) / 2) * scale;
    const name =
      pieceSeats(p) > 0
        ? `${i + 1}`
        : `${i + 1} ${p.label || FURNITURE[p.type as FurnitureType]?.label || p.type}`;
    const text = normalizeText(name.slice(0, 28), font);
    const tw = measure(text, font);
    const x0 = Math.max(
      2,
      Math.min(width - tw - 8, Math.round(seated ? cx - 4 : cx - tw / 2 - 3))
    );
    const y0 = Math.round(seated ? cy - 6 : cy - 8);
    canvas.fill({ x0, y0, x1: x0 + tw + 6, y1: y0 + 16 }, FLOOR);
    canvas.stroke({ x0, y0, x1: x0 + tw + 6, y1: y0 + 16 }, MUTED, 1);
    canvas.text(text, font, x0 + 3, y0 + 12, TEXT);
  }

  const legend = normalizeText(
    `Orange squares are chairs. The ${front} wall is the front (amber). Numbers follow the pieces list.`,
    font
  );
  canvas.text(legend, font, MARGIN, height - 10, MUTED);

  return {
    png: encodePng(canvas),
    seats,
    check: checkRoom(pieces, room),
  };
};
