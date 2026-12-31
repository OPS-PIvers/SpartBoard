import { describe, expect, it } from 'vitest';
import {
  SKETCH_PICTURE_BUDGET,
  childPieces,
  createEmptySketch,
  parseSketch,
} from '@/functions/src/shared/sketch/parse';

const person = { uid: 'u1', email: 'a@example.com', name: 'A' };

describe('parseSketch', () => {
  it('round-trips a fresh Sketch', () => {
    const s = createEmptySketch('s1', person, 5);
    expect(parseSketch('s1', JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('keeps a Blank Frame', () => {
    const s = parseSketch('s1', {
      frames: [{ id: 'f1', content: { kind: 'shell', shell: 'blank' } }],
    });
    expect(s.frames[0].content).toEqual({ kind: 'shell', shell: 'blank' });
  });

  it('drops malformed parts and pieces in missing frames', () => {
    const s = parseSketch('s1', {
      frames: [{ id: 'f1', content: { kind: 'shell', shell: 'nope' } }, 7],
      pieces: [
        { id: 'p1', frameId: 'f1', kind: 'box' },
        { id: 'p2', frameId: 'gone', kind: 'box' },
        { id: 'p3', frameId: 'f1', kind: 'icon' },
        { id: 'p4', frameId: 'f1', kind: 'text', parentId: 'p2', text: 'Hi' },
        {
          id: 'p5',
          frameId: 'f1',
          kind: 'component',
          component: 'Button',
          props: { size: 'sm', bad: { x: 1 } },
        },
      ],
      instructions: [
        { id: 'i1', kind: 'note', text: 'Collapse below 300px' },
        { id: 'i2', kind: 'blob' },
      ],
      chosenFrameId: 'gone',
      status: 'weird',
    });
    expect(s.frames[0].content).toEqual({ kind: 'shell', shell: 'standard' });
    expect(s.pieces.map((p) => p.id)).toEqual(['p1', 'p4', 'p5']);
    expect(s.pieces[1]).toMatchObject({
      parentId: null,
      copy: { source: 'new' },
    });
    expect(s.pieces[2]).toMatchObject({ props: { size: 'sm' } });
    expect(s.instructions).toHaveLength(1);
    expect(s.chosenFrameId).toBeUndefined();
    expect(s.status).toBe('open');
  });

  it('reads note callout arrows and block arrow sizes', () => {
    const s = parseSketch('s1', {
      instructions: [
        {
          id: 'n',
          kind: 'note',
          text: 'Bigger',
          pointers: [{ x: 1, y: 2, pieceId: 'p' }, 'bad', { x: 'no' }],
        },
        {
          id: 'a',
          kind: 'arrow',
          toX: 9,
          thickness: 1,
          shaft: 3,
          head: 'x',
          color: 'bg-brand-blue-primary',
        },
        { id: 'b', kind: 'arrow', color: 'url(evil)' },
      ],
    });
    const [note, arrow, other] = s.instructions;
    expect(other).not.toHaveProperty('color');
    expect(note).toMatchObject({
      pointers: [
        { x: 1, y: 2, pieceId: 'p' },
        { x: 0, y: 0 },
      ],
    });
    expect(arrow).toMatchObject({
      thickness: 8,
      shaft: 0.95,
      color: 'bg-brand-blue-primary',
    });
    expect(arrow).not.toHaveProperty('head');
  });

  it('orders children within a parent', () => {
    const s = parseSketch('s1', {
      frames: [{ id: 'f1' }],
      pieces: [
        { id: 'b', frameId: 'f1', kind: 'box', order: 2 },
        { id: 'a', frameId: 'f1', kind: 'box', order: 1 },
        { id: 'c', frameId: 'f1', kind: 'line', parentId: 'a' },
      ],
    });
    expect(childPieces(s.pieces, 'f1', null).map((p) => p.id)).toEqual([
      'a',
      'b',
    ]);
    expect(childPieces(s.pieces, 'f1', 'a').map((p) => p.id)).toEqual(['c']);
  });
});

describe('parseSketch parent loops', () => {
  it('moves pieces on a parent loop to the top level', () => {
    const frame = {
      id: 'f',
      name: 'F',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      content: { kind: 'shell', shell: 'fill' },
    };
    const piece = (id: string, parentId: string | null) => ({
      id,
      frameId: 'f',
      parentId,
      order: 0,
      kind: 'box',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
    });
    const s = parseSketch('s', {
      frames: [frame],
      pieces: [piece('a', 'b'), piece('b', 'a'), piece('c', 'a')],
    });
    const by = new Map(s.pieces.map((p) => [p.id, p.parentId]));
    expect(by.get('a')).toBeNull();
    expect(by.get('b')).toBeNull();
    expect(by.get('c')).toBe('a');
  });
});

describe('text runs', () => {
  const read = (runs: unknown, text: string) =>
    parseSketch('s', {
      frames: [{ id: 'f1', x: 0, y: 0, w: 10, h: 10 }],
      pieces: [{ id: 'p', frameId: 'f1', kind: 'text', text, copy: {}, runs }],
    }).pieces[0];

  it('keeps runs that spell the text, with their own looks', () => {
    expect(
      read(
        [{ text: 'Bold' }, { text: ' word', style: { weight: 'font-bold' } }],
        'Bold word'
      )
    ).toMatchObject({
      runs: [
        { text: 'Bold' },
        { text: ' word', style: { weight: 'font-bold' } },
      ],
    });
  });

  it('drops runs once the text was changed', () => {
    expect(read([{ text: 'Old' }], 'New')).not.toHaveProperty('runs');
  });
});

describe('box pictures', () => {
  const read = (picture: unknown) =>
    parseSketch('s', {
      frames: [{ id: 'f1', x: 0, y: 0, w: 10, h: 10 }],
      pieces: [{ id: 'p', frameId: 'f1', kind: 'box', picture }],
    }).pieces[0];

  it('keeps an image data URL', () => {
    expect(read('data:image/png;base64,AAAA')).toMatchObject({
      picture: 'data:image/png;base64,AAAA',
    });
    expect(read('data:image/svg+xml;charset=utf-8,%3Csvg%3E')).toHaveProperty(
      'picture'
    );
  });

  it('drops a web address, another kind of data and anything too long', () => {
    expect(read('https://example.com/a.png')).not.toHaveProperty('picture');
    expect(read('data:text/html,<script>')).not.toHaveProperty('picture');
    expect(
      read(`data:image/png;base64,${'A'.repeat(40001)}`)
    ).not.toHaveProperty('picture');
  });

  it('keeps pictures in order until the Sketch is full', () => {
    const big = `data:image/png;base64,${'A'.repeat(39000)}`;
    const pieces = parseSketch('s', {
      frames: [{ id: 'f1', x: 0, y: 0, w: 10, h: 10 }],
      pieces: Array.from({ length: 20 }, (_, i) => ({
        id: `p${i}`,
        frameId: 'f1',
        kind: 'box',
        picture: big,
      })),
    }).pieces;
    const kept = pieces.filter((p) => p.kind === 'box' && p.picture).length;
    expect(kept).toBe(Math.floor(SKETCH_PICTURE_BUDGET / big.length));
    expect(pieces[0]).toHaveProperty('picture');
    expect(pieces[19]).not.toHaveProperty('picture');
  });
});
