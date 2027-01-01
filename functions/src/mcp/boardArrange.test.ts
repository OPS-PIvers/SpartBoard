import { describe, expect, it } from 'vitest';
import { intersection, type Rect } from '../shared/boardLayout/geometry';
import {
  MOST_ARRANGED,
  isDecoration,
  settle,
  tidyArranged,
} from './boardArrange';
import { fitProblems } from './boardFit';

const screen = { w: 1920, h: 1080 };
type Widget = Parameters<typeof tidyArranged>[0][number];

const widget = (
  id: string,
  type: string,
  rect: Rect,
  extra: Partial<Widget> = {}
): Widget => ({ id, type, ...rect, ...extra });

const rectOf = (w: Widget): Rect => ({
  x: w.x ?? 0,
  y: w.y ?? 0,
  w: w.w ?? 0,
  h: w.h ?? 0,
});

const overlapping = (widgets: readonly Widget[]) =>
  widgets.flatMap((a, i) =>
    widgets
      .slice(i + 1)
      .filter((b) => {
        const hit = intersection(rectOf(a), rectOf(b));
        return !!hit && hit.w > 2 && hit.h > 2;
      })
      .map((b) => `${a.id}-${b.id}`)
  );

describe('arranging around widgets that stay put', () => {
  const locked = widget(
    'locked',
    'scoreboard',
    { x: 660, y: 84, w: 600, h: 910 },
    { isLocked: true }
  );

  it('uses the space on both sides of a locked widget', () => {
    const { widgets } = tidyArranged(
      [
        locked,
        widget('left', 'time-tool', { x: 30, y: 200, w: 300, h: 250 }),
        widget('right', 'random', { x: 1400, y: 200, w: 300, h: 250 }),
      ],
      screen
    );
    const [stays, left, right] = widgets;
    expect(rectOf(stays)).toEqual(rectOf(locked));
    expect(left.x + left.w).toBeLessThanOrEqual(660);
    expect(right.x).toBeGreaterThanOrEqual(1260);
    expect(overlapping(widgets)).toEqual([]);
  });

  it('spreads new widgets over both sides when one side is too tight', () => {
    const fresh = ['a', 'b', 'c', 'd'].map((id) =>
      widget(id, 'time-tool', { x: 0, y: 0, w: 10, h: 10 })
    );
    const result = settle({
      widgets: [locked, ...fresh],
      added: new Map(fresh.map((w) => [w.id, {}])),
      byHand: new Set(),
      everything: false,
      screen,
    });
    const xs = Object.values(result.rects).map((r) => r.x);
    expect(result.small).toEqual([]);
    expect(Math.min(...xs)).toBeLessThan(660);
    expect(Math.max(...xs)).toBeGreaterThan(1200);
  });

  it('places nothing new when locked widgets fill the board', () => {
    const full = widget(
      'full',
      'embed',
      { x: 0, y: 0, w: 1920, h: 1080 },
      { isLocked: true }
    );
    const result = settle({
      widgets: [full, widget('n', 'clock', { x: 0, y: 0, w: 10, h: 10 })],
      added: new Map([['n', {}]]),
      byHand: new Set(),
      everything: false,
      screen,
    });
    expect(result).toMatchObject({ noRoom: true, rects: {} });
  });

  it.each([124, 150, 200])(
    'never gives a widget an impossible size in a %i px strip',
    (strip) => {
      const wall = widget(
        'wall',
        'embed',
        { x: 16, y: 84 + strip, w: 1888, h: 910 - strip },
        { isLocked: true }
      );
      const many = Array.from({ length: 17 }, (_, i) =>
        widget(`w${i}`, i % 2 ? 'text' : 'clock', {
          x: 20 + i * 100,
          y: 90,
          w: 90,
          h: 50,
        })
      );
      const { widgets } = tidyArranged([wall, ...many], screen);
      for (const w of widgets) {
        expect(w.w).toBeGreaterThan(0);
        expect(w.h).toBeGreaterThan(0);
        expect(w.wProp ?? 1).toBeGreaterThan(0);
        expect(w.hProp ?? 1).toBeGreaterThan(0);
      }
    }
  );

  it('moves nothing when locked widgets leave no room', () => {
    const full = widget(
      'full',
      'embed',
      { x: 0, y: 0, w: 1920, h: 1080 },
      { isLocked: true }
    );
    const mine = widget('m', 'clock', { x: 50, y: 50, w: 300, h: 150 });
    const result = settle({
      widgets: [full, mine],
      added: new Map(),
      byHand: new Set(),
      everything: true,
      screen,
    });
    expect(result).toMatchObject({ noRoom: true, rects: {} });
  });
});

describe('stickers', () => {
  const sticker = widget('s', 'sticker', { x: 900, y: 500, w: 120, h: 120 });

  it('stay where the teacher put them', () => {
    const { widgets } = tidyArranged(
      [sticker, widget('t', 'time-tool', { x: 30, y: 200, w: 300, h: 250 })],
      screen
    );
    expect(widgets[0]).toEqual(sticker);
    expect(widgets[1].w * widgets[1].h).toBeGreaterThan(400000);
    expect(isDecoration(sticker)).toBe(true);
  });

  it('are never called too small', () => {
    expect(
      fitProblems(
        {
          type: 'sticker',
          label: 'Sticker',
          rect: rectOf(sticker),
          config: {},
        },
        screen
      )
    ).toEqual([]);
  });
});

describe('a board with many widgets', () => {
  it.each([6, MOST_ARRANGED, 60])('tidies %i widgets in time', (count) => {
    const many = Array.from({ length: count }, (_, i) =>
      widget(`w${i}`, 'clock', {
        x: (i % 10) * 180,
        y: 90 + Math.floor(i / 10) * 140,
        w: 170,
        h: 120,
      })
    );
    const started = Date.now();
    const result = tidyArranged(many, screen);
    expect(result.widgets).toHaveLength(count);
    expect(result.arranged).toBe(count <= MOST_ARRANGED);
    expect(Date.now() - started).toBeLessThan(4000);
  });
});
