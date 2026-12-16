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

/** The virtual seating chart setting Claude sends instead of raw furniture. */
export const ROOM_LAYOUT_KEY = 'room_layout';

/** The virtual setting for a room drawn piece by piece, from a description or a photo of the real room. */
export const ROOM_PLAN_KEY = 'room_plan';

/** Room units per foot: a 100 x 80 desk is 2.5 ft by 2 ft. */
const UNITS_PER_FT = 40;
const MAX_PLAN_PIECES = 120;
const FRONT_SIDES = ['top', 'right', 'bottom', 'left'] as const;
const MIN_ROOM_FT = { w: 8, h: 6 };
const MAX_ROOM_FT = {
  w: MAX_ROOM.w / UNITS_PER_FT,
  h: MAX_ROOM.h / UNITS_PER_FT,
};

const ft = (units: number) => Math.round((units / UNITS_PER_FT) * 10) / 10;

/** What get_board_guide tells Claude about drawing a room piece by piece. */
export const SEATING_ROOM_PLAN_GUIDE = {
  setting: ROOM_PLAN_KEY,
  use: "Draw the teacher's real room: from a description, a sketch or a photo they share. Use room_layout instead for a standard layout.",
  shape: {
    width_ft: `Room width as drawn, left to right, ${MIN_ROOM_FT.w} to ${MAX_ROOM_FT.w} feet.`,
    length_ft: `Room length as drawn, top to bottom, ${MIN_ROOM_FT.h} to ${MAX_ROOM_FT.h} feet.`,
    front:
      'Optional. The wall with the main board: top (default), right, bottom or left.',
    pieces: `Up to ${MAX_PLAN_PIECES} pieces, each { type, x_ft, y_ft, width_ft?, length_ft?, rotation?, label? }. x_ft and y_ft are the piece's centre, in feet from the room's top-left corner. width_ft and length_ft default to the type's usual size. rotation is degrees clockwise (default 0). label is an optional short name, 40 characters at most.`,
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
    'From a photo: work out where the board is, count the desks and tables, and place every seat where it really is. Add shelves, counters, sinks, doors and windows the teacher would use to find their way around. Keep pieces from overlapping.',
    'Doors, windows and boards sit against a wall: rotate them 90 on the left and right walls.',
    'Tell the teacher what you placed and how many seats there are, and ask them to check it in the room editor.',
    'room_plan replaces every piece of furniture, like room_layout. It never places students.',
  ],
} as const;

/** What get_board_guide tells Claude about building a room (furniture only, never students: D18). */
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

/** Seating chart settings with room_plan turned into furniture, a room size and a front side. */
function expandRoomPlan(rest: Doc, spec: unknown): Doc {
  if (!isObject(spec))
    throw new SeatingRoomProblem('room_plan must be an object');
  const extra = Object.keys(spec).filter(
    (k) => !['width_ft', 'length_ft', 'front', 'pieces'].includes(k)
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
  if (!Array.isArray(spec.pieces) || spec.pieces.length > MAX_PLAN_PIECES)
    throw new SeatingRoomProblem(
      `room_plan.pieces must be a list of at most ${MAX_PLAN_PIECES} pieces`
    );
  const furniture = spec.pieces.map((raw, i) => {
    const at = `pieces[${i}]`;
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
    // Keep the piece inside the walls as it looks once turned.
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
    };
  });
  return { ...rest, furniture, room: { w, h }, frontSide: front };
}

/** Seating chart settings with room_layout or room_plan turned into furniture and a room size. */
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
  if (!(ROOM_LAYOUT_KEY in settings)) return settings;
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

/** Drops seats that point at furniture which is gone, so students show as needing a seat. */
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
  // The plan on screen no longer matches the seats, so it is no longer the active one.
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
