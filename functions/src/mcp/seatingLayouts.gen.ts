// Generated from components/widgets/SeatingChart/v2/roomLayouts.ts by tests/mcpSeatingLayoutsCopy.test.ts; rerun it with UPDATE_SEATING_LAYOUTS_COPY=1.
interface FurnitureItem {
  id: string;
  type:
    | 'desk'
    | 'table-rect'
    | 'table-round'
    | 'table-kidney'
    | 'table-trapezoid'
    | 'couch'
    | 'beanbag'
    | 'computer'
    | 'teacher-desk'
    | 'rug'
    | 'bookshelf'
    | 'cubbies'
    | 'cabinet'
    | 'counter'
    | 'sink'
    | 'board'
    | 'door'
    | 'window';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  label?: string;
  seats?: number;
}

export interface RoomSize {
  w: number;
  h: number;
}

export const MAX_ROOM: RoomSize = { w: 2400, h: 1800 };
/** Snap step for moves and resizes, in room units. */
export const ROOM_GRID = 10;

export type FurnitureType = FurnitureItem['type'];

export interface FurnitureSpec extends RoomSize {
  /** Students it holds; 0 for pieces nobody sits at. */
  seats: number;
  /** Name shown on the piece when nobody sits there. */
  label: string;
}

/** Every kind of piece: its default size in room units (a desk is 100 x 80), seats and label. */
export const FURNITURE: Record<FurnitureType, FurnitureSpec> = {
  desk: { w: 100, h: 80, seats: 1, label: '' },
  'table-rect': { w: 180, h: 90, seats: 4, label: '' },
  'table-round': { w: 130, h: 130, seats: 4, label: '' },
  'table-kidney': { w: 200, h: 110, seats: 5, label: '' },
  'table-trapezoid': { w: 200, h: 90, seats: 3, label: '' },
  couch: { w: 200, h: 80, seats: 3, label: 'Couch' },
  beanbag: { w: 80, h: 80, seats: 1, label: '' },
  computer: { w: 100, h: 80, seats: 1, label: 'Computer' },
  'teacher-desk': { w: 150, h: 70, seats: 0, label: 'Teacher' },
  rug: { w: 220, h: 150, seats: 0, label: 'Rug' },
  bookshelf: { w: 180, h: 45, seats: 0, label: 'Bookshelf' },
  cubbies: { w: 200, h: 50, seats: 0, label: 'Cubbies' },
  cabinet: { w: 100, h: 60, seats: 0, label: 'Cabinet' },
  counter: { w: 260, h: 60, seats: 0, label: 'Counter' },
  sink: { w: 90, h: 60, seats: 0, label: 'Sink' },
  board: { w: 280, h: 24, seats: 0, label: 'Board' },
  door: { w: 100, h: 24, seats: 0, label: 'Door' },
  window: { w: 180, h: 20, seats: 0, label: 'Window' },
};

export const FURNITURE_TYPES = Object.keys(FURNITURE) as FurnitureType[];

export const FURNITURE_SIZES: Record<FurnitureType, RoomSize> = FURNITURE;

export const snapTo = (n: number, step = ROOM_GRID): number =>
  Math.round(n / step) * step;

export type RoomLayoutId = 'rows' | 'pairs' | 'pods' | 'horseshoe' | 'tables';

export const ROOM_LAYOUT_IDS: RoomLayoutId[] = [
  'rows',
  'pairs',
  'pods',
  'horseshoe',
  'tables',
];

export const MAX_LAYOUT_SEATS = 60;

export interface RoomLayoutRequest {
  layout: RoomLayoutId;
  /** Students to seat; tables seat four each. */
  seats: number;
  /** Desk columns for rows and pairs. */
  columns?: number;
  /** Add a teacher desk at the front. */
  teacherDesk?: boolean;
}

const DESK = FURNITURE_SIZES.desk;
const TABLE = FURNITURE_SIZES['table-rect'];
const TEACHER = FURNITURE_SIZES['teacher-desk'];
const MARGIN = 60;
/** Space kept clear at the front for the board and the teacher desk. */
const FRONT = 150;

const piece = (
  type: FurnitureItem['type'],
  x: number,
  y: number,
  size: RoomSize,
  rotation = 0
): FurnitureItem => ({
  id: crypto.randomUUID(),
  type,
  x: Math.round(x),
  y: Math.round(y),
  width: size.w,
  height: size.h,
  rotation,
});

/** Lays out groups of `cols` x `rows` cells, centred, returning the room they need. */
const grid = (
  count: number,
  perRow: number,
  cell: RoomSize,
  gapX: number,
  gapY: number,
  place: (x: number, y: number, index: number) => FurnitureItem[]
): { items: FurnitureItem[]; w: number; h: number } => {
  const rows = Math.ceil(count / perRow);
  const usedCols = Math.min(perRow, count);
  const w = usedCols * cell.w + (usedCols - 1) * gapX;
  const h = rows * cell.h + (rows - 1) * gapY;
  const items: FurnitureItem[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / perRow);
    const c = i % perRow;
    // A short last row is centred under the others.
    const inRow = r === rows - 1 ? count - r * perRow : perRow;
    const rowOffset = ((usedCols - inRow) * (cell.w + gapX)) / 2;
    items.push(
      ...place(rowOffset + c * (cell.w + gapX), r * (cell.h + gapY), i)
    );
  }
  return { items, w, h };
};

const horseshoe = (
  seats: number
): { items: FurnitureItem[]; w: number; h: number } => {
  // Desks along the back and both sides, open toward the front.
  const side = Math.max(1, Math.round(seats / 3));
  const back = Math.max(1, seats - side * 2);
  const gap = 10;
  const w = Math.max(back * (DESK.w + gap) - gap + 2 * (DESK.h + 40), 400);
  const h = side * (DESK.w + gap) - gap + DESK.h + 40;
  const items: FurnitureItem[] = [];
  const backW = back * (DESK.w + gap) - gap;
  for (let i = 0; i < back; i++)
    items.push(
      piece('desk', (w - backW) / 2 + i * (DESK.w + gap), h - DESK.h, DESK)
    );
  // Side desks are turned to face the middle; their box is drawn before rotation.
  for (let i = 0; i < side; i++) {
    const cy = i * (DESK.w + gap) + DESK.w / 2;
    const leftCx = DESK.h / 2;
    const rightCx = w - DESK.h / 2;
    items.push(piece('desk', leftCx - DESK.w / 2, cy - DESK.h / 2, DESK, 90));
    items.push(piece('desk', rightCx - DESK.w / 2, cy - DESK.h / 2, DESK, 270));
  }
  return { items, w, h };
};

/** Builds a whole room from a layout name and a seat count. */
export function buildRoomLayout(req: RoomLayoutRequest): {
  furniture: FurnitureItem[];
  room: RoomSize;
} {
  const seats = Math.max(1, Math.min(MAX_LAYOUT_SEATS, Math.round(req.seats)));
  let block: { items: FurnitureItem[]; w: number; h: number };
  switch (req.layout) {
    case 'rows': {
      const cols = Math.max(1, Math.min(12, req.columns ?? 6));
      block = grid(seats, cols, DESK, 30, 40, (x, y) => [
        piece('desk', x, y, DESK),
      ]);
      break;
    }
    case 'pairs': {
      const pairsPerRow = Math.max(
        1,
        Math.min(6, Math.round((req.columns ?? 6) / 2))
      );
      const pairCount = Math.ceil(seats / 2);
      const pair = { w: DESK.w * 2, h: DESK.h };
      block = grid(pairCount, pairsPerRow, pair, 60, 40, (x, y, i) => {
        const two = i < pairCount - 1 || seats % 2 === 0;
        return two
          ? [piece('desk', x, y, DESK), piece('desk', x + DESK.w, y, DESK)]
          : [piece('desk', x + DESK.w / 2, y, DESK)];
      });
      break;
    }
    case 'pods': {
      const podCount = Math.ceil(seats / 4);
      const pod = { w: DESK.w * 2, h: DESK.h * 2 };
      const perRow = Math.max(
        1,
        Math.min(5, Math.ceil(Math.sqrt(podCount * 1.6)))
      );
      let left = seats;
      block = grid(podCount, perRow, pod, 70, 60, (x, y) => {
        const n = Math.min(4, left);
        left -= n;
        const spots = [
          [0, 0],
          [DESK.w, 0],
          [0, DESK.h],
          [DESK.w, DESK.h],
        ].slice(0, n);
        return spots.map(([dx, dy]) => piece('desk', x + dx, y + dy, DESK));
      });
      break;
    }
    case 'tables': {
      const tableCount = Math.ceil(seats / 4);
      const perRow = Math.max(
        1,
        Math.min(4, Math.ceil(Math.sqrt(tableCount * 1.4)))
      );
      block = grid(tableCount, perRow, TABLE, 80, 70, (x, y) => [
        piece('table-rect', x, y, TABLE),
      ]);
      break;
    }
    case 'horseshoe':
      block = horseshoe(seats);
      break;
  }
  const w = Math.min(
    MAX_ROOM.w,
    Math.max(800, snapTo(block.w + MARGIN * 2, 50))
  );
  const h = Math.min(
    MAX_ROOM.h,
    Math.max(450, snapTo(block.h + MARGIN + FRONT, 50))
  );
  const ox = (w - block.w) / 2;
  const oy = FRONT;
  const furniture = block.items.map((f) => ({
    ...f,
    x: Math.round(f.x + ox),
    y: Math.round(f.y + oy),
  }));
  if (req.teacherDesk !== false)
    furniture.unshift(
      piece('teacher-desk', w - MARGIN - TEACHER.w, 40, TEACHER)
    );
  return { furniture, room: { w, h } };
}
