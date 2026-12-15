import {
  MAX_LAYOUT_SEATS,
  ROOM_LAYOUT_IDS,
  buildRoomLayout,
  type RoomLayoutId,
} from './seatingLayouts.gen';

type Doc = Record<string, unknown>;

/** The virtual seating chart setting Claude sends instead of raw furniture. */
export const ROOM_LAYOUT_KEY = 'room_layout';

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

/** Seating chart settings with room_layout turned into furniture and a room size. */
export function expandRoomLayout(
  type: string,
  settings: Doc | undefined
): Doc | undefined {
  if (!settings || !(ROOM_LAYOUT_KEY in settings)) return settings;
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
