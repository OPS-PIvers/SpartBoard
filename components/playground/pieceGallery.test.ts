import { describe, it, expect } from 'vitest';
import { GALLERY } from './pieceGallery';
import { PIECE_MANIFEST, PIECE_NAMES } from '@/config/pieceManifest';

describe('Playground gallery', () => {
  it('offers every shared component Piece somewhere', () => {
    const offered = new Set(
      GALLERY.flatMap((c) =>
        c.tiles.flatMap((t) =>
          t.spec.kind === 'component' ? [t.spec.component] : []
        )
      )
    );
    expect(PIECE_NAMES.filter((n) => !offered.has(n))).toEqual([]);
  });

  it('uses unique tile ids and real props', () => {
    const ids = GALLERY.flatMap((c) => c.tiles.map((t) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of GALLERY.flatMap((c) => c.tiles)) {
      if (t.spec.kind !== 'component' || !t.spec.props) continue;
      const names: string[] = PIECE_MANIFEST[t.spec.component].props.map(
        (p) => p.name
      );
      expect(
        Object.keys(t.spec.props).filter((k) => !names.includes(k))
      ).toEqual([]);
    }
  });
});

describe('parseDroppedPiece', () => {
  it('accepts a gallery spec and refuses anything else', async () => {
    const { parseDroppedPiece } = await import('./pieceGallery');
    const { GALLERY, startPieceDrag } = await import('./pieceGallery');
    for (const t of GALLERY.flatMap((c) => c.tiles)) {
      let raw = '';
      startPieceDrag(
        {
          dataTransfer: {
            setData: (_: string, d: string) => {
              raw = d;
            },
          } as unknown as DataTransfer,
        },
        t.spec
      );
      expect(parseDroppedPiece(raw)).toEqual(t.spec);
    }
    expect(parseDroppedPiece('{"kind":"component","component":"Nope"}')).toBe(
      null
    );
    expect(parseDroppedPiece('{"kind":"box","size":{"w":"wide","h":4}}')).toBe(
      null
    );
    expect(parseDroppedPiece('not json')).toBe(null);
    expect(parseDroppedPiece('{"kind":"icon","icon":"Star"}')).toEqual({
      kind: 'icon',
      icon: 'Star',
    });
    expect(parseDroppedPiece('{"kind":"icon","icon":"Nope"}')).toBe(null);
    expect(
      parseDroppedPiece(
        '{"kind":"component","component":"Button","props":{"x":1}}'
      )
    ).toBe(null);
  });
});
