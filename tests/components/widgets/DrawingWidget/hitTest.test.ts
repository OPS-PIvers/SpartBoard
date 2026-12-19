import { describe, it, expect } from 'vitest';
import {
  getBoundingBox,
  getHandlePositions,
  getStrokedBoundingBox,
  hitTestHandle,
  hitTestInk,
  hitTestInkObjects,
  hitTestObject,
  hitTestObjects,
  reverseRotatePoint,
  rotatePoint,
} from '@/components/widgets/DrawingWidget/hitTest';
import { measureTextObject } from '@/components/widgets/DrawingWidget/renderers/text';
import type {
  ArrowObject,
  DrawableObject,
  EllipseObject,
  ImageObject,
  LineObject,
  PathObject,
  RectObject,
  TextObject,
} from '@/types';

const rect = (overrides: Partial<RectObject> = {}): RectObject => ({
  id: 'r',
  kind: 'rect',
  z: 0,
  x: 10,
  y: 20,
  w: 100,
  h: 50,
  stroke: '#000',
  strokeWidth: 2,
  ...overrides,
});

const ellipse = (overrides: Partial<EllipseObject> = {}): EllipseObject => ({
  id: 'e',
  kind: 'ellipse',
  z: 0,
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  stroke: '#000',
  strokeWidth: 2,
  ...overrides,
});

const line = (overrides: Partial<LineObject> = {}): LineObject => ({
  id: 'l',
  kind: 'line',
  z: 0,
  x1: 0,
  y1: 0,
  x2: 100,
  y2: 100,
  stroke: '#000',
  strokeWidth: 4,
  ...overrides,
});

const arrow = (overrides: Partial<ArrowObject> = {}): ArrowObject => ({
  id: 'a',
  kind: 'arrow',
  z: 0,
  x1: 0,
  y1: 0,
  x2: 100,
  y2: 100,
  stroke: '#000',
  strokeWidth: 4,
  ...overrides,
});

const path = (overrides: Partial<PathObject> = {}): PathObject => ({
  id: 'p',
  kind: 'path',
  z: 0,
  points: [
    { x: 0, y: 0 },
    { x: 50, y: 50 },
    { x: 100, y: 100 },
  ],
  color: '#000',
  width: 4,
  ...overrides,
});

const text = (overrides: Partial<TextObject> = {}): TextObject => ({
  id: 't',
  kind: 'text',
  z: 0,
  x: 5,
  y: 5,
  w: 80,
  h: 20,
  content: 'hi',
  fontFamily: 'sans-serif',
  fontSize: 16,
  color: '#000',
  ...overrides,
});

const image = (overrides: Partial<ImageObject> = {}): ImageObject => ({
  id: 'i',
  kind: 'image',
  z: 0,
  x: 200,
  y: 200,
  w: 100,
  h: 80,
  src: 'about:blank',
  ...overrides,
});

describe('getBoundingBox', () => {
  it('returns the rect bbox directly', () => {
    expect(getBoundingBox(rect())).toEqual({ x: 10, y: 20, w: 100, h: 50 });
  });

  it('normalizes line endpoints into a positive-area bbox', () => {
    const out = getBoundingBox(line({ x1: 100, y1: 100, x2: 20, y2: 30 }));
    expect(out).toEqual({ x: 20, y: 30, w: 80, h: 70 });
  });

  it('derives a path bbox from its points', () => {
    const out = getBoundingBox(
      path({
        points: [
          { x: 5, y: 5 },
          { x: 50, y: -10 },
          { x: 25, y: 80 },
        ],
      })
    );
    expect(out).toEqual({ x: 5, y: -10, w: 45, h: 90 });
  });
});

describe('hitTestObject', () => {
  it('rect: hits inside, misses outside', () => {
    expect(hitTestObject(rect(), { x: 30, y: 30 })).toBe(true);
    expect(hitTestObject(rect(), { x: 200, y: 200 })).toBe(false);
  });

  it('ellipse: hits center, misses corner of bbox', () => {
    const e = ellipse({ x: 0, y: 0, w: 100, h: 50 });
    expect(hitTestObject(e, { x: 50, y: 25 })).toBe(true);
    expect(hitTestObject(e, { x: 1, y: 1 })).toBe(false);
  });

  it('line: hits within stroke tolerance, misses outside', () => {
    const l = line({ x1: 0, y1: 0, x2: 100, y2: 0, strokeWidth: 4 });
    expect(hitTestObject(l, { x: 50, y: 1 })).toBe(true);
    expect(hitTestObject(l, { x: 50, y: 10 })).toBe(false);
  });

  it('arrow: same stroke proximity as line', () => {
    const a = arrow({ x1: 0, y1: 0, x2: 100, y2: 0, strokeWidth: 4 });
    expect(hitTestObject(a, { x: 50, y: 2 })).toBe(true);
    expect(hitTestObject(a, { x: 50, y: 50 })).toBe(false);
  });

  it('path: hits along the stroke, misses far from segments', () => {
    const p = path();
    expect(hitTestObject(p, { x: 25, y: 25 })).toBe(true);
    expect(hitTestObject(p, { x: 500, y: 500 })).toBe(false);
  });

  it('text and image use bbox containment', () => {
    expect(hitTestObject(text(), { x: 10, y: 10 })).toBe(true);
    expect(hitTestObject(text(), { x: 200, y: 200 })).toBe(false);
    expect(hitTestObject(image(), { x: 220, y: 220 })).toBe(true);
    expect(hitTestObject(image(), { x: 10, y: 10 })).toBe(false);
  });
});

describe('hitTestObjects', () => {
  it('returns the top-most object when multiple are hit', () => {
    const lower = rect({ id: 'lower', z: 0 });
    const higher = rect({ id: 'higher', z: 5 });
    const objects: DrawableObject[] = [lower, higher];
    const hit = hitTestObjects(objects, { x: 30, y: 30 });
    expect(hit?.id).toBe('higher');
  });

  it('ignores eraser strokes so the object under them stays selectable', () => {
    const base = rect({ id: 'base', z: 0, x: 0, y: 0, w: 100, h: 100 });
    const eraser: PathObject = {
      id: 'eraser',
      kind: 'path',
      z: 1,
      points: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      color: 'eraser',
      width: 20,
    };
    expect(hitTestObject(eraser, { x: 50, y: 50 })).toBe(false);
    expect(hitTestObjects([base, eraser], { x: 50, y: 50 })?.id).toBe('base');
  });

  it('returns null when no object is hit', () => {
    const hit = hitTestObjects([rect()], { x: 500, y: 500 });
    expect(hit).toBeNull();
  });
});

describe('getHandlePositions', () => {
  it('places handles at the bbox corners and midpoints with rotation above', () => {
    const positions = getHandlePositions({ x: 0, y: 0, w: 100, h: 50 });
    expect(positions.nw).toEqual({ x: 0, y: 0 });
    expect(positions.ne).toEqual({ x: 100, y: 0 });
    expect(positions.se).toEqual({ x: 100, y: 50 });
    expect(positions.sw).toEqual({ x: 0, y: 50 });
    expect(positions.n).toEqual({ x: 50, y: 0 });
    expect(positions.s).toEqual({ x: 50, y: 50 });
    expect(positions.e).toEqual({ x: 100, y: 25 });
    expect(positions.w).toEqual({ x: 0, y: 25 });
    expect(positions.rotate.x).toBe(50);
    expect(positions.rotate.y).toBeLessThan(0);
  });
});

describe('hitTestHandle', () => {
  it('returns the corner handle when the pointer is over it', () => {
    const r = rect({ x: 0, y: 0, w: 100, h: 50 });
    expect(hitTestHandle(r, { x: 0, y: 0 }, 1)).toBe('nw');
    expect(hitTestHandle(r, { x: 100, y: 50 }, 1)).toBe('se');
  });

  it('returns null when the pointer is far from every handle', () => {
    const r = rect({ x: 0, y: 0, w: 100, h: 50 });
    expect(hitTestHandle(r, { x: 50, y: 25 }, 1)).toBeNull();
  });

  it('returns the rotation handle when the pointer is above the bbox top', () => {
    const r = rect({ x: 0, y: 0, w: 100, h: 50 });
    const handle = hitTestHandle(r, { x: 50, y: -24 }, 1);
    expect(handle).toBe('rotate');
  });

  it('hit-region scales with the canvas-to-CSS ratio (smaller scale = larger region)', () => {
    const r = rect({ x: 0, y: 0, w: 100, h: 50 });
    expect(hitTestHandle(r, { x: 12, y: 12 }, 1)).toBeNull();
    expect(hitTestHandle(r, { x: 12, y: 12 }, 0.5)).toBe('nw');
  });
});

describe('rotation helpers', () => {
  it('rotatePoint of identity (angle=0) returns the input point unchanged', () => {
    expect(rotatePoint({ x: 7, y: 3 }, { x: 0, y: 0 }, 0)).toEqual({
      x: 7,
      y: 3,
    });
  });

  it('rotatePoint of a non-finite angle is a no-op', () => {
    expect(rotatePoint({ x: 7, y: 3 }, { x: 0, y: 0 }, NaN)).toEqual({
      x: 7,
      y: 3,
    });
  });

  it('rotatePoint by 90° CW (PI/2 radians) maps (1,0) → (0,1) around the origin', () => {
    const out = rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, Math.PI / 2);
    expect(out.x).toBeCloseTo(0, 5);
    expect(out.y).toBeCloseTo(1, 5);
  });

  it('reverseRotatePoint is the inverse of rotatePoint', () => {
    const center = { x: 50, y: 25 };
    const original = { x: 80, y: 10 };
    const rotated = rotatePoint(original, center, 0.7);
    const back = reverseRotatePoint(rotated, center, 0.7);
    expect(back.x).toBeCloseTo(original.x, 5);
    expect(back.y).toBeCloseTo(original.y, 5);
  });
});

describe('hitTestObject with rotation', () => {
  it('rotated rect: a point inside the visual rotated shape hits even when outside the unrotated AABB', () => {
    const r = rect({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      rotation: Math.PI / 2,
    });
    expect(hitTestObject(r, { x: 25, y: -10 })).toBe(true);
    expect(hitTestObject(r, { x: 200, y: 200 })).toBe(false);
  });

  it('rotated rect: a point inside the unrotated AABB but outside the rotated shape MISSES', () => {
    const r = rect({
      x: -50,
      y: -50,
      w: 100,
      h: 100,
      rotation: Math.PI / 4,
    });
    expect(hitTestObject(r, { x: -49, y: -49 })).toBe(false);
    expect(hitTestObject(r, { x: 0, y: -70 })).toBe(true);
  });

  it('rotated text: bbox hit-test runs in the local frame', () => {
    const t = text({
      x: 0,
      y: 0,
      w: 80,
      h: 20,
      rotation: Math.PI / 2, // 90° rotation around center (40, 10)
    });
    expect(hitTestObject(t, { x: 40, y: 10 })).toBe(true);
    expect(hitTestObject(t, { x: 45, y: 35 })).toBe(true);
  });

  it('rotated ellipse: implicit-equation test runs in the local frame', () => {
    const e = ellipse({
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      rotation: Math.PI / 2,
    });
    expect(hitTestObject(e, { x: 50, y: 25 })).toBe(true);
    expect(hitTestObject(e, { x: 50, y: -20 })).toBe(true);
  });

  it('lines and arrows ignore obj.rotation (their geometry is endpoint-defined)', () => {
    const l = line({
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 0,
      strokeWidth: 4,
      rotation: Math.PI / 2,
    });
    expect(hitTestObject(l, { x: 50, y: 1 })).toBe(true);
    expect(hitTestObject(l, { x: 50, y: 60 })).toBe(false);
  });
});

describe('getHandlePositions with rotation', () => {
  it('rotates each handle around the bbox center when rotation is non-zero', () => {
    const positions = getHandlePositions(
      { x: 0, y: 0, w: 100, h: 50 },
      Math.PI / 2
    );
    expect(positions.nw.x).toBeCloseTo(75, 5);
    expect(positions.nw.y).toBeCloseTo(-25, 5);
    expect(positions.ne.x).toBeCloseTo(75, 5);
    expect(positions.ne.y).toBeCloseTo(75, 5);
  });

  it('returns the same positions as the unrotated call when rotation is zero', () => {
    const bbox = { x: 10, y: 20, w: 100, h: 50 };
    const a = getHandlePositions(bbox);
    const b = getHandlePositions(bbox, 0);
    expect(a).toEqual(b);
  });
});

describe('getStrokedBoundingBox', () => {
  it('widens a rect bbox by half the stroke width on each side', () => {
    const out = getStrokedBoundingBox(
      rect({ x: 10, y: 20, w: 100, h: 50, strokeWidth: 20 })
    );
    expect(out).toEqual({ x: 0, y: 10, w: 120, h: 70 });
  });

  it('widens an arrow bbox by the arrow head length (max of 12 or 3*strokeWidth)', () => {
    const out = getStrokedBoundingBox(
      arrow({ x1: 0, y1: 0, x2: 100, y2: 0, strokeWidth: 4 })
    );
    expect(out?.x).toBe(-12);
    expect(out?.y).toBe(-12);
    expect(out?.w).toBe(124);
    expect(out?.h).toBe(24);
  });

  it('returns null for an empty path', () => {
    const out = getStrokedBoundingBox(path({ points: [] }));
    expect(out).toBeNull();
  });

  it('expands rotated-bbox AABB so the dirty region covers the on-screen footprint', () => {
    const out = getStrokedBoundingBox(
      rect({
        x: 0,
        y: 0,
        w: 100,
        h: 50,
        strokeWidth: 0,
        rotation: Math.PI / 2,
      })
    );
    expect(out?.x).toBeCloseTo(25, 5);
    expect(out?.y).toBeCloseTo(-25, 5);
    expect(out?.w).toBeCloseTo(50, 5);
    expect(out?.h).toBeCloseTo(100, 5);
  });
});

describe('hitTestInk', () => {
  it('path: hits near a segment, misses inside the bbox off the stroke', () => {
    const p = path({
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
    });
    expect(hitTestInk(p, { x: 50, y: 5 })).toBe(true);
    expect(hitTestInk(p, { x: 30, y: 60 })).toBe(false);
    expect(hitTestObject(p, { x: 30, y: 60 })).toBe(false);
  });

  it('path: tolerance is max(width, 6)', () => {
    const thin = path({
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      width: 2,
    });
    expect(hitTestInk(thin, { x: 50, y: 6 })).toBe(true);
    expect(hitTestInk(thin, { x: 50, y: 7 })).toBe(false);
    const thick = path({
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      width: 20,
    });
    expect(hitTestInk(thick, { x: 50, y: 19 })).toBe(true);
  });

  it('path: a single-point dot is hittable', () => {
    expect(
      hitTestInk(path({ points: [{ x: 10, y: 10 }] }), { x: 12, y: 12 })
    ).toBe(true);
  });

  it('path: eraser strokes never hit', () => {
    expect(hitTestInk(path({ color: 'eraser' }), { x: 50, y: 50 })).toBe(false);
  });

  it('line: hits on the segment, misses off it inside the bbox', () => {
    expect(hitTestInk(line(), { x: 50, y: 52 })).toBe(true);
    expect(hitTestInk(line(), { x: 80, y: 20 })).toBe(false);
  });

  it('arrow: the head counts as ink', () => {
    const a = arrow({ x1: 0, y1: 0, x2: 100, y2: 0, strokeWidth: 6 });
    const bare = line({ x1: 0, y1: 0, x2: 100, y2: 0, strokeWidth: 6 });
    expect(hitTestInk(a, { x: 86, y: 8 })).toBe(true);
    expect(hitTestInk(bare, { x: 86, y: 8 })).toBe(false);
    expect(hitTestInk(a, { x: 86, y: 8.5 })).toBe(false);
  });

  it('arrow: the start head counts only when drawn', () => {
    const a = arrow({ x1: 0, y1: 0, x2: 100, y2: 0, strokeWidth: 6 });
    expect(hitTestInk(a, { x: 14, y: 8 })).toBe(false);
    expect(hitTestInk({ ...a, startHead: true }, { x: 14, y: 8 })).toBe(true);
  });

  it('rect: outline hits, unfilled interior misses', () => {
    const r = rect();
    expect(hitTestInk(r, { x: 12, y: 45 })).toBe(true);
    expect(hitTestInk(r, { x: 7, y: 45 })).toBe(true);
    expect(hitTestInk(r, { x: 60, y: 45 })).toBe(false);
    expect(hitTestObject(r, { x: 60, y: 45 })).toBe(true);
    expect(hitTestInk(r, { x: 60, y: 100 })).toBe(false);
  });

  it('rect: filled interior hits', () => {
    expect(hitTestInk(rect({ fill: '#f00' }), { x: 60, y: 45 })).toBe(true);
  });

  it('ellipse: outline hits, unfilled interior and corners miss', () => {
    const e = ellipse();
    expect(hitTestInk(e, { x: 1, y: 25 })).toBe(true);
    expect(hitTestInk(e, { x: 50, y: 49 })).toBe(true);
    expect(hitTestInk(e, { x: 50, y: 25 })).toBe(false);
    expect(hitTestInk(e, { x: 3, y: 3 })).toBe(false);
  });

  it('ellipse: filled interior hits', () => {
    expect(hitTestInk(ellipse({ fill: '#0f0' }), { x: 50, y: 25 })).toBe(true);
  });

  it('text: hits the glyph box, misses the rest of a wide box', () => {
    const t = text({ w: 400, h: 100 });
    const glyphs = measureTextObject(t);
    expect(hitTestInk(t, { x: t.x + 2, y: t.y + 2 })).toBe(true);
    expect(
      hitTestInk(t, { x: t.x + glyphs.w - 1, y: t.y + glyphs.h - 1 })
    ).toBe(true);
    expect(hitTestInk(t, { x: t.x + glyphs.w + 20, y: t.y + 5 })).toBe(false);
    expect(hitTestInk(t, { x: t.x + 5, y: t.y + glyphs.h + 20 })).toBe(false);
    expect(hitTestObject(t, { x: t.x + glyphs.w + 20, y: t.y + 5 })).toBe(true);
  });

  it('text: wrapped content grows the glyph box downward', () => {
    const t = text({
      content: 'one two three four five six',
      w: 60,
      h: 20,
      wrap: true,
    });
    const glyphs = measureTextObject(t);
    expect(glyphs.h).toBeGreaterThan(20);
    expect(hitTestInk(t, { x: t.x + 5, y: t.y + glyphs.h - 2 })).toBe(true);
  });

  it('text: a rotated glyph box hits at its rotated position', () => {
    const t = text({
      x: 0,
      y: 0,
      w: 200,
      h: 20,
      content: 'hi',
      rotation: Math.PI,
    });
    const glyphs = measureTextObject(t);
    expect(hitTestInk(t, { x: 200 - 2, y: 20 - 2 })).toBe(true);
    expect(hitTestInk(t, { x: 2, y: 2 })).toBe(false);
    expect(glyphs.w).toBeLessThan(100);
  });

  it('text: a sticky note hits anywhere on the note', () => {
    const t = text({ w: 180, h: 180, sticky: { fill: '#fde68a' } });
    expect(hitTestInk(t, { x: 170, y: 170 })).toBe(true);
    expect(hitTestInk(t, { x: 190, y: 190 })).toBe(false);
  });

  it('image: hits inside the box only', () => {
    expect(hitTestInk(image(), { x: 250, y: 240 })).toBe(true);
    expect(hitTestInk(image(), { x: 310, y: 240 })).toBe(false);
  });

  it('rotated rect: outline follows the rotation', () => {
    const r = rect({ x: 0, y: 0, w: 100, h: 20, rotation: Math.PI / 2 });
    expect(hitTestInk(r, { x: 40, y: 10 })).toBe(true);
    expect(hitTestInk(r, { x: 50, y: 10 })).toBe(false);
    expect(hitTestInk(r, { x: 90, y: 10 })).toBe(false);
  });

  it('hitTestInkObjects returns the top-most mark and skips bbox-only hits', () => {
    const under = rect({ id: 'under', z: 0, fill: '#fff' });
    const over = rect({ id: 'over', z: 5 });
    expect(hitTestInkObjects([over, under], { x: 60, y: 45 })?.id).toBe(
      'under'
    );
    expect(hitTestInkObjects([under, over], { x: 12, y: 45 })?.id).toBe('over');
    expect(hitTestInkObjects([over], { x: 60, y: 45 })).toBeNull();
  });
});
