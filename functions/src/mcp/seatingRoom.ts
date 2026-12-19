import {
  FURNITURE,
  FURNITURE_TYPES,
  MAX_LAYOUT_SEATS,
  MAX_ROOM,
  ROOM_LAYOUT_IDS,
  buildRoomLayout,
  type RoomLayoutId,
} from './seatingLayouts.gen';

type Doc = Record<string, unknown>;

export const ROOM_LAYOUT_KEY = 'room_layout';

export const ROOM_PLAN_KEY = 'room_plan';

const UNITS_PER_FT = 40;
const MAX_PLAN_PIECES = 120;
const FRONT_SIDES = ['top', 'right', 'bottom', 'left'] as const;
const MIN_ROOM_FT = { w: 8, h: 6 };
const MAX_ROOM_FT = {
  w: MAX_ROOM.w / UNITS_PER_FT,
  h: MAX_ROOM.h / UNITS_PER_FT,
};

const DEFAULT_CELL_FT = 2.5;
const SKETCH_KEYS = ['type', 'seats', 'label'];

const ft = (units: number) => Math.round((units / UNITS_PER_FT) * 10) / 10;

export const SEATING_ROOM_PLAN_GUIDE = {
  setting: ROOM_PLAN_KEY,
  use: "Draw the teacher's real room: from a description, a sketch or a photo they share. Draw every table and desk with sketch, never with x_ft and y_ft, so tables pushed together really touch; pieces is for the board, doors, windows and anything else against a wall. Send it to save_seating_room, which keeps it in the teacher's Saved rooms for every Seating Chart; don't make a board just to show a room. It also works as a Seating widget setting on a board. Use room_layout instead for a standard layout.",
  shape: {
    width_ft: `Room width as drawn, left to right, ${MIN_ROOM_FT.w} to ${MAX_ROOM_FT.w} feet.`,
    length_ft: `Room length as drawn, top to bottom, ${MIN_ROOM_FT.h} to ${MAX_ROOM_FT.h} feet.`,
    front:
      'Optional. The wall with the main board: top (default), right, bottom or left.',
    sketch: `The easiest way to draw tables, desks and anything else square on the floor: { cell_ft?, rows, key? }. rows is a top-down drawing of the room as text, one string per row of floor cells, each cell_ft feet square (default ${DEFAULT_CELL_FT}). "." is empty floor. Every other letter is one piece: all the cells with that letter are its footprint, so they must form one filled rectangle. Different letters next to each other are pieces that touch. A letter with no key entry is a table-rect if it covers 2 or more cells and a desk if it covers 1. key maps a letter to { type?, seats?, label? }: set seats to the chairs at each table, and give any other type there. A taller-than-wide piece is turned 90 for you. Row 0 is the top wall. Put boards, doors and windows in pieces: they sit against a wall.`,
    pieces: `Optional with a sketch. Up to ${MAX_PLAN_PIECES} pieces, each { type, x_ft, y_ft, width_ft?, length_ft?, rotation?, label?, seats? }. x_ft and y_ft are the piece's centre, in feet from the room's top-left corner. width_ft and length_ft default to the type's usual size. rotation is degrees clockwise (default 0). label is an optional short name, 40 characters at most. seats is how many students sit at that table, 1 to 12, when it differs from the type's usual number (count the chairs in the photo).`,
  },
  types: Object.fromEntries(
    FURNITURE_TYPES.map((t) => [
      t,
      `${ft(FURNITURE[t].w)} x ${ft(FURNITURE[t].h)} ft, ${
        FURNITURE[t].seats === 0
          ? 'nobody sits here'
          : FURNITURE[t].seats === 1
            ? 'seats 1'
            : `seats ${FURNITURE[t].seats}`
      }`,
    ])
  ),
  notes: [
    'From a photo, work in this order. 1: Find the camera: which wall it faces and which wall has the main board (that is front). 2: Undo the perspective in your head. Tables farther away look smaller and narrower, and the edges of rectangle tables seen at an angle look slanted or curved. Assume every table is the same plain rectangle unless the photo clearly shows round, bean or trapezoid tops from above. 3: Find the groups of tables pushed together. For each group, count its tables, say which way each long side runs, and say which edge of which table touches which. Use the chairs: each chair sits at one table edge, and chairs facing each other share a table. 4: Write that top-down description out in a short list before you build anything. 5: Draw it with sketch, one letter per table, so touching tables share an edge. 6: Compare the floor plan picture in the result with your list and the photo, and fix what is off.',
    'Rooms are rarely random. Groups usually repeat or mirror each other across an aisle, and tables line up in straight runs. If your groups come out different sizes or at odd angles, look again.',
    'A group at the edge of the photo or far from the camera is often cut off, squashed or hidden behind chairs. Read it from the clearest group: if it has about as many chairs and the same table ends showing, draw it as the same shape, mirrored when it sits on the other side of the room, and tell the teacher you did.',
    'After saving, show the teacher the floor plan picture, say the groups you saw in one line each, and ask what to change. Save again with the same room_id to fix it.',
    'Set seats on each table to the chairs at it. Add the board, the teacher desk, shelves, counters, sinks and doors.',
    'In pieces, tables pushed together must touch edge to edge. Pieces less than 1 ft apart are pushed together for you; anything farther stays apart as an aisle.',
    'Trapezoid tables in a row usually alternate: rotation 0, then 180, then 0, so the slanted ends fit together. Flipped neighbours sit 0.74 of a table width apart, centre to centre (3.7 ft for the usual 5 ft table). Draw them with pieces, not sketch.',
    "Use the room's real proportions from the photo, never the widget's shape: the widget fits whatever room you draw.",
    'Every result shows a floor plan picture of the room with each piece numbered in list order and its chairs. Compare it with the photo, then fix what is off before you tell the teacher it is done.',
    'Doors, windows and boards sit against a wall: rotate them 90 on the left and right walls.',
    'Tell the teacher what you placed and how many seats there are, and ask them to check it in the room editor.',
    'room_plan replaces every piece of furniture, like room_layout. It never places students.',
  ],
} as const;

export const SEATING_ROOM_GUIDE = {
  setting: ROOM_LAYOUT_KEY,
  shape: {
    layout: ROOM_LAYOUT_IDS,
    seats: `Number of students to seat, 1 to ${MAX_LAYOUT_SEATS}. Tables seat 4 each.`,
    columns: 'Optional. Desks across for rows and pairs, 1 to 12 (default 6).',
    teacher_desk: 'Optional. false leaves out the teacher desk (default true).',
  },
  layouts: {
    rows: 'Single desks in rows facing the front.',
    pairs: 'Desks side by side in twos.',
    pods: 'Groups of 4 desks pushed together.',
    horseshoe: 'Desks along the back and both sides, open to the front.',
    tables: 'Rectangle tables of 4.',
  },
  notes: [
    'room_layout replaces every piece of furniture and sizes the room to fit. The front of the room is the top.',
    "To draw the teacher's own room, with any furniture in any place, use room_plan instead.",
    'For small changes after that, send `furniture` with the pieces from get_board, keeping each id. Room units: a desk is 100 x 80.',
    'Replacing furniture clears the seats of students already placed on the old pieces. If get_board shows the chart in use, check with the teacher first.',
    'Claude never places students. The teacher seats them in SpartBoard with Fill seats or by dragging.',
  ],
} as const;

export class SeatingRoomProblem extends Error {}

const isObject = (value: unknown): value is Doc =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const whole = (value: unknown, lo: number, hi: number, name: string) => {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < lo ||
    value > hi
  )
    throw new SeatingRoomProblem(
      `room_layout.${name} must be a whole number from ${lo} to ${hi}`
    );
  return value;
};

const feet = (value: unknown, lo: number, hi: number, name: string): number => {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < lo ||
    value > hi
  )
    throw new SeatingRoomProblem(
      `room_plan.${name} must be a number from ${lo} to ${hi}`
    );
  return value;
};

const PUSH_GAP = UNITS_PER_FT;

export const TRAPEZOID_NEST = 0.26;

interface Placed {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export function pushTogether<T extends Placed>(furniture: T[]): T[] {
  const out = furniture.map((f) => ({ ...f }));
  const square = (f: Placed) => f.rotation % 90 === 0;
  const seated = (f: Placed) =>
    (FURNITURE[f.type as (typeof FURNITURE_TYPES)[number]]?.seats ?? 0) > 0;
  const box = (f: Placed) => {
    const turned = f.rotation % 180 === 90;
    const w = turned ? f.height : f.width;
    const h = turned ? f.width : f.height;
    const cx = f.x + f.width / 2;
    const cy = f.y + f.height / 2;
    return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
  };
  for (let pass = 0; pass < 3; pass++)
    for (let i = 0; i < out.length; i++)
      for (let j = 0; j < out.length; j++) {
        if (i === j) continue;
        const a = out[i];
        const b = out[j];
        if (!seated(a) || !seated(b) || !square(a) || !square(b)) continue;
        const p = box(a);
        const q = box(b);
        const oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
        const ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
        const nests =
          a.type === 'table-trapezoid' &&
          b.type === 'table-trapezoid' &&
          Math.abs(a.rotation - b.rotation) % 360 === 180;
        const nest = nests ? TRAPEZOID_NEST * Math.min(a.width, b.width) : 0;
        const turned = a.rotation % 180 === 90;
        const gapRight = q.x0 - p.x1 + (turned ? 0 : nest);
        const gapDown = q.y0 - p.y1 + (turned ? nest : 0);
        if (
          gapRight > 0 &&
          gapRight < PUSH_GAP + nest &&
          oy > 0.4 * Math.min(p.y1 - p.y0, q.y1 - q.y0)
        )
          b.x = Math.round(b.x - gapRight);
        else if (
          gapDown > 0 &&
          gapDown < PUSH_GAP + nest &&
          ox > 0.4 * Math.min(p.x1 - p.x0, q.x1 - q.x0)
        )
          b.y = Math.round(b.y - gapDown);
      }
  return out;
}

interface SketchPiece extends Doc {
  letter: string;
}

export function sketchPieces(
  sketch: unknown,
  roomW: number,
  roomH: number
): SketchPiece[] {
  if (!isObject(sketch))
    throw new SeatingRoomProblem('room_plan.sketch must be an object');
  const extra = Object.keys(sketch).filter(
    (k) => !['cell_ft', 'rows', 'key'].includes(k)
  );
  if (extra.length > 0)
    throw new SeatingRoomProblem(
      `room_plan.sketch has no ${extra.map((k) => `\`${k}\``).join(', ')}`
    );
  const cell =
    sketch.cell_ft === undefined
      ? DEFAULT_CELL_FT
      : feet(sketch.cell_ft, 0.5, 10, 'sketch.cell_ft');
  const rows = sketch.rows;
  if (
    !Array.isArray(rows) ||
    rows.length === 0 ||
    !rows.every((r) => typeof r === 'string')
  )
    throw new SeatingRoomProblem(
      'room_plan.sketch.rows must be a list of text rows'
    );
  const lines: string[] = rows;
  const cols = Math.max(...lines.map((r) => r.length));
  if (cols * cell > roomW + 0.01 || lines.length * cell > roomH + 0.01)
    throw new SeatingRoomProblem(
      `room_plan.sketch is ${cols} by ${lines.length} cells of ${cell} ft, bigger than the ${roomW} by ${roomH} ft room. Make the room bigger, the cells smaller or the sketch shorter.`
    );
  const key = sketch.key ?? {};
  if (!isObject(key))
    throw new SeatingRoomProblem('room_plan.sketch.key must be an object');
  const boxes = new Map<
    string,
    { c0: number; c1: number; r0: number; r1: number; n: number }
  >();
  lines.forEach((line, r) =>
    [...line].forEach((ch, c) => {
      if (ch === '.' || ch === ' ') return;
      if (!/^[A-Za-z0-9]$/.test(ch))
        throw new SeatingRoomProblem(
          `room_plan.sketch row ${r} uses "${ch}". Use "." for floor and a letter or digit for each piece.`
        );
      const b = boxes.get(ch);
      if (b) {
        b.c0 = Math.min(b.c0, c);
        b.c1 = Math.max(b.c1, c);
        b.r0 = Math.min(b.r0, r);
        b.r1 = Math.max(b.r1, r);
        b.n += 1;
      } else boxes.set(ch, { c0: c, c1: c, r0: r, r1: r, n: 1 });
    })
  );
  for (const k of Object.keys(key))
    if (!boxes.has(k))
      throw new SeatingRoomProblem(
        `room_plan.sketch.key has "${k}", which isn't in the sketch`
      );
  return [...boxes.entries()].map(([letter, b]) => {
    const across = b.c1 - b.c0 + 1;
    const down = b.r1 - b.r0 + 1;
    if (across * down !== b.n)
      throw new SeatingRoomProblem(
        `room_plan.sketch letter ${letter} isn't one filled rectangle. Give each piece its own letter.`
      );
    const extra0 = key[letter];
    if (extra0 !== undefined && !isObject(extra0))
      throw new SeatingRoomProblem(
        `room_plan.sketch.key.${letter} must be an object`
      );
    const extraKeys = Object.keys(extra0 ?? {}).filter(
      (k) => !SKETCH_KEYS.includes(k)
    );
    if (extraKeys.length > 0)
      throw new SeatingRoomProblem(
        `room_plan.sketch.key.${letter} has no ${extraKeys.map((k) => `\`${k}\``).join(', ')}`
      );
    const tall = down > across;
    return {
      letter,
      type: b.n > 1 ? 'table-rect' : 'desk',
      ...(extra0 ?? {}),
      x_ft: ((b.c0 + b.c1 + 1) / 2) * cell,
      y_ft: ((b.r0 + b.r1 + 1) / 2) * cell,
      width_ft: (tall ? down : across) * cell,
      length_ft: (tall ? across : down) * cell,
      rotation: tall ? 90 : 0,
    };
  });
}

function expandRoomPlan(rest: Doc, spec: unknown): Doc {
  if (!isObject(spec))
    throw new SeatingRoomProblem('room_plan must be an object');
  const extra = Object.keys(spec).filter(
    (k) => !['width_ft', 'length_ft', 'front', 'pieces', 'sketch'].includes(k)
  );
  if (extra.length > 0)
    throw new SeatingRoomProblem(
      `room_plan has no ${extra.map((k) => `\`${k}\``).join(', ')}`
    );
  const w = Math.round(
    feet(spec.width_ft, MIN_ROOM_FT.w, MAX_ROOM_FT.w, 'width_ft') * UNITS_PER_FT
  );
  const h = Math.round(
    feet(spec.length_ft, MIN_ROOM_FT.h, MAX_ROOM_FT.h, 'length_ft') *
      UNITS_PER_FT
  );
  const front = spec.front ?? 'top';
  if (!(FRONT_SIDES as readonly unknown[]).includes(front))
    throw new SeatingRoomProblem(
      `room_plan.front must be one of ${FRONT_SIDES.join(', ')}`
    );
  const listed = spec.pieces ?? (spec.sketch === undefined ? null : []);
  if (!Array.isArray(listed))
    throw new SeatingRoomProblem(
      'room_plan needs a sketch, a list of pieces, or both'
    );
  const sketched =
    spec.sketch === undefined
      ? []
      : sketchPieces(spec.sketch, w / UNITS_PER_FT, h / UNITS_PER_FT);
  const all: unknown[] = [...sketched, ...(listed as unknown[])];
  if (all.length > MAX_PLAN_PIECES)
    throw new SeatingRoomProblem(
      `room_plan can hold at most ${MAX_PLAN_PIECES} pieces`
    );
  const furniture = all.map((input, i) => {
    const raw =
      i < sketched.length
        ? Object.fromEntries(
            Object.entries(sketched[i]).filter(([k]) => k !== 'letter')
          )
        : input;
    const at =
      i < sketched.length
        ? `sketch letter ${sketched[i].letter}`
        : `pieces[${i - sketched.length}]`;
    if (!isObject(raw))
      throw new SeatingRoomProblem(`room_plan.${at} must be an object`);
    const bad = Object.keys(raw).filter(
      (k) =>
        ![
          'type',
          'x_ft',
          'y_ft',
          'width_ft',
          'length_ft',
          'rotation',
          'label',
          'seats',
        ].includes(k)
    );
    if (bad.length > 0)
      throw new SeatingRoomProblem(
        `room_plan.${at} has no ${bad.map((k) => `\`${k}\``).join(', ')}`
      );
    const type = raw.type;
    if (
      typeof type !== 'string' ||
      !(FURNITURE_TYPES as readonly string[]).includes(type)
    )
      throw new SeatingRoomProblem(
        `room_plan.${at}.type must be one of ${FURNITURE_TYPES.join(', ')}`
      );
    const spec0 = FURNITURE[type as (typeof FURNITURE_TYPES)[number]];
    const pw = Math.round(
      raw.width_ft === undefined
        ? spec0.w
        : feet(raw.width_ft, 0.3, MAX_ROOM_FT.w, `${at}.width_ft`) *
            UNITS_PER_FT
    );
    const ph = Math.round(
      raw.length_ft === undefined
        ? spec0.h
        : feet(raw.length_ft, 0.3, MAX_ROOM_FT.h, `${at}.length_ft`) *
            UNITS_PER_FT
    );
    const cx = feet(raw.x_ft, 0, w / UNITS_PER_FT, `${at}.x_ft`) * UNITS_PER_FT;
    const cy = feet(raw.y_ft, 0, h / UNITS_PER_FT, `${at}.y_ft`) * UNITS_PER_FT;
    const turn =
      raw.rotation === undefined
        ? 0
        : Math.round(feet(raw.rotation, -360, 360, `${at}.rotation`));
    const rotation = ((turn % 360) + 360) % 360;
    if (
      raw.label !== undefined &&
      (typeof raw.label !== 'string' || raw.label.length > 40)
    )
      throw new SeatingRoomProblem(
        `room_plan.${at}.label must be text of 40 characters at most`
      );
    if (
      raw.seats !== undefined &&
      (typeof raw.seats !== 'number' ||
        !Number.isInteger(raw.seats) ||
        raw.seats < 1 ||
        raw.seats > 12 ||
        FURNITURE[type as (typeof FURNITURE_TYPES)[number]].seats === 0)
    )
      throw new SeatingRoomProblem(
        `room_plan.${at}.seats must be a whole number from 1 to 12, on a piece students sit at`
      );
    const rad = (rotation * Math.PI) / 180;
    const hw =
      (pw * Math.abs(Math.cos(rad)) + ph * Math.abs(Math.sin(rad))) / 2;
    const hh =
      (pw * Math.abs(Math.sin(rad)) + ph * Math.abs(Math.cos(rad))) / 2;
    const inside = (c: number, half: number, size: number) =>
      half * 2 >= size ? size / 2 : Math.min(Math.max(c, half), size - half);
    return {
      id: crypto.randomUUID(),
      type,
      x: Math.round(inside(cx, hw, w) - pw / 2),
      y: Math.round(inside(cy, hh, h) - ph / 2),
      width: pw,
      height: ph,
      rotation,
      ...(raw.label ? { label: raw.label } : {}),
      ...(typeof raw.seats === 'number' ? { seats: raw.seats } : {}),
    };
  });
  return {
    ...rest,
    furniture: pushTogether(furniture),
    room: { w, h },
    frontSide: front,
  };
}

const MIN_PIECE_SIZE = 1;
const MAX_RAW_PIECES = 2000;
const MIN_ROOM = {
  w: MIN_ROOM_FT.w * UNITS_PER_FT,
  h: MIN_ROOM_FT.h * UNITS_PER_FT,
};

const within = (value: unknown, lo: number, hi: number): boolean =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= lo &&
  value <= hi;

function assertRawRoom(settings: Doc): void {
  if ('room' in settings) {
    const room = settings.room;
    if (
      !isObject(room) ||
      !within(room.w, MIN_ROOM.w, MAX_ROOM.w) ||
      !within(room.h, MIN_ROOM.h, MAX_ROOM.h)
    )
      throw new SeatingRoomProblem(
        `room needs w from ${MIN_ROOM.w} to ${MAX_ROOM.w} and h from ${MIN_ROOM.h} to ${MAX_ROOM.h}`
      );
  }
  if (!('furniture' in settings)) return;
  const furniture = settings.furniture;
  if (!Array.isArray(furniture))
    throw new SeatingRoomProblem('furniture must be a list of pieces');
  if (furniture.length > MAX_RAW_PIECES)
    throw new SeatingRoomProblem(
      `furniture can hold at most ${MAX_RAW_PIECES} pieces`
    );
  furniture.forEach((piece: unknown, i) => {
    if (
      !isObject(piece) ||
      !within(piece.x, -MAX_ROOM.w, MAX_ROOM.w * 2) ||
      !within(piece.y, -MAX_ROOM.h, MAX_ROOM.h * 2) ||
      !within(piece.width, MIN_PIECE_SIZE, MAX_ROOM.w) ||
      !within(piece.height, MIN_PIECE_SIZE, MAX_ROOM.h) ||
      (piece.rotation !== undefined &&
        piece.rotation !== null &&
        !within(piece.rotation, -360, 360))
    )
      throw new SeatingRoomProblem(
        `furniture[${i}] needs x from ${-MAX_ROOM.w} to ${MAX_ROOM.w * 2}, y from ${-MAX_ROOM.h} to ${MAX_ROOM.h * 2}, width from ${MIN_PIECE_SIZE} to ${MAX_ROOM.w}, height from ${MIN_PIECE_SIZE} to ${MAX_ROOM.h} and rotation from -360 to 360`
      );
  });
}

export function expandRoomLayout(
  type: string,
  settings: Doc | undefined
): Doc | undefined {
  if (!settings) return settings;
  if (ROOM_PLAN_KEY in settings) {
    if (type !== 'seating-chart')
      throw new SeatingRoomProblem('room_plan is only for a Seating widget');
    const { [ROOM_PLAN_KEY]: plan, ...rest } = settings;
    if (ROOM_LAYOUT_KEY in rest || 'furniture' in rest || 'room' in rest)
      throw new SeatingRoomProblem(
        'send room_plan on its own, without room_layout, furniture or room'
      );
    return expandRoomPlan(rest, plan);
  }
  if (!(ROOM_LAYOUT_KEY in settings)) {
    if (type === 'seating-chart') assertRawRoom(settings);
    return settings;
  }
  if (type !== 'seating-chart')
    throw new SeatingRoomProblem('room_layout is only for a Seating widget');
  const { [ROOM_LAYOUT_KEY]: spec, ...rest } = settings;
  if ('furniture' in rest || 'room' in rest)
    throw new SeatingRoomProblem(
      'send room_layout or furniture and room, not both'
    );
  if (!isObject(spec))
    throw new SeatingRoomProblem('room_layout must be an object');
  const layout = spec.layout;
  if (
    typeof layout !== 'string' ||
    !(ROOM_LAYOUT_IDS as readonly string[]).includes(layout)
  )
    throw new SeatingRoomProblem(
      `room_layout.layout must be one of ${ROOM_LAYOUT_IDS.join(', ')}`
    );
  const unknownKeys = Object.keys(spec).filter(
    (k) => !['layout', 'seats', 'columns', 'teacher_desk'].includes(k)
  );
  if (unknownKeys.length > 0)
    throw new SeatingRoomProblem(
      `room_layout has no ${unknownKeys.map((k) => `\`${k}\``).join(', ')}`
    );
  if (spec.teacher_desk !== undefined && typeof spec.teacher_desk !== 'boolean')
    throw new SeatingRoomProblem(
      'room_layout.teacher_desk must be true or false'
    );
  const built = buildRoomLayout({
    layout: layout as RoomLayoutId,
    seats: whole(spec.seats, 1, MAX_LAYOUT_SEATS, 'seats'),
    columns:
      spec.columns === undefined
        ? undefined
        : whole(spec.columns, 1, 12, 'columns'),
    teacherDesk: spec.teacher_desk !== false,
  });
  return { ...rest, furniture: built.furniture, room: built.room };
}

export function pruneSeats(config: Doc): Doc {
  if (!Array.isArray(config.furniture)) return config;
  const ids = new Set(
    config.furniture.filter(isObject).map((f) => String(f.id))
  );
  const keep = (seats: unknown): Doc =>
    isObject(seats)
      ? Object.fromEntries(
          Object.entries(seats).filter(
            ([, seat]) => typeof seat === 'string' && ids.has(seat)
          )
        )
      : {};
  const out: Doc = { ...config, activePlanId: null };
  if (isObject(config.assignments)) out.assignments = keep(config.assignments);
  if (isObject(config.assignmentsByClass))
    out.assignmentsByClass = Object.fromEntries(
      Object.entries(config.assignmentsByClass).map(([cls, seats]) => [
        cls,
        keep(seats),
      ])
    );
  return out;
}
