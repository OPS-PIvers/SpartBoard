import { describe, expect, it } from 'vitest';
import { nextDay, startRate, summarizeTourPrompts } from './tourPrompts';

const doc = (over: Record<string, unknown> = {}) => ({
  day: '2026-12-07',
  source: 'first-use',
  widget: 'clock',
  setId: 's1',
  shown: 10,
  played: 3,
  dismissed: 4,
  ...over,
});

describe('summarizeTourPrompts', () => {
  it('adds up totals and works out ignored prompts', () => {
    const s = summarizeTourPrompts(
      [doc(), doc({ day: '2026-12-08', shown: 2, played: 1, dismissed: 0 })],
      '2026-12-07',
      '2026-12-08'
    );
    expect(s.totals).toEqual({
      shown: 12,
      played: 4,
      dismissed: 4,
      ignored: 4,
    });
    expect(s.rows).toHaveLength(1);
    expect(s.days.map((d) => [d.day, d.ignored])).toEqual([
      ['2026-12-07', 3],
      ['2026-12-08', 1],
    ]);
  });

  it('keeps each widget, tour and prompt on its own row, most shown first', () => {
    const s = summarizeTourPrompts(
      [
        doc({ shown: 1, played: 0, dismissed: 0 }),
        doc({ source: 'widget-update', shown: 5, played: 1, dismissed: 1 }),
        doc({ widget: 'time-tool', setId: 's2' }),
      ],
      '2026-12-07',
      '2026-12-07'
    );
    expect(s.rows.map((r) => [r.source, r.widget, r.shown])).toEqual([
      ['first-use', 'time-tool', 10],
      ['widget-update', 'clock', 5],
      ['first-use', 'clock', 1],
    ]);
  });

  it('fills days with no prompts and skips docs outside the range or odd shapes', () => {
    const s = summarizeTourPrompts(
      [
        doc({ day: '2026-11-01' }),
        doc({ source: 'other' }),
        doc({ shown: 'x' }),
      ],
      '2026-12-06',
      '2026-12-08'
    );
    expect(s.days).toHaveLength(3);
    expect(s.totals).toEqual({ shown: 0, played: 3, dismissed: 4, ignored: 0 });
  });

  it('never shows a negative ignored count', () => {
    const s = summarizeTourPrompts(
      [doc({ shown: 1, played: 2, dismissed: 1 })],
      '2026-12-07',
      '2026-12-07'
    );
    expect(s.totals.ignored).toBe(0);
  });
});

describe('nextDay and startRate', () => {
  it('steps across a month end', () => {
    expect(nextDay('2026-11-30')).toBe('2026-12-01');
  });
  it('rounds the start rate and shows a dash with nothing shown', () => {
    expect(startRate({ shown: 3, played: 1, dismissed: 0, ignored: 2 })).toBe(
      '33%'
    );
    expect(startRate({ shown: 0, played: 0, dismissed: 0, ignored: 0 })).toBe(
      '—'
    );
  });
});
