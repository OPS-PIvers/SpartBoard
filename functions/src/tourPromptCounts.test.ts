import { describe, expect, it } from 'vitest';
import {
  parseTourPromptReport,
  tourPromptDocId,
  withinDailyCap,
} from './tourPromptCounts';

const row = (over: Record<string, unknown> = {}) => ({
  source: 'first-use',
  setId: 'set_1',
  widget: 'time-tool',
  shown: 1,
  played: 0,
  dismissed: 0,
  ...over,
});

describe('parseTourPromptReport', () => {
  it('keeps well-formed rows', () => {
    expect(parseTourPromptReport({ rows: [row({ played: 1 })] })).toEqual([
      {
        source: 'first-use',
        setId: 'set_1',
        widget: 'time-tool',
        shown: 1,
        played: 1,
        dismissed: 0,
      },
    ]);
  });

  it('drops unknown sources, odd ids and empty rows', () => {
    expect(
      parseTourPromptReport({
        rows: [
          row({ source: 'whats-new' }),
          row({ setId: '../x' }),
          row({ widget: 'a/b' }),
          row({ widget: 'not-a-widget' }),
          row({ setId: 'a__b' }),
          row({ shown: 0 }),
          row({ shown: -3 }),
          row({ shown: 1.5 }),
          'nope',
          null,
        ],
      })
    ).toEqual([]);
  });

  it('treats a missing or odd body as empty', () => {
    expect(parseTourPromptReport(null)).toEqual([]);
    expect(parseTourPromptReport({ rows: 'x' })).toEqual([]);
  });

  it('caps each count and the number of rows', () => {
    expect(
      parseTourPromptReport({ rows: [row({ shown: 9999 })] })[0].shown
    ).toBe(20);
    const many = Array.from({ length: 50 }, (_, i) => row({ setId: `s${i}` }));
    expect(parseTourPromptReport({ rows: many })).toHaveLength(20);
  });

  it('merges rows for the same prompt', () => {
    const out = parseTourPromptReport({
      rows: [
        row(),
        row({ shown: 0, dismissed: 1 }),
        row({ source: 'widget-update' }),
      ],
    });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ shown: 1, dismissed: 1 });
  });
});

describe('withinDailyCap', () => {
  it('stops a caller after the daily cap and resets the next day', () => {
    let ok = 0;
    for (let i = 0; i < 400; i++) if (withinDailyCap('u1', '2026-12-08')) ok++;
    expect(ok).toBe(300);
    expect(withinDailyCap('u1', '2026-12-09')).toBe(true);
    expect(withinDailyCap('u2', '2026-12-08')).toBe(true);
  });
});

describe('tourPromptDocId', () => {
  it('keys a day, prompt, widget and tour', () => {
    expect(tourPromptDocId('2026-12-08', 'first-use', 'timer', 'set_1')).toBe(
      '2026-12-08__first-use__timer__set_1'
    );
  });
});
