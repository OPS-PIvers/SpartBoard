// Saved Seating Chart rooms: the teacher's own room list, the one the Room tab's Saved rooms shows on every board.
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ToolError, reserveWrite, type ToolContext } from './activity';
import {
  ROOM_LAYOUT_KEY,
  ROOM_PLAN_KEY,
  SeatingRoomProblem,
  expandRoomLayout,
} from './seatingRoom';
import {
  pieceSeats,
  renderRoomPicture,
  type RoomPiece,
} from './seatingRoomPicture';
import { CREATES, READ_ONLY, iso, run } from './toolKit';

/** Matches MAX_SAVED_ROOMS in components/widgets/SeatingChart/v2/useSavedRooms.ts. */
export const MAX_SAVED_ROOMS = 30;
const UNITS_PER_FT = 40;
const WHERE =
  'In SpartBoard, open any Seating Chart, choose Room, then pick it under Saved rooms. A new Seating Chart starts with the newest saved room.';

type Doc = Record<string, unknown>;

interface SavedRoom {
  id: string;
  name: string;
  room: { w: number; h: number };
  frontSide?: string;
  furniture: RoomPiece[];
  savedAt: number;
}

const profilePath = (uid: string) => `users/${uid}/userProfile/profile`;

const isObject = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every entry of the saved list as stored, so a write keeps ones this tool can't read. */
const rawRoomsOf = (profile: Doc | undefined): unknown[] => {
  const presets = profile?.savedWidgetPresets;
  const seating = isObject(presets) ? presets['seating-chart'] : undefined;
  const list: unknown = isObject(seating) ? seating.savedRooms : undefined;
  return Array.isArray(list) ? (list as unknown[]) : [];
};

const roomsOf = (profile: Doc | undefined): SavedRoom[] =>
  rawRoomsOf(profile).filter(
    (r): r is SavedRoom =>
      isObject(r) && typeof r.id === 'string' && Array.isArray(r.furniture)
  );

const ft = (units: number) => Math.round((units / UNITS_PER_FT) * 10) / 10;

/** A saved room as the room_plan Claude would send to make it again. */
const asPlan = (r: SavedRoom) => ({
  width_ft: ft(r.room.w),
  length_ft: ft(r.room.h),
  front: r.frontSide ?? 'top',
  pieces: r.furniture.map((f) => ({
    type: f.type,
    x_ft: ft(f.x + f.width / 2),
    y_ft: ft(f.y + f.height / 2),
    width_ft: ft(f.width),
    length_ft: ft(f.height),
    ...(f.rotation ? { rotation: f.rotation } : {}),
    ...(f.label ? { label: f.label } : {}),
    ...(typeof f.seats === 'number' ? { seats: f.seats } : {}),
  })),
});

const withPicture = (
  result: CallToolResult,
  png: Buffer | null
): CallToolResult =>
  result.isError || !png
    ? result
    : {
        content: [
          {
            type: 'image',
            data: png.toString('base64'),
            mimeType: 'image/png',
          },
          ...result.content,
        ],
      };

async function assertAccess(ctx: ToolContext): Promise<void> {
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  if (
    !(await isGlobalFeatureGranted(
      ctx.db,
      'seating-chart-v2',
      ctx.email,
      ctx.uid
    ))
  )
    throw new ToolError(
      "Saved rooms need the new Seating Chart editor, which this teacher doesn't have yet."
    );
}

export function registerSeatingRoomTools(
  server: McpServer,
  ctx: ToolContext
): void {
  server.registerTool(
    'list_seating_rooms',
    {
      title: 'List saved classroom rooms',
      description:
        "Lists the rooms saved to the teacher's Seating Chart: each room's id, name, size and seat count. Use get_seating_room to see one. Student names are never included.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () =>
      run('list_seating_rooms', ctx, async () => {
        await assertAccess(ctx);
        const snap = await ctx.db.doc(profilePath(ctx.uid)).get();
        const rooms = roomsOf(snap.data());
        return {
          rooms: rooms.map((r) => ({
            room_id: r.id,
            name: r.name,
            width_ft: ft(r.room.w),
            length_ft: ft(r.room.h),
            pieces: r.furniture.length,
            seats: r.furniture.reduce((n, p) => n + pieceSeats(p), 0),
            saved_at: iso(r.savedAt),
          })),
          where_to_find_them: WHERE,
        };
      })
  );

  server.registerTool(
    'get_seating_room',
    {
      title: 'Get a saved classroom room',
      description:
        'Returns one saved room as a room_plan (every piece in feet, ready to change and send back to save_seating_room with the same room_id) and a floor plan picture with each piece numbered in list order and its chairs.',
      inputSchema: { room_id: z.string().min(1).max(128) },
      annotations: READ_ONLY,
    },
    async ({ room_id }) => {
      let png: Buffer | null = null;
      const result = await run('get_seating_room', ctx, async () => {
        await assertAccess(ctx);
        const snap = await ctx.db.doc(profilePath(ctx.uid)).get();
        const room = roomsOf(snap.data()).find((r) => r.id === room_id);
        if (!room)
          throw new ToolError(
            'No saved room has that id. Call list_seating_rooms.'
          );
        const picture = renderRoomPicture({
          name: room.name,
          room: room.room,
          front: room.frontSide,
          furniture: room.furniture,
        });
        png = picture.png;
        return {
          room_id: room.id,
          name: room.name,
          seats: picture.seats,
          room_check: picture.check,
          room_plan: asPlan(room),
        };
      });
      return withPicture(result, png);
    }
  );

  server.registerTool(
    'save_seating_room',
    {
      title: 'Save a classroom room',
      description: `Saves a classroom room to the teacher's Seating Chart, so it shows under Saved rooms on every board. A new Seating Chart starts with the newest saved room. This is how to build a teacher's real room from a photo or a description: no board is needed. Send room_plan (read get_board_guide's seating-chart room_plan first) or room_layout. Pass room_id to replace a saved room. Returns a floor plan picture: compare it with the teacher's photo and fix what is off before you say it is done. Keeps up to ${MAX_SAVED_ROOMS} rooms. Never places students.`,
      inputSchema: {
        name: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .describe('The room name, such as "Room 204".'),
        room_id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe('A saved room to replace; leave out to save a new one.'),
        room_plan: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "The room drawn piece by piece, as in get_board_guide's room_plan."
          ),
        room_layout: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("A standard layout, as in get_board_guide's room_layout."),
      },
      annotations: CREATES,
    },
    async ({ name, room_id, room_plan, room_layout }) => {
      let png: Buffer | null = null;
      const result = await run('save_seating_room', ctx, async () => {
        if ((room_plan === undefined) === (room_layout === undefined))
          throw new ToolError('Send room_plan or room_layout, one of them.');
        await assertAccess(ctx);
        let built: Doc | undefined;
        try {
          built = expandRoomLayout(
            'seating-chart',
            room_plan !== undefined
              ? { [ROOM_PLAN_KEY]: room_plan }
              : { [ROOM_LAYOUT_KEY]: room_layout }
          );
        } catch (err) {
          if (err instanceof SeatingRoomProblem)
            throw new ToolError(err.message);
          throw err;
        }
        const furniture = (built?.furniture ?? []) as RoomPiece[];
        const size = built?.room as { w: number; h: number };
        const front =
          typeof built?.frontSide === 'string' ? built.frontSide : 'top';
        if (furniture.length === 0)
          throw new ToolError('A saved room needs at least one piece.');
        await reserveWrite(ctx);
        const ref = ctx.db.doc(profilePath(ctx.uid));
        const id = room_id ?? crypto.randomUUID();
        await ctx.db.runTransaction(async (tx) => {
          const data = (await tx.get(ref)).data();
          const raw = rawRoomsOf(data);
          const rooms = roomsOf(data);
          if (room_id && !rooms.some((r) => r.id === room_id))
            throw new ToolError(
              'No saved room has that id. Call list_seating_rooms.'
            );
          if (!room_id && raw.length >= MAX_SAVED_ROOMS)
            throw new ToolError(
              `The teacher already keeps ${MAX_SAVED_ROOMS} rooms. Ask which one to replace, then pass its room_id.`
            );
          const saved: SavedRoom = {
            id,
            name,
            room: size,
            frontSide: front,
            furniture,
            savedAt: Date.now(),
          };
          const next = room_id
            ? raw.map((r) => (isObject(r) && r.id === room_id ? saved : r))
            : [...raw, saved];
          tx.set(
            ref,
            { savedWidgetPresets: { 'seating-chart': { savedRooms: next } } },
            { merge: true }
          );
        });
        const picture = renderRoomPicture({
          name,
          room: size,
          front,
          furniture,
        });
        png = picture.png;
        return {
          room_id: id,
          name,
          seats: picture.seats,
          pieces: furniture.length,
          room_check:
            picture.check.length > 0
              ? picture.check
              : ['No overlaps and no tables almost touching.'],
          where_to_find_it: WHERE,
        };
      });
      return withPicture(result, png);
    }
  );
}
