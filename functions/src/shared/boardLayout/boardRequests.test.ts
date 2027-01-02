import { describe, expect, it } from 'vitest';
import { arrange, fitInOpenSpace, type ArrangeItem } from './arrange';
import { contentArea, intersection, type Rect } from './geometry';
import { widgetSize } from './widgetSizes';

const SCREENS = {
  board: { w: 1920, h: 1080 },
  laptop: { w: 1366, h: 768 },
};

const w = (type: string, extra: Partial<ArrangeItem> = {}): ArrangeItem => ({
  id: type,
  type,
  ...extra,
});

const REQUESTS: Record<string, ArrangeItem[]> = {
  'timer, name picker and instructions': [
    w('text', { main: true }),
    w('time-tool'),
    w('random'),
  ],
  'morning arrival': [
    w('text', { main: true }),
    w('clock'),
    w('weather'),
    w('lunchCount'),
  ],
  'independent work time': [
    w('text', { main: true }),
    w('time-tool'),
    w('sound'),
  ],
  'exit ticket': [w('qr', { main: true }), w('text'), w('time-tool')],
  'partner debate': [w('text', { main: true }), w('time-tool'), w('poll')],
  'math stations': [w('stations', { main: true }), w('time-tool'), w('text')],
  'test day': [w('text', { main: true }), w('clock'), w('time-tool')],
  'review game': [w('scoreboard', { main: true }), w('dice'), w('time-tool')],
  'just a big timer': [w('time-tool', { main: true })],
  'video and discussion': [w('embed', { main: true }), w('text')],
  'lab day with jobs': [
    w('checklist', { main: true }),
    w('time-tool'),
    w('random'),
    w('text'),
  ],
  'daily schedule': [w('schedule', { main: true }), w('clock'), w('text')],
};

const inside = (rect: Rect, area: Rect) =>
  rect.x >= area.x - 1 &&
  rect.y >= area.y - 1 &&
  rect.x + rect.w <= area.x + area.w + 1 &&
  rect.y + rect.h <= area.y + area.h + 1;

const share = (rects: Rect[], area: Rect) =>
  rects.reduce((sum, r) => sum + r.w * r.h, 0) / (area.w * area.h);

describe.each(Object.entries(SCREENS))(
  'real requests on a %s',
  (name, screen) => {
    const area = contentArea(screen);
    it.each(Object.entries(REQUESTS))('%s', (_, items) => {
      const { rects, small } = arrange(items, { screen });
      const list = items.map(({ id, type }) => ({ type, rect: rects[id] }));
      for (const { type, rect } of list) {
        const { narrowest, widest } = widgetSize(type);
        const shape = rect.w / rect.h;
        expect(shape, `${type} shape`).toBeGreaterThan(narrowest * 0.95);
        expect(shape, `${type} shape`).toBeLessThan(widest * 1.05);
        expect(inside(rect, area), `${type} on the board`).toBe(true);
      }
      list.forEach((a, i) =>
        list
          .slice(i + 1)
          .forEach((b) => expect(intersection(a.rect, b.rect)).toBeNull())
      );
      expect(small).toEqual([]);
      const areas = list.map(({ rect }) => rect.w * rect.h);
      expect(areas[0]).toBeGreaterThanOrEqual(Math.max(...areas) * 0.95);
      if (items.length > 1)
        expect(
          share(
            list.map((l) => l.rect),
            area
          )
        ).toBeGreaterThan(name === 'board' ? 0.6 : 0.55);
    });
  }
);

describe('arrange', () => {
  const screen = SCREENS.board;

  it('gives the main widget the most room', () => {
    const { rects } = arrange(REQUESTS['timer, name picker and instructions'], {
      screen,
    });
    const size = (id: string) => rects[id].w * rects[id].h;
    expect(size('text')).toBeGreaterThan(size('time-tool') * 1.5);
    expect(size('text')).toBeGreaterThan(size('random') * 1.5);
  });

  it('puts a widget across the top when asked', () => {
    const { rects } = arrange(
      [w('time-tool', { across: 'top' }), w('text'), w('random')],
      { screen }
    );
    const area = contentArea(screen);
    expect(rects['time-tool'].w).toBeCloseTo(area.w, 0);
    expect(rects.text.y).toBeGreaterThan(rects['time-tool'].y);
  });

  it('keeps who is left, right, above and below', () => {
    const from = (x: number, y: number) => ({ x, y, w: 600, h: 400 });
    const { rects } = arrange(
      [
        w('text', { from: from(1200, 80) }),
        w('time-tool', { from: from(100, 100) }),
        w('random', { from: from(150, 600) }),
      ],
      { screen }
    );
    expect(rects['time-tool'].x).toBeLessThan(rects.text.x);
    expect(rects.random.x).toBeLessThan(rects.text.x);
    expect(rects['time-tool'].y).toBeLessThan(rects.random.y);
  });

  it('stays off widgets that cannot move', () => {
    const locked = { x: 24, y: 24, w: 700, h: 900 };
    const { rects } = arrange([w('text'), w('time-tool')], {
      screen,
      taken: [locked],
    });
    for (const rect of Object.values(rects))
      expect(intersection(rect, locked)).toBeNull();
  });

  it('says which widgets are too small on a crowded board', () => {
    const types = ['text', 'schedule', 'calendar', 'checklist', 'stations'];
    const items = [...types, ...types].map((type, i) =>
      w(type, { id: `w${i}` })
    );
    const { small } = arrange(items, { screen: SCREENS.laptop });
    expect(small.length).toBeGreaterThan(0);
  });

  it('uses open space only when the widget is readable there', () => {
    const half = { x: 24, y: 24, w: 900, h: 900 };
    expect(fitInOpenSpace(w('time-tool'), [half], screen)).not.toBeNull();
    const nearlyAll = { x: 24, y: 24, w: 1700, h: 940 };
    expect(fitInOpenSpace(w('time-tool'), [nearlyAll], screen)).toBeNull();
  });
});
