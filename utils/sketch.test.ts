import { describe, expect, it } from 'vitest';
import { childPieces, createEmptySketch, parseSketch } from './sketch';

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
