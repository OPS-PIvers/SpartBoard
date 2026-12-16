import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { writeGenerated } from './helpers/writeGenerated';
import { buildRoomLayout } from '@/components/widgets/SeatingChart/v2/roomLayouts';
import * as copy from '@/functions/src/mcp/seatingLayouts.gen';

const SOURCE = 'components/widgets/SeatingChart/v2/roomLayouts.ts';
const FILE = resolve(process.cwd(), 'functions/src/mcp/seatingLayouts.gen.ts');
const FROM = "import type { FurnitureItem } from '@/types';";
const LOCAL = `interface FurnitureItem {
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
}`;

const generated = () => {
  const text = readFileSync(resolve(process.cwd(), SOURCE), 'utf8');
  // The only import is FurnitureItem, which the copy declares itself.
  if (text.split('\nimport ').length !== 2 || !text.includes(FROM))
    throw new Error(`${SOURCE} may only import the FurnitureItem type`);
  return [
    `// Generated from ${SOURCE} by tests/mcpSeatingLayoutsCopy.test.ts; rerun it with UPDATE_SEATING_LAYOUTS_COPY=1.`,
    text.replace(/^\/\/ .*\n/, '').replace(FROM, LOCAL),
  ].join('\n');
};

const withoutIds = (r: ReturnType<typeof buildRoomLayout>) => ({
  room: r.room,
  furniture: r.furniture.map(({ id: _id, ...rest }) => rest),
});

describe('connector seating layouts copy', () => {
  it('matches roomLayouts.ts (UPDATE_SEATING_LAYOUTS_COPY=1 rewrites it)', async () => {
    const text = generated();
    if (process.env.UPDATE_SEATING_LAYOUTS_COPY) {
      await writeGenerated(FILE, text);
      return;
    }
    const config = await resolveConfig(FILE);
    const expected = await format(text, { ...config, filepath: FILE });
    expect(readFileSync(FILE, 'utf8')).toBe(expected);
  });

  it('builds the same rooms as the app', () => {
    for (const layout of copy.ROOM_LAYOUT_IDS) {
      const req = { layout, seats: 27, columns: 6, teacherDesk: true };
      expect(withoutIds(copy.buildRoomLayout(req))).toEqual(
        withoutIds(buildRoomLayout(req))
      );
    }
  });
});
