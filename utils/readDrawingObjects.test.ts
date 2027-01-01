import { describe, expect, it } from 'vitest';
import type { DrawableObject } from '@/types';
import { readDrawingObjects } from './readDrawingObjects';

const docOf = (id: string, data: unknown) => ({ id, data: () => data });

const member = { authorUid: 'member', z: 1 };
const valid: Record<DrawableObject['kind'], Record<string, unknown>> = {
  path: { points: [{ x: 0, y: 1 }], color: '#000', width: 4 },
  rect: { x: 0, y: 0, w: 0, h: -4, stroke: '#000', strokeWidth: 0 },
  ellipse: { x: 0, y: 0, w: 9, h: 9, stroke: '#000', strokeWidth: 1 },
  line: { x1: 0, y1: 0, x2: 1, y2: 1, stroke: '#000', strokeWidth: 1 },
  arrow: { x1: 0, y1: 0, x2: 1, y2: 1, stroke: '#000', strokeWidth: 1 },
  text: {
    x: 0,
    y: 0,
    w: 9,
    h: 9,
    content: '',
    fontFamily: 'sans',
    fontSize: 12,
    color: '#000',
    sticky: { fill: '#ff0' },
  },
  image: { x: 0, y: 0, w: 9, h: 9, src: 'https://example.com/a.png' },
};

describe('readDrawingObjects', () => {
  it('reads the id from the document and sorts by z', () => {
    const read = readDrawingObjects([
      docOf('real', { ...valid.rect, kind: 'rect', id: 'forged', z: 2 }),
      docOf('first', { ...valid.rect, kind: 'rect', z: 1 }),
    ]);
    expect(read.map((o) => o.id)).toEqual(['first', 'real']);
  });

  it.each(Object.entries(valid))(
    'keeps a collaborator’s %s and drops it with any field missing or wrong',
    (kind, fields) => {
      const whole = { ...member, ...fields, kind };
      expect(readDrawingObjects([docOf('a', whole)])).toEqual([
        { ...whole, id: 'a' },
      ]);
      for (const key of ['kind', 'z', ...Object.keys(fields)]) {
        if (key === 'sticky') continue;
        const { [key]: _dropped, ...missing } = whole as Record<
          string,
          unknown
        >;
        expect(readDrawingObjects([docOf('a', missing)])).toEqual([]);
        expect(
          readDrawingObjects([docOf('a', { ...whole, [key]: { bad: true } })])
        ).toEqual([]);
      }
    }
  );

  it.each([
    ['a null point', { ...valid.path, kind: 'path', points: [null] }],
    ['a point off the number line', { ...valid.path, points: [{ x: NaN }] }],
    ['a rotation that is text', { ...valid.rect, kind: 'rect', rotation: '9' }],
    ['a fill that is a map', { ...valid.rect, kind: 'rect', fill: {} }],
    ['a sticky with no fill', { ...valid.text, kind: 'text', sticky: {} }],
    ['an unknown kind', { ...valid.rect, kind: 'script' }],
  ])('drops a collaborator’s object with %s', (_what, fields) => {
    expect(readDrawingObjects([docOf('a', { ...member, ...fields })])).toEqual(
      []
    );
  });

  it('never drops an object with no author', () => {
    expect(readDrawingObjects([docOf('old', { kind: 'path', z: 0 })])).toEqual([
      { id: 'old', kind: 'path', z: 0 },
    ]);
  });
});
