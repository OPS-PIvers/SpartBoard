import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: vi.fn((_opts: unknown, handler: unknown) => handler),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({
  firestore: Object.assign(() => ({}), {
    FieldValue: { increment: (n: number) => ({ inc: n }) },
  }),
}));

import { countPublicView, countRun, type CountedRun } from './tourCounts';

const HOUR = 60 * 60 * 1000;
const NOW = 100 * HOUR;
const run = (startedAt: number, done = false) => ({ startedAt, done });
const counted = (startedAt: number, done = false, at = NOW): CountedRun => ({
  startedAt,
  done,
  at,
});

describe('countRun', () => {
  it('counts a first run as a play', () => {
    expect(countRun(null, undefined, run(1), NOW)).toEqual({
      plays: 1,
      finished: 0,
      counted: [counted(1)],
    });
  });
  it('counts a finish once', () => {
    expect(countRun([counted(1)], run(1), run(1, true), NOW)).toEqual({
      plays: 0,
      finished: 1,
      counted: [counted(1, true)],
    });
    expect(countRun([counted(1, true)], run(1), run(1, true), NOW)).toBeNull();
  });
  it('counts a run saved finished on its first write as a play and a finish', () => {
    expect(countRun([counted(1)], run(1), run(2, true), NOW)).toMatchObject({
      plays: 1,
      finished: 1,
    });
  });
  it('counts each of two runs that overwrite each other once', () => {
    const both = [counted(1), counted(2)];
    expect(countRun(both, run(1), run(2), NOW)).toBeNull();
    expect(countRun(both, run(2), run(1), NOW)).toBeNull();
    expect(countRun(both, run(2), run(1, true), NOW)).toMatchObject({
      plays: 0,
      finished: 1,
    });
  });
  it('takes a run that started well before the first record as counted', () => {
    const old = NOW - HOUR;
    expect(countRun(null, run(old), run(old), NOW)).toBeNull();
    expect(countRun(null, run(old), run(old, true), NOW)).toEqual({
      plays: 0,
      finished: 1,
      counted: [counted(old, true, 0)],
    });
    expect(countRun(null, run(old, true), run(NOW), NOW)).toEqual({
      plays: 1,
      finished: 0,
      counted: [counted(old, true, 0), counted(NOW)],
    });
  });
  it('leaves all ten plays of the day after a run from before the record', () => {
    const withOld = [
      counted(1, true, 0),
      ...Array.from({ length: 9 }, (_, i) => counted(i + 2)),
    ];
    expect(countRun(withOld, run(10), run(11), NOW)?.plays).toBe(1);
  });
  describe.each([
    ['in order', false],
    ['out of order', true],
  ])('a new person whose events land %s', (_name, reversed) => {
    const total = (
      events: [Parameters<typeof countRun>[1], ReturnType<typeof run>][]
    ) => {
      let stored: CountedRun[] | null = null;
      let plays = 0;
      let finished = 0;
      for (const [before, after] of reversed ? events.reverse() : events) {
        const count = countRun(stored, before, after, NOW);
        if (!count) continue;
        stored = count.counted;
        plays += count.plays;
        finished += count.finished;
      }
      return { plays, finished };
    };
    const first = NOW - 5000;
    it('counts one play and one finish for start, then finish', () => {
      expect(
        total([
          [undefined, run(first)],
          [run(first), run(first, true)],
        ])
      ).toEqual({ plays: 1, finished: 1 });
    });
    it('counts two plays for start, then start again', () => {
      expect(
        total([
          [undefined, run(first)],
          [run(first), run(NOW)],
        ])
      ).toEqual({ plays: 2, finished: 0 });
    });
  });
  it('counts ten plays a day from one person, and more the next day', () => {
    const full = Array.from({ length: 10 }, (_, i) => counted(i + 1));
    expect(countRun(full, run(10), run(99, true), NOW)).toBeNull();
    const later = countRun(full, run(10), run(99), NOW + 24 * HOUR);
    expect(later?.plays).toBe(1);
    expect(later?.counted).toHaveLength(10);
    expect(later?.counted[0].startedAt).toBe(2);
  });
  it('still counts the finish of a play counted before the limit', () => {
    const full = Array.from({ length: 10 }, (_, i) => counted(i + 1));
    expect(countRun(full, run(10), run(10, true), NOW)).toMatchObject({
      plays: 0,
      finished: 1,
    });
  });
  it('counts nothing for a delete or a malformed run', () => {
    expect(countRun(null, run(1), undefined, NOW)).toBeNull();
    expect(countRun(null, undefined, { startedAt: 'x' }, NOW)).toBeNull();
  });
});

describe('countPublicView', () => {
  it('leaves no timer pending once the write lands', async () => {
    vi.useFakeTimers();
    try {
      const db = {
        doc: () => ({ set: () => Promise.resolve() }),
      } as unknown as Parameters<typeof countPublicView>[0];
      await countPublicView(db, 'set-1');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
