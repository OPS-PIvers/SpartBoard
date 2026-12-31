import { describe, expect, it } from 'vitest';
import type { PeriodAccess } from '@/types';
import { passesAtClose } from '@/utils/passesAtClose';

const NOW = 1_000_000;
const DAY = 24 * 3_600_000;
const closed: PeriodAccess = {
  state: 'closed',
  openAt: null,
  closeAt: null,
  closedAt: NOW,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
};
const session = { periodAccess: { c: closed } };
const mark = (openAt: number) => ({ studentOwnTimes: { u: { openAt } } });

describe('passesAtClose', () => {
  it('holds a run for a student whose own Opens is still ahead', () => {
    const openAt = NOW + 5;
    const hold = (closeAt?: number) =>
      passesAtClose(
        { ...session, ...mark(openAt) },
        { u: { openAt, classId: 'c', ...(closeAt ? { closeAt } : {}) } },
        NOW
      );
    expect(hold()).toEqual({
      until: openAt + DAY,
      students: { u: { from: openAt, until: openAt + DAY } },
    });
    expect(hold(NOW + 9)?.until).toBe(NOW + 9);
  });

  it('ends a run once an Opens-only student is already in', () => {
    const openAt = NOW - 5;
    const until = openAt + DAY;
    const inNow = {
      ...session,
      ...mark(openAt),
      studentAccess: { u: until },
      studentAccessFrom: { u: openAt },
    };
    const own = { openAt, classId: 'c', from: openAt, until };
    expect(passesAtClose(inNow, { u: own }, NOW)).toBeNull();
    expect(
      passesAtClose(inNow, { u: { ...own, closeAt: until } }, NOW)?.until
    ).toBe(until);
    const letIn = { ...inNow, studentAccess: { u: NOW + 7 } };
    expect(passesAtClose(letIn, { u: own }, NOW)?.until).toBe(NOW + 7);
    const before = { c: { ...closed, closedAt: openAt - 1 } };
    expect(
      passesAtClose({ ...inNow, periodAccess: before }, { u: own }, NOW)?.until
    ).toBe(until);
  });

  it('holds a run for a student whose own Closes is still ahead', () => {
    const marked = {
      ...session,
      studentOwnTimes: { u: { withClass: true as const } },
    };
    const own = { closeAt: NOW + 9, classId: 'c' };
    const hold = passesAtClose(marked, { u: own }, NOW);
    expect(hold).toEqual({
      until: NOW + 9,
      students: { u: { from: null, until: NOW + 9 } },
    });
    expect(passesAtClose(marked, { u: own }, NOW + 9)).toBeNull();
    expect(
      passesAtClose(marked, { u: { ...own, until: NOW + 9 } }, NOW)
    ).toBeNull();
    const neverOpened = { c: { ...closed, openAt: NOW + 5 } };
    expect(
      passesAtClose({ ...marked, periodAccess: neverOpened }, { u: own }, NOW)
    ).toBeNull();
    const holdWith = (row: Partial<PeriodAccess>, mode?: 'assessment') =>
      passesAtClose(
        {
          ...marked,
          accessMode: mode,
          periodAccess: { c: { ...closed, ...row } },
        },
        { u: own },
        NOW
      )?.until;
    expect(holdWith({ closeAt: NOW + 9 })).toBeUndefined();
    expect(holdWith({ closeAt: NOW + 20 })).toBeUndefined();
    expect(holdWith({ closeAt: NOW + 5 })).toBe(NOW + 9);
    expect(holdWith({}, 'assessment')).toBeUndefined();
    expect(holdWith({ openedAt: NOW - 5 }, 'assessment')).toBe(NOW + 9);
  });

  it('holds only for a Closes later than the close the student had', () => {
    const own = { closeAt: NOW + 9, classId: 'c' };
    const holdWith = (run: object, row: Partial<PeriodAccess> = {}) =>
      passesAtClose(
        {
          periodAccess: { c: { ...closed, ...row } },
          studentOwnTimes: { u: { withClass: true } },
          ...run,
        },
        { u: own },
        NOW
      )?.until;
    const due = (dueAt: number) => ({ dueLocks: true, dueAt });
    expect(holdWith({ closeAt: NOW + 20 })).toBeUndefined();
    expect(holdWith(due(NOW + 20))).toBeUndefined();
    expect(holdWith({ closeAt: NOW + 5, ...due(NOW + 20) })).toBe(NOW + 9);
    expect(holdWith({ closeAt: NOW + 20 }, { closeAt: NOW + 5 })).toBe(NOW + 9);
    expect(
      holdWith({
        closeAt: NOW + 9,
        studentWindows: { classCloseAt: NOW + 5, closeAt: NOW + 9 },
      })
    ).toBe(NOW + 9);
    expect(holdWith({ dueAt: NOW + 20 })).toBe(NOW + 9);
    expect(holdWith({})).toBe(NOW + 9);
  });

  it('leaves out a time the teacher took away and a class outside the run', () => {
    const openAt = NOW + 5;
    const marked = { ...session, ...mark(openAt) };
    const own = { openAt, classId: 'c' };
    expect(passesAtClose(session, { u: own }, NOW)).toBeNull();
    expect(
      passesAtClose(marked, { u: { ...own, until: openAt + DAY } }, NOW)
    ).toBeNull();
    expect(
      passesAtClose(marked, { u: { ...own, classId: 'x' } }, NOW)
    ).toBeNull();
    expect(passesAtClose(marked, undefined, NOW)).toBeNull();
  });
});
