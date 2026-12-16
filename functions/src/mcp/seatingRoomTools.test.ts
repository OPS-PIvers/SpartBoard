import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ToolContext } from './activity';
import { registerSeatingRoomTools } from './seatingRoomTools';

const granted = vi.hoisted(() => ({ on: true }));
vi.mock('../featureGrant', () => ({
  isGlobalFeatureGranted: vi.fn(() => Promise.resolve(granted.on)),
}));
vi.mock('./activity', async (orig) => ({
  ...(await orig<typeof import('./activity')>()),
  reserveWrite: vi.fn(() => Promise.resolve()),
}));

type Data = Record<string, unknown>;

function fakeDb(profile?: Data) {
  const store: { profile?: Data } = { profile };
  const ref = {
    get: () =>
      Promise.resolve({ exists: !!store.profile, data: () => store.profile }),
  };
  const db = {
    doc: () => ref,
    runTransaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        get: () => ref.get(),
        set: (_: unknown, value: Data) => {
          // Merge one level deep, as the real write does for these maps.
          const presets = {
            ...((store.profile?.savedWidgetPresets as Data) ?? {}),
            ...(value.savedWidgetPresets as Data),
          };
          store.profile = { ...store.profile, savedWidgetPresets: presets };
        },
      }),
  };
  return { db, store };
}

async function connect(db: unknown) {
  const server = new McpServer({ name: 't', version: '1' });
  registerSeatingRoomTools(server, {
    db,
    uid: 'u1',
    email: 'u1@example.org',
    grantId: 'g',
  } as unknown as ToolContext);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'c', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const plan = {
  width_ft: 30,
  length_ft: 24,
  front: 'top',
  pieces: [
    { type: 'table-trapezoid', x_ft: 6, y_ft: 12 },
    { type: 'table-trapezoid', x_ft: 11, y_ft: 12, rotation: 180 },
    { type: 'table-rect', x_ft: 20, y_ft: 12, seats: 2 },
  ],
};

describe('saved seating rooms', () => {
  it('saves a room to the Saved rooms list and returns its floor plan', async () => {
    const { db, store } = fakeDb();
    const client = await connect(db);
    const res = (await client.callTool({
      name: 'save_seating_room',
      arguments: { name: 'Room 204', room_plan: plan },
    })) as { content: { type: string; text?: string }[] };
    expect(res.content[0].type).toBe('image');
    const out = JSON.parse(res.content[1].text ?? '{}') as {
      seats: number;
      room_id: string;
    };
    expect(out.seats).toBe(8);
    const rooms = (
      (store.profile?.savedWidgetPresets as Data)['seating-chart'] as Data
    ).savedRooms as Data[];
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ id: out.room_id, name: 'Room 204' });

    const again = (await client.callTool({
      name: 'get_seating_room',
      arguments: { room_id: out.room_id },
    })) as { content: { type: string; text?: string }[] };
    const got = JSON.parse(again.content[1].text ?? '{}') as {
      room_plan: { pieces: { seats?: number }[] };
    };
    expect(got.room_plan.pieces).toHaveLength(3);
    expect(got.room_plan.pieces[2].seats).toBe(2);
  });

  it('replaces a saved room by id and keeps the others', async () => {
    const { db, store } = fakeDb({
      savedWidgetPresets: {
        'seating-chart': {
          savedRooms: [
            {
              id: 'r1',
              name: 'Old',
              room: { w: 800, h: 600 },
              furniture: [],
              savedAt: 1,
            },
            {
              id: 'r2',
              name: 'Keep',
              room: { w: 800, h: 600 },
              furniture: [],
              savedAt: 2,
            },
          ],
        },
      },
    });
    const client = await connect(db);
    await client.callTool({
      name: 'save_seating_room',
      arguments: { name: 'New', room_id: 'r1', room_plan: plan },
    });
    const rooms = (
      (store.profile?.savedWidgetPresets as Data)['seating-chart'] as Data
    ).savedRooms as Data[];
    expect(rooms.map((r) => r.name)).toEqual(['New', 'Keep']);
  });

  it('needs the new Seating Chart editor', async () => {
    granted.on = false;
    const client = await connect(fakeDb().db);
    const res = (await client.callTool({
      name: 'save_seating_room',
      arguments: { name: 'Room', room_plan: plan },
    })) as { isError?: boolean };
    expect(res.isError).toBe(true);
    granted.on = true;
  });
});
