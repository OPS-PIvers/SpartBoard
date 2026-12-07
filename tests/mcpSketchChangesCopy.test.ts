import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { writeGenerated } from './helpers/writeGenerated';
import { pieceChanges, piecesFingerprint } from '@/utils/sketchChanges';
import * as copy from '@/functions/src/mcp/sketchChanges.gen';
import type { SketchPiece } from '@/types/sketch';

const SOURCE = 'utils/sketchChanges.ts';
const FILE = resolve(process.cwd(), 'functions/src/mcp/sketchChanges.gen.ts');

const generated = () => {
  const text = readFileSync(resolve(process.cwd(), SOURCE), 'utf8');
  const from = "} from '@/types/sketch';";
  // The only import is the Sketch types, which the connector mirrors in sketchTypes.ts.
  if (text.split('\nimport ').length !== 2 || !text.includes(from))
    throw new Error(`${SOURCE} may only import types from @/types/sketch`);
  return [
    `// Generated from ${SOURCE} by tests/mcpSketchChangesCopy.test.ts; rerun it with UPDATE_SKETCH_CHANGES_COPY=1.`,
    text.replace(/^\/\/ .*\n/, '').replace(from, "} from './sketchTypes';"),
  ].join('\n');
};

describe('connector sketch changes copy', () => {
  it('matches utils/sketchChanges.ts (UPDATE_SKETCH_CHANGES_COPY=1 rewrites it)', async () => {
    const text = generated();
    if (process.env.UPDATE_SKETCH_CHANGES_COPY) {
      await writeGenerated(FILE, text);
      return;
    }
    const config = await resolveConfig(FILE);
    const expected = await format(text, { ...config, filepath: FILE });
    expect(readFileSync(FILE, 'utf8')).toBe(expected);
  });

  it('lists changes exactly like the app', () => {
    const base: SketchPiece[] = [
      {
        id: 'a',
        frameId: 'f',
        parentId: null,
        order: 0,
        x: 0,
        y: 0,
        w: 100,
        h: 40,
        kind: 'text',
        text: 'Hot lunch',
        copy: { source: 'new' },
      },
    ];
    const now: SketchPiece[] = [
      { ...base[0], x: 10, text: 'Hot Lunch' } as SketchPiece,
    ];
    expect(copy.pieceChanges(base, now)).toEqual(pieceChanges(base, now));
    expect(copy.piecesFingerprint(now)).toBe(piecesFingerprint(now));
  });
});
