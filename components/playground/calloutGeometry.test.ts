import { describe, expect, it } from 'vitest';
import {
  adjustArrow,
  arrowFrame,
  arrowPolygon,
  insideNote,
  noteEdgePoint,
  rotateArrow,
  textAngle,
  widenArrow,
  type ArrowIns,
  type NoteIns,
} from './calloutGeometry';

const note: NoteIns = {
  id: 'n',
  kind: 'note',
  x: 0,
  y: 0,
  w: 200,
  h: 100,
  text: '',
};
const arrow: ArrowIns = {
  id: 'a',
  kind: 'arrow',
  x: 0,
  y: 0,
  toX: 200,
  toY: 0,
  thickness: 100,
  shaft: 0.5,
  head: 60,
};

describe('note callouts', () => {
  it('starts a callout arrow where the line to the tip leaves the box', () => {
    expect(noteEdgePoint(note, { x: 100, y: 300 })).toEqual({ x: 100, y: 100 });
    expect(noteEdgePoint(note, { x: 500, y: 50 })).toEqual({ x: 200, y: 50 });
  });

  it('knows when a tip is dragged back into the box', () => {
    expect(insideNote(note, { x: 10, y: 10 })).toBe(true);
    expect(insideNote(note, { x: 210, y: 10 })).toBe(false);
  });
});

describe('block arrows', () => {
  it('draws the shaft and head from the saved sizes', () => {
    const pts = arrowPolygon(arrowFrame(arrow));
    expect(pts.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([
      [0, -25],
      [140, -25],
      [140, -50],
      [200, 0],
      [140, 50],
      [140, 25],
      [0, 25],
    ]);
  });

  it('rotates about the middle and keeps the length', () => {
    const r = rotateArrow(arrow, { x: 300, y: 0 }, false);
    expect(r).toMatchObject({ x: 100, y: -100, toX: 100, toY: 100 });
  });

  it('snaps rotation to 15 degrees with Shift', () => {
    const r = rotateArrow(arrow, { x: 300, y: -10 }, true);
    expect(r.x).toBe(100);
    expect(r.toX).toBe(100);
  });

  it('sets head length and shaft width from the yellow handle', () => {
    expect(adjustArrow(arrow, { x: 120, y: -40 })).toMatchObject({
      head: 80,
      shaft: 0.8,
    });
  });

  it('sets the width from a side handle', () => {
    expect(widenArrow(arrow, { x: 100, y: 70 }).thickness).toBe(140);
  });

  it('keeps text upright on an arrow pointing left', () => {
    expect(textAngle(Math.PI)).toBeCloseTo(2 * Math.PI);
    expect(textAngle(0.2)).toBe(0.2);
  });
});
