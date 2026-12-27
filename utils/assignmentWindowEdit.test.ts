import { describe, expect, it } from 'vitest';
import type { ClassRoster, PeriodAccess } from '@/types';
import {
  assignmentWindowEdit,
  windowBaselineFor,
} from './assignmentWindowEdit';
import { BELL_CLOSE_CUSHION_MS } from './periodPlan';
import { applyWindowEdit } from './assignAvailability';
import { EMPTY_ASSIGN_TARGETING_VALUE } from './studentTargetRef';

const at = (day: string, time: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
};

const roster = (id: string): ClassRoster =>
  ({ id, name: id, students: [] }) as unknown as ClassRoster;
const rosters = [roster('r1'), roster('r2')];

const row = (
  rosterId: string,
  openAt: number,
  closeAt: number | null
): PeriodAccess => ({
  state: 'open',
  openAt,
  closeAt,
  bellPeriodId: null,
  verified: true,
  label: rosterId,
  rosterId,
});

const due1 = at('2026-12-03', '08:41');
const due2 = at('2026-12-03', '10:20');
const stored = {
  createdAt: at('2026-12-02', '15:19'),
  dueAt: due1,
  dueAtByRosterId: { r1: due1, r2: due2 },
  periodAccess: {
    c1: row('r1', at('2026-12-03', '08:00'), due1 + BELL_CLOSE_CUSHION_MS),
    c2: row('r2', at('2026-12-03', '09:39'), due2 + BELL_CLOSE_CUSHION_MS),
  },
};

describe('editing a per-class Scheduled close', () => {
  it('reads class rows that close as no late work', () => {
    expect(windowBaselineFor(stored, rosters).value.allowLate).toBe(false);
  });

  it('moves each class close to the new day, not only the due date', () => {
    const baseline = windowBaselineFor(stored, rosters);
    const byRoster = baseline.value.byRoster ?? {};
    const tomorrow = (id: string) => ({
      ...byRoster[id],
      closes: { ...byRoster[id].closes, day: '2026-12-04' },
    });
    const edit = assignmentWindowEdit({
      periodAccess: stored.periodAccess,
      perPeriod: true,
      baseline,
      availability: {
        ...baseline.value,
        byRoster: { r1: tomorrow('r1'), r2: tomorrow('r2') },
      },
      rosters,
    });
    expect(edit.due?.perClass).toEqual({
      r1: at('2026-12-04', '08:41'),
      r2: at('2026-12-04', '10:20'),
    });
    expect(edit.periodAccessEdits).toEqual({
      c1: { closeAt: at('2026-12-04', '08:41') + BELL_CLOSE_CUSHION_MS },
      c2: { closeAt: at('2026-12-04', '10:20') + BELL_CLOSE_CUSHION_MS },
    });
  });

  it('moves a single class close with its cushion', () => {
    const one = {
      createdAt: stored.createdAt,
      dueAt: due1,
      periodAccess: { c1: stored.periodAccess.c1 },
    };
    const baseline = windowBaselineFor(one, [rosters[0]]);
    const edit = assignmentWindowEdit({
      periodAccess: one.periodAccess,
      perPeriod: true,
      baseline,
      availability: {
        ...baseline.value,
        all: {
          ...baseline.value.all,
          closes: { ...baseline.value.all.closes, day: '2026-12-04' },
        },
      },
      rosters: [rosters[0]],
    });
    expect(edit.periodAccessEdits).toEqual({
      c1: { closeAt: at('2026-12-04', '08:41') + BELL_CLOSE_CUSHION_MS },
    });
  });

  it('leaves the kept class alone when another class is unchecked', () => {
    const baseline = windowBaselineFor(stored, rosters);
    const edit = assignmentWindowEdit({
      periodAccess: stored.periodAccess,
      perPeriod: true,
      baseline,
      availability: baseline.value,
      rosters: [rosters[1]],
    });
    expect(edit).toEqual({});
  });

  it('never adds a shared close to a session its class rows gate', () => {
    const value = windowBaselineFor(stored, []).value;
    const next = applyWindowEdit(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        availability: {
          ...value,
          all: {
            ...value.all,
            closes: { ...value.all.closes, day: '2026-12-04' },
          },
        },
      },
      stored,
      true
    );
    expect(next.closeAt).toBeUndefined();
    expect(next.dueAt).toBe(at('2026-12-04', '08:41'));
  });

  it('keeps late work allowed when no class row closes', () => {
    const late = {
      ...stored,
      periodAccess: {
        c1: row('r1', at('2026-12-03', '08:00'), null),
        c2: row('r2', at('2026-12-03', '09:39'), null),
      },
    };
    expect(windowBaselineFor(late, rosters).value.allowLate).toBe(true);
  });
});

describe('district-qualified period keys', () => {
  const synced = {
    ...roster('r1'),
    classlinkClassId: 'cl-1',
  } as ClassRoster;
  const keyedRow = { ...row('r1', at('2026-12-03', '08:00'), due1) };
  delete keyedRow.rosterId;
  const editFor = (key: string, orgId: string | null) => {
    const periodAccess = { [key]: keyedRow };
    const baseline = windowBaselineFor(
      { createdAt: stored.createdAt, dueAt: due1 },
      [synced]
    );
    return assignmentWindowEdit({
      periodAccess,
      perPeriod: true,
      baseline,
      availability: {
        ...baseline.value,
        allowLate: false,
        all: {
          ...baseline.value.all,
          closes: { ...baseline.value.all.closes, day: '2026-12-04' },
        },
      },
      rosters: [synced],
      orgId,
    }).periodAccessEdits;
  };

  it('edits a qualified key row as it edits its raw key row', () => {
    const raw = editFor('cl-1', 'lakeview');
    expect(raw?.['cl-1']).toBeDefined();
    expect(editFor('lakeview:cl-1', 'lakeview')?.['lakeview:cl-1']).toEqual(
      raw?.['cl-1']
    );
    expect(editFor('other:cl-1', 'lakeview')).toBeUndefined();
  });

  it('keeps Orono keys exact', () => {
    expect(editFor('cl-1', 'orono')).toEqual(editFor('cl-1', null));
    expect(editFor('lakeview:cl-1', 'orono')).toBeUndefined();
  });
});
