import { describe, expect, it } from 'vitest';
import type { SketchFrame } from '@/functions/src/shared/sketch/types';
import {
  besideFrames,
  frameSpot,
  FRAME_GAP,
  labelRoom,
} from './framePlacement';
import { addFrame, addWidgetFrame } from './sketchOps';
import { createEmptySketch } from '@/functions/src/shared/sketch/parse';

const frame = (x: number, y: number, w: number, h: number): SketchFrame =>
  ({ id: `${x},${y}`, x, y, w, h }) as SketchFrame;

const clear = (
  a: { x: number; y: number; w: number; h: number },
  b: SketchFrame
) =>
  a.x + a.w + FRAME_GAP <= b.x ||
  b.x + b.w + FRAME_GAP <= a.x ||
  a.y + a.h + FRAME_GAP <= b.y ||
  b.y + b.h + FRAME_GAP <= a.y;

describe('frameSpot', () => {
  const frames = [frame(0, 0, 400, 300), frame(480, 0, 1228, 780)];

  it('keeps the spot beside the last Frame when it is in view', () => {
    const area = { rect: { x: -100, y: -500, w: 4000, h: 2000 }, zoom: 0.3 };
    expect(frameSpot(frames, { w: 400, h: 300 }, area)).toEqual(
      besideFrames(frames)
    );
  });

  it('lands in view, clear of every Frame, when the spot beside is off screen', () => {
    const area = { rect: { x: -1000, y: -400, w: 2000, h: 1600 }, zoom: 0.5 };
    const size = { w: 400, h: 300 };
    const spot = frameSpot(frames, size, area);
    const r = { ...spot, ...size };
    expect(r.x).toBeGreaterThanOrEqual(area.rect.x);
    expect(r.y).toBeGreaterThanOrEqual(area.rect.y);
    expect(r.x + r.w).toBeLessThanOrEqual(area.rect.x + area.rect.w);
    expect(r.y + r.h).toBeLessThanOrEqual(area.rect.y + area.rect.h);
    for (const f of frames) expect(clear(r, f)).toBe(true);
  });

  it('covers the view and stays clear when the Frame is bigger than the view', () => {
    const area = { rect: { x: 2000, y: 2000, w: 600, h: 400 }, zoom: 2 };
    const size = { w: 1180, h: 700 };
    const spot = frameSpot(frames, size, area);
    expect(spot.x).toBeLessThanOrEqual(area.rect.x);
    expect(spot.x + size.w).toBeGreaterThanOrEqual(area.rect.x + area.rect.w);
    for (const f of frames) expect(clear({ ...spot, ...size }, f)).toBe(true);
  });

  it('falls back to the spot beside with no view', () => {
    expect(frameSpot(frames, { w: 10, h: 10 })).toEqual(besideFrames(frames));
  });
});

describe('adding Frames in view', () => {
  it('places a Shell Frame and a widget Frame inside the view', () => {
    let s = addFrame(
      createEmptySketch(
        's',
        { uid: 'u', email: 'a@example.com', name: 'A' },
        1
      ),
      'library'
    ).sketch;
    s = addFrame(s, 'library').sketch;
    const area = { rect: { x: -3000, y: -1000, w: 2400, h: 2000 }, zoom: 0.4 };
    for (const r of [
      addFrame(s, 'blank', undefined, area),
      addWidgetFrame(s, 'poll', area),
    ]) {
      const f = r.sketch.frames.find((x) => x.id === r.frameId);
      expect(f).toBeDefined();
      if (!f) continue;
      expect(f.x).toBeGreaterThanOrEqual(area.rect.x);
      expect(f.x + f.w).toBeLessThanOrEqual(area.rect.x + area.rect.w);
      for (const o of s.frames) expect(clear(f, o)).toBe(true);
    }
  });
});

describe('labelRoom', () => {
  const a = { ...frame(0, 0, 400, 300), id: 'a' };
  const b = { ...frame(480, 0, 1228, 780), id: 'b' };
  const below = { ...frame(600, 1000, 400, 300), id: 'c' };

  it('reaches up to the next Frame on the same row', () => {
    expect(labelRoom([a, b], a, 0.2)).toBe(480 * 0.2 - 12);
  });

  it('is never less than the Frame and has no limit with nothing beside it', () => {
    expect(labelRoom([a, b], a, 1)).toBe(468);
    expect(labelRoom([a, b, below], b, 0.2)).toBe(Infinity);
  });
});
