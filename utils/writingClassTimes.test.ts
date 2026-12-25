import { describe, expect, it } from 'vitest';
import type { ClassRoster, PeriodAccess } from '@/types';
import { specForRoster } from '@/utils/assignAvailability';
import {
  writingClassTimesBaseline,
  writingClassTimesEdit,
  writingHasClassTimes,
  type WritingStoredWindow,
} from './writingClassTimes';

const at = (day: number, hour: number) =>
  new Date(2030, 0, day, hour, 0).getTime();

const rosters = ['1', '2'].map(
  (n) =>
    ({
      id: `r${n}`,
      name: `Period ${n}`,
      classlinkClassId: `c${n}`,
    }) as ClassRoster
);

const row = (rosterId: string, closeAt: number | null): PeriodAccess =>
  ({
    state: 'open',
    openAt: at(7, 8),
    closeAt,
    rosterId,
  }) as PeriodAccess;

const stored: WritingStoredWindow = {
  createdAt: at(1, 8),
  accessMode: 'assignment',
  classIds: ['c1', 'c2'],
  openAt: at(7, 8),
  closeAt: at(9, 14),
  dueAt: at(9, 14),
  dueAtByClassId: { c1: at(8, 14), c2: at(9, 14), gone: at(5, 14) },
  periodAccess: { c1: row('r1', at(8, 14)), c2: row('r2', at(9, 14)) },
};

const edit = (rosterId: string, day: string) => {
  const baseline = writingClassTimesBaseline(stored, rosters);
  const value = baseline.value;
  const spec = specForRoster(value, rosterId);
  return writingClassTimesEdit({
    stored,
    baseline,
    rosters,
    availability: {
      ...value,
      byRoster: {
        ...value.byRoster,
        [rosterId]: { ...spec, closes: { ...spec.closes, day } },
      },
    },
  });
};

describe('writingClassTimesEdit', () => {
  it('moves only the changed class', () => {
    const out = edit('r1', '2030-01-07');
    expect(out.rows).toEqual({ c1: { closeAt: at(7, 14) } });
    expect(out.window).toEqual({});
    expect(out.classDues).toEqual({
      c1: at(7, 14),
      c2: at(9, 14),
    });
  });

  it('raises the assignment close to the latest class close', () => {
    const out = edit('r1', '2030-01-11');
    expect(out.rows).toEqual({ c1: { closeAt: at(11, 14) } });
    expect(out.window).toEqual({ closeAt: at(11, 14), dueAt: at(11, 14) });
  });

  it('writes nothing when no time changed', () => {
    expect(edit('r1', '2030-01-08')).toEqual({ window: {} });
  });
});

describe('writingHasClassTimes', () => {
  it('needs a scheduled row for every one of two or more classes', () => {
    expect(writingHasClassTimes(stored, rosters)).toBe(true);
    expect(writingHasClassTimes(stored, rosters.slice(0, 1))).toBe(false);
    expect(
      writingHasClassTimes({ ...stored, accessMode: 'assessment' }, rosters)
    ).toBe(false);
  });
});
