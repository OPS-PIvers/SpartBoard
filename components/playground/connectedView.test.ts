import { describe, expect, it } from 'vitest';
import { createEmptySketch, parseSketch } from '@/utils/sketch';
import type { Sketch, SketchFrame } from '@/types/sketch';
import { addFrame, addWidgetFrame, openConnectedView } from './sketchOps';
import { contextGroups } from './contextMenuItems';

const person = { uid: 'u', email: 'a@example.com', name: 'A' };
const base = (): Sketch => createEmptySketch('s', person, 1);
const frame = (s: Sketch, id: string): SketchFrame => {
  const f = s.frames.find((x) => x.id === id);
  if (!f) throw new Error(`no frame ${id}`);
  return f;
};

describe('openConnectedView', () => {
  it('adds a live widget Frame beside the source that replays the click', () => {
    const w = addWidgetFrame(base(), 'time-tool');
    const right = addFrame(w.sketch, 'blank');
    const src = frame(right.sketch, w.frameId);
    const other = frame(right.sketch, right.frameId);
    const r = openConnectedView(
      right.sketch,
      w.frameId,
      { x: 206.4, y: 336.9 },
      'Start'
    );
    const made = frame(r.sketch, r.frameId);
    expect(made.name).toBe('Start');
    expect(made.x).toBe(src.x + src.w + 80);
    expect(made.content).toMatchObject({
      kind: 'widget',
      widgetType: 'time-tool',
      clicks: [{ x: 206, y: 337 }],
    });
    expect(made.content.kind === 'widget' && made.content.unpack).toBeFalsy();
    // The source stays as it is; a Frame to its right moves clear.
    expect(r.sketch.frames.find((f) => f.id === w.frameId)).toEqual(src);
    const moved = frame(r.sketch, other.id);
    if (other.x > src.x) expect(moved.x).toBe(other.x + made.w + 80);
    // A second step keeps the first click first.
    const again = openConnectedView(
      r.sketch,
      r.frameId,
      { x: 1, y: 2 },
      'Next'
    );
    const next = frame(again.sketch, again.frameId);
    expect(next.content.kind === 'widget' && next.content.clicks).toEqual([
      { x: 206, y: 337 },
      { x: 1, y: 2 },
    ]);
    // The saved clicks survive a reload.
    const reloaded = parseSketch('s', JSON.parse(JSON.stringify(again.sketch)));
    expect(
      reloaded.frames.find((f) => f.id === again.frameId)?.content
    ).toEqual(next.content);
  });

  it('leaves a Shell Frame alone', () => {
    const f = addFrame(base(), 'blank');
    expect(
      openConnectedView(f.sketch, f.frameId, { x: 1, y: 1 }, 'x').sketch
    ).toBe(f.sketch);
  });

  it('puts Open connected view first in the menu only when a button leads somewhere', () => {
    expect(
      contextGroups('frame', {
        canReplace: false,
        canLayer: false,
        canOpenView: true,
      })[0]
    ).toEqual(['open-view']);
    expect(
      contextGroups('pieces', {
        canReplace: true,
        canLayer: true,
        canOpenView: true,
      })[0]
    ).toEqual(['open-view']);
    expect(
      contextGroups('frame', { canReplace: false, canLayer: false }).flat()
    ).not.toContain('open-view');
  });
});
