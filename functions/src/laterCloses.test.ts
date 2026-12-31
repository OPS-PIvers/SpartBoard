import { describe, expect, it } from 'vitest';
import { classNeverOpened, outlastsScheduledClose } from './shared/laterCloses';

const NOW = 1_000;

describe('classNeverOpened', () => {
  const never = (row: object, mode?: string) =>
    classNeverOpened(row, mode, NOW);

  it('goes by the time now when an open or paused class has no closedAt', () => {
    for (const state of ['open', 'paused'])
      for (const closedAt of [null, undefined]) {
        expect(never({ state, openAt: NOW + 1, closedAt })).toBe(true);
        expect(never({ state, openAt: NOW, closedAt })).toBe(false);
        expect(never({ state, openAt: NOW - 1, closedAt })).toBe(false);
      }
  });

  it('takes a closed class with no closedAt as not started', () => {
    for (const openAt of [null, NOW - 1, NOW + 1])
      expect(never({ state: 'closed', openAt, closedAt: null })).toBe(true);
  });

  it('compares the close with the scheduled open', () => {
    const row = { state: 'closed', openAt: NOW - 5 };
    expect(never({ ...row, closedAt: NOW - 6 })).toBe(true);
    expect(never({ ...row, closedAt: NOW - 5 })).toBe(false);
  });

  it('needs a start by hand in an assessment with no scheduled open', () => {
    const row = { state: 'closed', openAt: null, closedAt: NOW - 1 };
    expect(never(row, 'assessment')).toBe(true);
    expect(never({ ...row, openedAt: NOW - 9 }, 'assessment')).toBe(false);
    expect(never(row, 'assignment')).toBe(false);
  });
});

describe('outlastsScheduledClose', () => {
  it('compares with the first close that is set', () => {
    expect(outlastsScheduledClose(5, [4, 9])).toBe(true);
    expect(outlastsScheduledClose(5, [null, 9, 4])).toBe(false);
    expect(outlastsScheduledClose(5, [undefined, null, 5])).toBe(false);
    expect(outlastsScheduledClose(5, [null, undefined])).toBe(true);
    expect(outlastsScheduledClose(5, [])).toBe(true);
  });
});
