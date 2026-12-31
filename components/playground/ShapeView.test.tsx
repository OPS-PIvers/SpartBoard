import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { ShapePiece } from '@/functions/src/shared/sketch/types';
import { parseSketch } from '@/functions/src/shared/sketch/parse';
import { ShapeView } from './ShapeView';
import { shapeEnds } from './shapeGeometry';
import { buildPiece } from './sketchOps';

const base = { id: 'p', frameId: 'f', parentId: null, order: 0, x: 0, y: 0 };

describe('shapeEnds', () => {
  it('runs each direction across its box', () => {
    expect(shapeEnds('right', 100, 20, 2)).toEqual([
      [2, 10],
      [98, 10],
    ]);
    expect(shapeEnds('up', 20, 100, 2)).toEqual([
      [10, 98],
      [10, 2],
    ]);
    expect(shapeEnds('down-left', 50, 40, 0)).toEqual([
      [50, 0],
      [0, 40],
    ]);
  });
});

describe('ShapeView', () => {
  it('fills closed shapes and strokes lines with token colors', () => {
    const ellipse = buildPiece({ kind: 'shape', shape: 'ellipse' }, base);
    const { container } = render(<ShapeView piece={ellipse as ShapePiece} />);
    const el = container.querySelector('ellipse');
    expect(el?.getAttribute('fill')).toBe('#ffffff');
    expect(el?.getAttribute('stroke')).toBe('#94a3b8');

    const arrow = buildPiece(
      {
        kind: 'shape',
        shape: 'arrow',
        direction: 'down',
        style: { border: 'border-brand-red' },
      },
      base
    );
    const r = render(<ShapeView piece={arrow as ShapePiece} />);
    expect(r.container.querySelector('line')?.getAttribute('stroke')).toBe(
      '#ad2122'
    );
    expect(r.container.querySelector('polygon')?.getAttribute('fill')).toBe(
      '#ad2122'
    );
  });

  it('still draws an arrow smaller than its head, inside its box', () => {
    const tiny = buildPiece(
      { kind: 'shape', shape: 'arrow', size: { w: 8, h: 24 } },
      base
    ) as ShapePiece;
    const { container } = render(
      <ShapeView piece={{ ...tiny, thickness: 10 }} />
    );
    const pts = (
      container.querySelector('polygon')?.getAttribute('points') ?? ''
    )
      .split(' ')
      .map((p) => p.split(',').map(Number));
    expect(pts).toHaveLength(3);
    for (const [x, y] of pts) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(24);
    }
    expect(new Set(pts.map((p) => p.join())).size).toBe(3);
  });

  it('keeps a shape through a save and reload', () => {
    const arrow = buildPiece(
      { kind: 'shape', shape: 'arrow', direction: 'up-right' },
      base
    );
    const back = parseSketch('s', {
      frames: [
        {
          id: 'f',
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          content: { kind: 'shell', shell: 'standard' },
        },
      ],
      pieces: [{ ...arrow, thickness: 4 }],
    }).pieces[0];
    expect(back).toEqual({ ...arrow, thickness: 4 });
  });
});
