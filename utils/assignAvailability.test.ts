import { describe, expect, it } from 'vitest';
import {
  applyAvailability,
  applyWhen,
  applyWindowEdit,
  windowRowEdits,
  availabilityFromStored,
  changedWindow,
  availabilityBackwards,
  closesBeforeOpens,
  closesInPast,
  defaultAvailability,
  manualDueAt,
  type ManualDue,
  periodAccessWindowEdits,
  resolveAvailability,
  rollDefaultClose,
  type AssignAvailability,
  storedResourceAvailability,
  storedWhenAvailability,
} from './assignAvailability';
import { BELL_CLOSE_CUSHION_MS, type PeriodRoster } from './periodPlan';
import { EMPTY_ASSIGN_TARGETING_VALUE } from './studentTargetRef';

const at = (day: string, time: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
};

const p3: PeriodRoster = {
  id: 'r3',
  name: 'Period 3',
  bellPeriod: { buildingId: 'b', periodId: '3' },
};
const p5: PeriodRoster = {
  id: 'r5',
  name: 'Period 5',
  bellPeriod: { buildingId: 'b', periodId: '5' },
};
const untagged: PeriodRoster = { id: 'rx', name: 'No period' };

const BELLS: Record<string, [string, string]> = {
  '3': ['09:05', '09:52'],
  '5': ['11:40', '12:27'],
};
const bellWindow = (roster: PeriodRoster, date: Date) => {
  const bell = roster.bellPeriod && BELLS[roster.bellPeriod.periodId];
  if (!bell) return null;
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return { openAt: at(day, bell[0]), closeAt: at(day, bell[1]) };
};

const bellToBell = (day: string): AssignAvailability => ({
  all: { opens: { day, time: 'bell' }, closes: { day, time: 'bell' } },
  allowLate: false,
});

describe('defaultAvailability', () => {
  it('uses the bells when they are known', () => {
    const av = defaultAvailability(new Date(2026, 9, 2, 13, 7), true);
    expect(av.all).toEqual({
      opens: { day: '2026-10-02', time: 'bell' },
      closes: { day: '2026-10-02', time: 'bell' },
    });
    expect(av.allowLate).toBe(false);
  });

  it('opens now and closes at the end of the day without bells', () => {
    const av = defaultAvailability(new Date(2026, 9, 2, 13, 7), false);
    expect(av.all).toEqual({
      opens: { day: '2026-10-02', time: '13:05' },
      closes: { day: '2026-10-02', time: '23:59' },
    });
  });
});

describe('defaultAvailability after the bell', () => {
  it('keeps the bells while every checked class is still ahead', () => {
    const av = defaultAvailability(
      new Date(2026, 9, 2, 8, 0),
      true,
      undefined,
      {
        rosters: [p3, p5],
        bellWindow,
      }
    );
    expect(av.all.closes.time).toBe('bell');
  });

  it('opens now until 11:59 PM once a checked class has ended', () => {
    const av = defaultAvailability(
      new Date(2026, 9, 2, 13, 33),
      true,
      undefined,
      { rosters: [p3], bellWindow }
    );
    expect(av.all).toEqual({
      opens: { day: '2026-10-02', time: '13:30' },
      closes: { day: '2026-10-02', time: '23:59' },
    });
  });

  it('never saves an untouched window that has already closed', () => {
    const now = new Date(2026, 9, 2, 13, 33);
    const { targeting } = applyAvailability(EMPTY_ASSIGN_TARGETING_VALUE, {
      enabled: true,
      rosters: [p3],
      bellWindow,
      now,
    });
    expect(targeting.closeAt).toBe(at('2026-10-02', '23:59'));
    expect(targeting.closeAt).toBeGreaterThan(now.getTime());
  });
});

describe('closesInPast', () => {
  const now = at('2026-10-02', '13:33');

  it('flags a bell close that already rang today', () => {
    expect(
      closesInPast(bellToBell('2026-10-02').all, [p3], bellWindow, now)
    ).toBe(true);
  });

  it('passes a close later today or on a later day', () => {
    expect(
      closesInPast(
        {
          opens: { day: '2026-10-02', time: '08:00' },
          closes: { day: '2026-10-02', time: '23:59' },
        },
        [p3],
        bellWindow,
        now
      )
    ).toBe(false);
    expect(
      closesInPast(bellToBell('2026-10-03').all, [p3], bellWindow, now)
    ).toBe(false);
  });
});

describe('resolveAvailability', () => {
  it('gives each class its own bell window and closes on the latest', () => {
    const r = resolveAvailability(
      bellToBell('2026-10-02'),
      [p3, p5],
      bellWindow
    );
    expect(r.openAt).toBe(at('2026-10-02', '09:05'));
    expect(r.closeAt).toBe(at('2026-10-02', '12:27') + BELL_CLOSE_CUSHION_MS);
    expect(r.dueAt).toBe(at('2026-10-02', '12:27'));
    expect(r.periodPlan).toEqual({
      mode: 'assignment',
      rows: {
        r3: {
          source: 'custom',
          openAt: at('2026-10-02', '09:05'),
          closeAt: at('2026-10-02', '09:52') + BELL_CLOSE_CUSHION_MS,
        },
        r5: {
          source: 'custom',
          openAt: at('2026-10-02', '11:40'),
          closeAt: at('2026-10-02', '12:27') + BELL_CLOSE_CUSHION_MS,
        },
      },
    });
    expect(r.dueAtByRosterId).toEqual({
      r3: at('2026-10-02', '09:52'),
      r5: at('2026-10-02', '12:27'),
    });
  });

  it('falls back to the whole day for a class with no period', () => {
    const r = resolveAvailability(
      bellToBell('2026-10-02'),
      [untagged],
      bellWindow
    );
    expect(r.openAt).toBe(at('2026-10-02', '00:00'));
    expect(r.closeAt).toBe(at('2026-10-02', '23:59'));
    expect(r.periodPlan).toBeUndefined();
  });

  it('leaves the window open but keeps the due date when late work is allowed', () => {
    const av: AssignAvailability = {
      all: {
        opens: { day: '2026-10-02', time: '08:00' },
        closes: { day: '2026-10-06', time: '23:59' },
      },
      allowLate: true,
    };
    const r = resolveAvailability(av, [p3, p5], bellWindow);
    expect(r.closeAt).toBeUndefined();
    expect(r.dueAt).toBe(at('2026-10-06', '23:59'));
    expect(r.periodPlan?.rows?.r3.closeAt).toBeUndefined();
  });

  it('uses each class its own dates', () => {
    const av: AssignAvailability = {
      ...bellToBell('2026-10-02'),
      byRoster: {
        r5: {
          opens: { day: '2026-10-05', time: 'bell' },
          closes: { day: '2026-10-05', time: '14:15' },
        },
      },
    };
    const r = resolveAvailability(av, [p3, p5], bellWindow);
    expect(r.periodPlan?.rows?.r3.openAt).toBe(at('2026-10-02', '09:05'));
    expect(r.periodPlan?.rows?.r5.openAt).toBe(at('2026-10-05', '11:40'));
    expect(r.periodPlan?.rows?.r5.closeAt).toBe(at('2026-10-05', '14:15'));
  });
});

describe('resolveAvailability with one class left', () => {
  it('ignores per-class dates the section no longer shows', () => {
    const av: AssignAvailability = {
      ...bellToBell('2026-10-02'),
      byRoster: {
        r3: {
          opens: { day: '2026-10-09', time: '08:00' },
          closes: { day: '2026-10-09', time: '09:00' },
        },
      },
    };
    const r = resolveAvailability(av, [p3], bellWindow);
    expect(r.openAt).toBe(at('2026-10-02', '09:05'));
  });
});

describe('closesBeforeOpens', () => {
  it('flags a set open time after the bell close', () => {
    const spec = {
      opens: { day: '2026-10-02', time: '10:00' },
      closes: { day: '2026-10-02', time: 'bell' },
    };
    expect(closesBeforeOpens(spec, [p3], bellWindow)).toBe(true);
    expect(closesBeforeOpens(spec, [p5], bellWindow)).toBe(false);
  });

  it('accepts a bell to bell window', () => {
    expect(
      closesBeforeOpens(bellToBell('2026-10-02').all, [p3, p5], bellWindow)
    ).toBe(false);
  });
});

describe('availabilityBackwards', () => {
  const backwards = {
    opens: { day: '2026-10-02', time: '10:00' },
    closes: { day: '2026-10-02', time: '09:00' },
  };
  it('flags a same-day close before the open', () => {
    expect(
      availabilityBackwards(
        { availability: { all: backwards, allowLate: false } },
        [p3],
        bellWindow
      )
    ).toBe(true);
  });
  it('checks each class when classes have their own windows', () => {
    const ok = bellToBell('2026-10-02').all;
    expect(
      availabilityBackwards(
        {
          availability: {
            all: ok,
            byRoster: { [p5.id]: backwards },
            allowLate: false,
          },
        },
        [p3, p5],
        bellWindow
      )
    ).toBe(true);
  });
  it('passes with no window chosen yet', () => {
    expect(availabilityBackwards({}, [p3], bellWindow)).toBe(false);
  });
});

describe('applyAvailability', () => {
  it('leaves the value alone when the flag is off', () => {
    const value = { ...EMPTY_ASSIGN_TARGETING_VALUE, openAt: 5 };
    expect(
      applyAvailability(value, { enabled: false, rosters: [], bellWindow })
        .targeting
    ).toEqual(value);
  });

  it('resolves the default and drops the section state', () => {
    const { targeting } = applyAvailability(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        availability: bellToBell('2026-10-02'),
      },
      { enabled: true, rosters: [p3], bellWindow }
    );
    expect(targeting.availability).toBeUndefined();
    expect(targeting.openAt).toBe(at('2026-10-02', '09:05'));
    expect(targeting.closeAt).toBe(
      at('2026-10-02', '09:52') + BELL_CLOSE_CUSHION_MS
    );
    expect(targeting.dueAt).toBe(at('2026-10-02', '09:52'));
  });

  it('uses today without bells when nothing was changed', () => {
    const { targeting } = applyAvailability(EMPTY_ASSIGN_TARGETING_VALUE, {
      enabled: true,
      rosters: [],
      bellWindow: undefined,
      now: new Date(2026, 9, 2, 13, 7),
    });
    expect(targeting.openAt).toBe(at('2026-10-02', '13:05'));
    expect(targeting.closeAt).toBe(at('2026-10-02', '23:59'));
  });
});

describe('study resources', () => {
  const base = { ...EMPTY_ASSIGN_TARGETING_VALUE };

  it('saves no work kind unless the setting is on', () => {
    const { targeting } = applyAvailability(
      { ...base, workKind: 'resource' },
      { enabled: true, rosters: [], bellWindow: undefined }
    );
    expect(targeting.workKind).toBeUndefined();
  });

  it('keeps the kind default for work and leaves the due date alone', () => {
    const { targeting } = applyAvailability(
      { ...base, availability: bellToBell('2026-10-02') },
      {
        enabled: true,
        rosters: [p3],
        bellWindow,
        workKind: { default: 'work' },
      }
    );
    expect(targeting.workKind).toBe('work');
    expect(targeting.dueAt).toBe(at('2026-10-02', '09:52'));
  });

  it('defaults a resource to no end date and no due date', () => {
    const { targeting } = applyAvailability(base, {
      enabled: true,
      rosters: [],
      bellWindow: undefined,
      workKind: { default: 'resource' },
      now: new Date(2026, 9, 2, 13, 7),
    });
    expect(targeting.workKind).toBe('resource');
    expect(targeting.openAt).toBe(at('2026-10-02', '13:05'));
    expect(targeting.closeAt).toBeUndefined();
    expect(targeting.dueAt).toBeUndefined();
  });

  it('closes a resource at the chosen date with no due date', () => {
    const { targeting } = applyAvailability(
      { ...base, workKind: 'resource', availability: bellToBell('2026-10-02') },
      {
        enabled: true,
        rosters: [p3],
        bellWindow,
        workKind: { default: 'work' },
      }
    );
    expect(targeting.closeAt).toBe(at('2026-10-02', '09:52'));
    expect(targeting.dueAt).toBeUndefined();
  });

  it('ignores the teacher choice when the kind is locked', () => {
    const { targeting } = applyAvailability(
      { ...base, workKind: 'work' },
      {
        enabled: true,
        rosters: [],
        bellWindow: undefined,
        workKind: { default: 'resource', locked: true },
      }
    );
    expect(targeting.workKind).toBe('resource');
  });

  it('gives each class no due date or close for a resource with no end', () => {
    const resolved = resolveAvailability(
      { ...bellToBell('2026-10-02'), noEnd: true },
      [p3, p5],
      bellWindow,
      'resource'
    );
    expect(resolved.closeAt).toBeUndefined();
    expect(resolved.dueAtByRosterId).toBeUndefined();
    expect(resolved.periodPlan?.rows?.r3.closeAt).toBeUndefined();
    expect(resolved.periodPlan?.rows?.r3.openAt).toBe(
      at('2026-10-02', '09:05')
    );
  });

  it('ignores a stale no-end flag on work', () => {
    const resolved = resolveAvailability(
      { ...bellToBell('2026-10-02'), noEnd: true },
      [p3],
      bellWindow,
      'work'
    );
    expect(resolved.closeAt).toBe(
      at('2026-10-02', '09:52') + BELL_CLOSE_CUSHION_MS
    );
  });

  it('keeps a clock-time close exact, with no cushion', () => {
    const resolved = resolveAvailability(
      {
        all: {
          opens: { day: '2026-10-02', time: '09:05' },
          closes: { day: '2026-10-02', time: '09:52' },
        },
        allowLate: false,
      },
      [p3],
      bellWindow
    );
    expect(resolved.closeAt).toBe(at('2026-10-02', '09:52'));
  });
});

describe('editing a saved window', () => {
  const createdAt = at('2026-10-02', '08:13');

  it('hydrates set times from the stored window', () => {
    const value = availabilityFromStored(
      {
        openAt: at('2026-10-02', '09:00'),
        closeAt: at('2026-10-03', '15:00'),
        dueAt: at('2026-10-03', '15:00'),
        createdAt,
      },
      []
    );
    expect(value.all).toEqual({
      opens: { day: '2026-10-02', time: '09:00' },
      closes: { day: '2026-10-03', time: '15:00' },
    });
    expect(value.allowLate).toBe(false);
  });

  it('shows the class bell when the stored close carries the cushion', () => {
    const due = at('2026-10-02', '09:52');
    const value = availabilityFromStored(
      {
        openAt: at('2026-10-02', '09:05'),
        closeAt: due + BELL_CLOSE_CUSHION_MS,
        dueAt: due,
        createdAt,
      },
      []
    );
    expect(value.all.closes).toEqual({ day: '2026-10-02', time: '09:52' });
  });

  it('reads a due date with no close as late work allowed', () => {
    const value = availabilityFromStored(
      { dueAt: at('2026-10-03', '15:00'), createdAt },
      []
    );
    expect(value.allowLate).toBe(true);
    expect(value.all.opens).toEqual({ day: '2026-10-02', time: '08:13' });
  });

  it('splits per-class due dates into each class', () => {
    const value = availabilityFromStored(
      {
        closeAt: at('2026-10-04', '15:00'),
        dueAtByRosterId: {
          r3: at('2026-10-03', '15:00'),
          r5: at('2026-10-04', '15:00'),
        },
        createdAt,
      },
      ['r3', 'r5']
    );
    expect(value.byRoster?.r3.closes).toEqual({
      day: '2026-10-03',
      time: '15:00',
    });
    const resolved = resolveAvailability(value, [p3, p5], undefined);
    expect(resolved.dueAtByRosterId).toEqual({
      r3: at('2026-10-03', '15:00'),
      r5: at('2026-10-04', '15:00'),
    });
  });

  it('reports only the fields that changed', () => {
    expect(
      changedWindow(
        { openAt: 1, closeAt: 2, dueAt: 2 },
        { openAt: 1, closeAt: 3, dueAt: 3 }
      )
    ).toEqual({ closeAt: 3, dueAt: 3 });
  });

  it('leaves a window with no close untouched when only opens moves', () => {
    const stored = { openAt: at('2026-10-02', '09:00'), createdAt };
    const availability = storedWhenAvailability(stored, [], undefined);
    const next = applyWindowEdit(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        openAt: stored.openAt,
        availability: {
          ...availability,
          all: {
            ...availability.all,
            opens: { day: '2026-10-02', time: '10:00' },
          },
        },
      },
      stored,
      true
    );
    expect(next.openAt).toBe(at('2026-10-02', '10:00'));
    expect(next.closeAt).toBeUndefined();
    expect(next.dueAt).toBeUndefined();
    expect('availability' in next).toBe(false);
  });

  it('clears the close and keeps the due date when late work is allowed', () => {
    const stored = {
      openAt: at('2026-10-02', '09:00'),
      closeAt: at('2026-10-03', '15:00'),
      dueAt: at('2026-10-03', '15:00'),
      createdAt,
    };
    const availability = availabilityFromStored(stored, []);
    const next = applyWindowEdit(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        openAt: stored.openAt,
        closeAt: stored.closeAt,
        dueAt: stored.dueAt,
        availability: { ...availability, allowLate: true },
      },
      stored,
      true
    );
    expect(next.closeAt).toBeUndefined();
    expect(next.dueAt).toBe(stored.dueAt);
  });
});

describe('editing per-class windows', () => {
  const row = (rosterId: string, openAt: number, closeAt: number) => ({
    state: 'open' as const,
    openAt,
    closeAt,
    bellPeriodId: null,
    verified: true,
    label: rosterId,
    rosterId,
  });
  const periodAccess = {
    k3: row('r3', at('2026-10-02', '09:05'), at('2026-10-03', '09:52')),
    k5: row('r5', at('2026-10-02', '11:40'), at('2026-10-03', '12:27')),
  };
  const stored = { createdAt: at('2026-10-01', '08:00'), periodAccess };

  it('hydrates each class from its own row', () => {
    const value = availabilityFromStored(stored, ['r3', 'r5']);
    expect(value.byRoster?.r5.opens).toEqual({
      day: '2026-10-02',
      time: '11:40',
    });
    expect(value.all.opens.time).toBe('09:05');
  });

  it('writes only the row that changed', () => {
    const value = availabilityFromStored(stored, ['r3', 'r5']);
    const before = resolveAvailability(value, [p3, p5], undefined);
    const after = resolveAvailability(
      {
        ...value,
        byRoster: {
          ...value.byRoster,
          r5: {
            ...(value.byRoster?.r5 ?? value.all),
            opens: { day: '2026-10-02', time: '13:00' },
          },
        },
      },
      [p3, p5],
      undefined
    );
    expect(periodAccessWindowEdits(periodAccess, before, after)).toEqual({
      k5: { openAt: at('2026-10-02', '13:00') },
    });
  });
});

describe('applyWhen', () => {
  const value = {
    ...EMPTY_ASSIGN_TARGETING_VALUE,
    availability: bellToBell('2026-10-02'),
    openAt: 1,
    closeAt: 2,
    dueAt: 3,
  };

  it('writes Manual as closed per-period access with no window or due date', () => {
    const { targeting, dueAtByRosterId } = applyWhen(value, {
      mode: 'manual',
      manualAvailable: true,
      rosters: [p3, p5],
      bellWindow,
    });
    expect(targeting).toEqual({
      ...EMPTY_ASSIGN_TARGETING_VALUE,
      periodPlan: { mode: 'assessment' },
    });
    expect(dueAtByRosterId).toBeUndefined();
  });

  it('keeps Manual for a single class', () => {
    const { targeting } = applyWhen(value, {
      mode: 'manual',
      manualAvailable: true,
      rosters: [p3],
      bellWindow,
    });
    expect(targeting.periodPlan).toEqual({ mode: 'assessment' });
    expect(targeting.dueAt).toBeUndefined();
  });

  it('saves the work kind with Manual when the setting is on', () => {
    const { targeting } = applyWhen(value, {
      mode: 'manual',
      manualAvailable: true,
      rosters: [p3],
      bellWindow,
      workKind: { default: 'work' },
    });
    expect(targeting.workKind).toBe('work');
  });

  it('keeps Manual without bell periods', () => {
    const { targeting } = applyWhen(value, {
      mode: 'manual',
      manualAvailable: true,
      rosters: [p3],
      bellWindow: undefined,
    });
    expect(targeting.periodPlan).toEqual({ mode: 'assessment' });
    expect(targeting.dueAt).toBeUndefined();
  });

  it('falls back to the dates where Manual is not offered', () => {
    const { targeting } = applyWhen(value, {
      mode: 'manual',
      manualAvailable: false,
      rosters: [p3],
      bellWindow: undefined,
    });
    expect(targeting.periodPlan).toBeUndefined();
    expect(targeting.openAt).toBe(at('2026-10-02', '00:00'));
    expect(targeting.dueAt).toBe(at('2026-10-02', '23:59'));
  });

  it('resolves Scheduled like the availability section, with per-class rows', () => {
    const { targeting, dueAtByRosterId } = applyWhen(value, {
      mode: 'scheduled',
      manualAvailable: true,
      rosters: [p3, p5],
      bellWindow,
    });
    expect(targeting.availability).toBeUndefined();
    expect(targeting.openAt).toBe(at('2026-10-02', '09:05'));
    expect(targeting.dueAt).toBe(at('2026-10-02', '12:27'));
    expect(targeting.periodPlan?.mode).toBe('assignment');
    expect(dueAtByRosterId).toEqual({
      r3: at('2026-10-02', '09:52'),
      r5: at('2026-10-02', '12:27'),
    });
  });

  it('never makes a study resource manual', () => {
    const { targeting } = applyWhen(value, {
      mode: 'manual',
      manualAvailable: true,
      rosters: [p3],
      bellWindow,
      workKind: { default: 'resource', locked: true },
    });
    expect(targeting.workKind).toBe('resource');
    expect(targeting.periodPlan).toBeUndefined();
    expect(targeting.dueAt).toBeUndefined();
    expect(targeting.openAt).toBe(at('2026-10-02', '09:05'));
  });
});

describe('open-ended study resources', () => {
  const opened = new Date(2026, 10, 12, 9, 0).getTime();
  const row = (closeAt: number | null) => ({
    state: 'open' as const,
    verified: true,
    label: 'P',
    bellPeriodId: 'p1',
    openAt: opened,
    closeAt,
  });

  it('reads a resource nothing closes as Manually ended, one shared Opens', () => {
    const value = storedResourceAvailability(
      {
        openAt: null,
        closeAt: null,
        createdAt: opened,
        periodAccess: {
          a: { ...row(null), rosterId: 'r1' },
          b: { ...row(null), rosterId: 'r2' },
        },
      },
      ['r1', 'r2'],
      'resource'
    );
    expect(value.noEnd).toBe(true);
    expect(value.byRoster).toBeUndefined();
    expect(resolveAvailability(value, [], undefined, 'resource').closeAt).toBe(
      undefined
    );
  });

  it('keeps per-class closes that were saved', () => {
    const value = storedResourceAvailability(
      {
        openAt: null,
        closeAt: null,
        createdAt: opened,
        periodAccess: {
          a: { ...row(opened + 3_600_000), rosterId: 'r1' },
          b: { ...row(null), rosterId: 'r2' },
        },
      },
      ['r1', 'r2'],
      'resource'
    );
    expect(value.noEnd).toBeUndefined();
  });

  it('leaves collected work alone', () => {
    expect(
      storedResourceAvailability(
        { openAt: opened, closeAt: null, createdAt: opened },
        [],
        undefined
      ).noEnd
    ).toBeUndefined();
  });

  it('never writes a made-up close when only Opens moves', () => {
    const stored = { openAt: opened, closeAt: null, createdAt: opened };
    const availability = storedResourceAvailability(stored, [], 'resource');
    const moved = {
      ...availability,
      all: {
        ...availability.all,
        opens: { ...availability.all.opens, time: '10:00' },
      },
    };
    const next = applyWindowEdit(
      { ...EMPTY_ASSIGN_TARGETING_VALUE, availability: moved },
      stored,
      false,
      'resource'
    );
    expect(next.openAt).toBe(new Date(2026, 10, 12, 10, 0).getTime());
    expect('closeAt' in next).toBe(false);
  });
});

describe('Manual due date', () => {
  const base = {
    ...EMPTY_ASSIGN_TARGETING_VALUE,
    availability: bellToBell('2026-10-02'),
  };
  const manual = (manualDue: ManualDue | undefined) =>
    applyWhen(
      { ...base, availability: { ...base.availability, manualDue } },
      { mode: 'manual', manualAvailable: true, rosters: [p3], bellWindow }
    ).targeting;

  it('saves a set date and time as both the due date and the close', () => {
    const at = new Date(2026, 9, 9, 23, 59).getTime();
    const targeting = manual({
      kind: 'date',
      day: '2026-10-09',
      time: '23:59',
    });
    expect(targeting.dueAt).toBe(at);
    expect(targeting.closeAt).toBe(at);
    expect(targeting.periodPlan).toEqual({ mode: 'assessment' });
  });

  it('saves only the due date when late work is allowed, so the class stays open', () => {
    const at = new Date(2026, 9, 9, 23, 59).getTime();
    const { targeting } = applyWhen(
      {
        ...base,
        availability: {
          ...base.availability,
          allowLate: true,
          manualDue: { kind: 'date', day: '2026-10-09', time: '23:59' },
        },
      },
      { mode: 'manual', manualAvailable: true, rosters: [p3], bellWindow }
    );
    expect(targeting.dueAt).toBe(at);
    expect(targeting.closeAt).toBeUndefined();
    expect(targeting.periodPlan).toEqual({ mode: 'assessment' });
  });

  it('saves no due date or close when due when ended', () => {
    const targeting = manual({ kind: 'ended' });
    expect(targeting.dueAt).toBeUndefined();
    expect(targeting.closeAt).toBeUndefined();
  });

  it('is ignored on Scheduled', () => {
    const { targeting } = applyWhen(
      {
        ...base,
        availability: {
          ...base.availability,
          manualDue: { kind: 'date', day: '2030-01-01', time: '08:00' },
        },
      },
      { mode: 'scheduled', manualAvailable: true, rosters: [p3], bellWindow }
    );
    expect(targeting.dueAt).not.toBe(new Date(2030, 0, 1, 8, 0).getTime());
  });

  it('reads back as epoch ms', () => {
    expect(manualDueAt({ kind: 'ended' })).toBeNull();
    expect(manualDueAt(undefined)).toBeNull();
    expect(
      manualDueAt({ kind: 'date', day: '2026-10-09', time: '08:30' })
    ).toBe(new Date(2026, 9, 9, 8, 30).getTime());
  });
});

describe('Scheduled opens when assigned', () => {
  const now = new Date(2026, 9, 2, 9, 0);
  const availability = {
    all: {
      opens: { day: '2026-10-02', time: '07:00' },
      closes: { day: '2026-10-02', time: '23:59' },
    },
    allowLate: false,
    opensOnAssign: true,
  };

  it('opens at assign time for submit work', () => {
    expect(
      resolveAvailability(availability, [p3], undefined, 'work', now).openAt
    ).toBe(now.getTime());
  });

  it('keeps the set open when off', () => {
    expect(
      resolveAvailability(
        { ...availability, opensOnAssign: false },
        [p3],
        undefined,
        'work',
        now
      ).openAt
    ).toBe(new Date(2026, 9, 2, 7, 0).getTime());
  });

  it('gives way to a window per class', () => {
    const perClass = {
      ...availability,
      byRoster: { [p3.id]: availability.all, [p5.id]: availability.all },
    };
    expect(
      resolveAvailability(perClass, [p3, p5], undefined, 'work', now).openAt
    ).toBe(new Date(2026, 9, 2, 7, 0).getTime());
  });

  it('judges the window from now', () => {
    const past = {
      ...availability,
      all: {
        opens: { day: '2020-01-01', time: '07:00' },
        closes: { day: '2020-01-01', time: '08:00' },
      },
    };
    expect(availabilityBackwards({ availability: past }, [p3], undefined)).toBe(
      true
    );
    expect(
      availabilityBackwards(
        { availability: { ...past, opensOnAssign: false } },
        [p3],
        undefined
      )
    ).toBe(false);
  });
});

describe('Different time for each student', () => {
  const p4: PeriodRoster = { ...p3, id: 'r4', name: 'Period 4' };
  const students = [
    { key: 'classlink:a', rosterId: 'r3', name: 'Bremer, David' },
    { key: 'classlink:b', rosterId: 'r3', name: 'Kelly, Scarlett' },
    { key: 'classlink:c', rosterId: 'r4', name: 'Lyngstad, Solomon' },
  ];
  const spec = (day: string, open: string, close: string) => ({
    opens: { day, time: open },
    closes: { day, time: close },
  });
  const availability: AssignAvailability = {
    all: spec('2026-12-02', '08:00', '09:00'),
    allowLate: true,
    opensOnAssign: true,
    byStudent: {
      'classlink:a': spec('2026-12-02', '10:00', '11:00'),
      'classlink:b': spec('2026-12-03', '13:00', '14:00'),
      'classlink:c': spec('2026-12-04', '08:30', '09:15'),
    },
  };

  it('saves each student their own Opens and Closes and spans the classes', () => {
    const { targeting, dueAtByRosterId } = applyWhen(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        overridesByKey: { 'classlink:a': { timeMultiplier: 2 } },
        availability,
      },
      {
        mode: 'scheduled',
        manualAvailable: true,
        rosters: [p3, p4],
        bellWindow: undefined,
        students,
      }
    );
    expect(targeting.overridesByKey['classlink:a']).toEqual({
      timeMultiplier: 2,
      openAt: at('2026-12-02', '10:00'),
      closeAt: at('2026-12-02', '11:00'),
    });
    expect(targeting.overridesByKey['classlink:c']).toEqual({
      openAt: at('2026-12-04', '08:30'),
      closeAt: at('2026-12-04', '09:15'),
    });
    expect(targeting.openAt).toBe(at('2026-12-02', '10:00'));
    expect(targeting.closeAt).toBe(at('2026-12-04', '09:15'));
    expect(targeting.dueAt).toBe(at('2026-12-04', '09:15'));
    expect(targeting.periodPlan).toEqual({
      mode: 'assignment',
      studentTimes: true,
      rows: {
        r3: {
          source: 'custom',
          openAt: at('2026-12-02', '10:00'),
          closeAt: at('2026-12-03', '14:00'),
        },
        r4: {
          source: 'custom',
          openAt: at('2026-12-04', '08:30'),
          closeAt: at('2026-12-04', '09:15'),
        },
      },
    });
    expect(dueAtByRosterId).toEqual({
      r3: at('2026-12-03', '14:00'),
      r4: at('2026-12-04', '09:15'),
    });
  });

  it('ignores the student times when the host offers no students', () => {
    const { targeting } = applyWhen(
      { ...EMPTY_ASSIGN_TARGETING_VALUE, availability },
      {
        mode: 'scheduled',
        manualAvailable: true,
        rosters: [p3],
        bellWindow: undefined,
        now: new Date(at('2026-12-02', '07:00')),
      }
    );
    expect(targeting.overridesByKey).toEqual({});
    expect(targeting.periodPlan).toBeUndefined();
    expect(targeting.openAt).toBe(at('2026-12-02', '07:00'));
  });

  it('flags a student window that closes before it opens', () => {
    const backwards: AssignAvailability = {
      ...availability,
      byStudent: {
        ...availability.byStudent,
        'classlink:b': spec('2026-12-03', '14:00', '13:00'),
      },
    };
    expect(
      availabilityBackwards(
        { availability: backwards },
        [p3, p4],
        undefined,
        students
      )
    ).toBe(true);
    expect(
      availabilityBackwards({ availability }, [p3, p4], undefined, students)
    ).toBe(false);
  });
});

describe('closesManually', () => {
  const open: AssignAvailability = {
    all: {
      opens: { day: '2026-10-08', time: '08:00' },
      closes: { day: '2026-10-08', time: '15:00' },
    },
    allowLate: false,
    closesManually: true,
  };

  it('saves no close and no due date across classes', () => {
    const r = resolveAvailability(open, [p3, p5], bellWindow, 'work');
    expect(r.openAt).toBe(at('2026-10-08', '08:00'));
    expect(r.closeAt).toBeUndefined();
    expect(r.dueAt).toBeUndefined();
    expect(r.dueAtByRosterId).toBeUndefined();
    expect(r.periodPlan?.rows?.[p3.id]?.closeAt).toBeUndefined();
  });

  it('is ignored with a window per class', () => {
    const byRoster = { [p3.id]: open.all, [p5.id]: open.all };
    const r = resolveAvailability(
      { ...open, byRoster },
      [p3, p5],
      bellWindow,
      'work'
    );
    expect(r.closeAt).toBe(at('2026-10-08', '15:00'));
  });

  it('reads a saved window with no close as closing when ended', () => {
    const value = storedWhenAvailability(
      { openAt: at('2026-10-08', '08:00'), createdAt: 0 },
      [],
      undefined
    );
    expect(value.closesManually).toBe(true);
    const due = storedWhenAvailability(
      {
        openAt: at('2026-10-08', '08:00'),
        dueAt: at('2026-10-09', '08:00'),
        createdAt: 0,
      },
      [],
      undefined
    );
    expect(due.closesManually).toBeUndefined();
  });

  it('never blocks Assign for a close that is in the past', () => {
    expect(
      availabilityBackwards(
        {
          availability: {
            ...open,
            all: {
              opens: { day: '2026-10-08', time: '08:00' },
              closes: { day: '2026-10-07', time: '08:00' },
            },
          },
        },
        [p3],
        bellWindow
      )
    ).toBe(false);
  });
});

describe('closesManually in an edit', () => {
  const createdAt = 0;
  it('switches a saved window with no close to a set close', () => {
    const stored = { openAt: at('2026-10-02', '09:00'), createdAt };
    const availability = storedWhenAvailability(stored, [], undefined);
    const next = applyWindowEdit(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        availability: {
          ...availability,
          closesManually: false,
          all: {
            ...availability.all,
            closes: { day: '2026-10-03', time: '15:00' },
          },
        },
      },
      stored,
      true
    );
    expect(next.closeAt).toBe(at('2026-10-03', '15:00'));
    expect(next.dueAt).toBe(at('2026-10-03', '15:00'));
  });
});

describe('a default window carried past midnight', () => {
  const opened = new Date(2026, 9, 2, 23, 58);
  const seeded = (): AssignAvailability => ({
    ...defaultAvailability(opened, false),
    opensOnAssign: true,
  });
  const value = { availability: seeded(), workKind: 'work' as const };

  it('is not backwards in the last minute before midnight', () => {
    expect(
      availabilityBackwards(
        value,
        [],
        undefined,
        undefined,
        new Date(2026, 9, 2, 23, 59, 57)
      )
    ).toBe(false);
  });

  it('is not backwards the next morning', () => {
    expect(
      availabilityBackwards(
        value,
        [],
        undefined,
        undefined,
        new Date(2026, 9, 3, 7, 30)
      )
    ).toBe(false);
  });

  it('closes at the end of the new day when assigned the next morning', () => {
    const now = new Date(2026, 9, 3, 7, 30);
    const resolved = resolveAvailability(seeded(), [], undefined, 'work', now);
    expect(resolved.openAt).toBe(now.getTime());
    expect(resolved.closeAt).toBe(at('2026-10-03', '23:59'));
  });

  it('rolls to tomorrow when it is already past 11:59 PM', () => {
    const rolled = rollDefaultClose(seeded(), new Date(2026, 9, 2, 23, 59, 57));
    expect(rolled.all.closes).toEqual({ day: '2026-10-03', time: '23:59' });
  });

  it('never moves a close time the teacher edited', () => {
    const edited: AssignAvailability = {
      ...seeded(),
      all: {
        ...seeded().all,
        closes: { day: '2026-10-02', time: '23:30' },
      },
    };
    const later = new Date(2026, 9, 3, 7, 30);
    expect(rollDefaultClose(edited, later)).toBe(edited);
    expect(
      availabilityBackwards(
        { availability: edited, workKind: 'work' },
        [],
        undefined,
        undefined,
        later
      )
    ).toBe(true);
  });

  it('leaves a close that is still ahead alone', () => {
    const av = seeded();
    expect(rollDefaultClose(av, new Date(2026, 9, 2, 23, 58))).toBe(av);
  });

  it('rolls each class whose close is still the default', () => {
    const base = seeded();
    const edited = { day: '2026-10-02', time: '23:30' };
    const perClass: AssignAvailability = {
      ...base,
      byRoster: {
        r3: base.all,
        r5: { ...base.all, closes: edited },
      },
    };
    const rolled = rollDefaultClose(perClass, new Date(2026, 9, 3, 7, 30));
    expect(rolled.byRoster?.r3.closes).toEqual({
      day: '2026-10-03',
      time: '23:59',
    });
    expect(rolled.byRoster?.r5.closes).toEqual(edited);
    expect(
      availabilityBackwards(
        { availability: { ...perClass, byRoster: { r3: base.all } } },
        [p3, p5],
        undefined,
        undefined,
        new Date(2026, 9, 3, 7, 30)
      )
    ).toBe(false);
  });
});

describe('one shared time edited for a run with class rows', () => {
  const old = at('2026-10-02', '10:00');
  const own = at('2026-10-02', '09:00');
  const later = at('2026-10-05', '15:00');
  const row = (state: 'open' | 'closed', closeAt: number | null) => ({
    state,
    openAt: null,
    closeAt,
    bellPeriodId: null,
    verified: true,
    label: 'P',
    ...(state === 'closed' ? { closedAt: own } : {}),
  });
  const edited = (
    stored: Parameters<typeof windowRowEdits>[1],
    time: string,
    day = '2026-10-05'
  ) => {
    const availability = storedWhenAvailability(stored, [], undefined);
    const value = {
      ...EMPTY_ASSIGN_TARGETING_VALUE,
      closeAt: stored.closeAt ?? undefined,
      dueAt: stored.dueAt ?? undefined,
      availability: {
        ...availability,
        all: { ...availability.all, closes: { day, time } },
      },
    };
    return {
      rows: windowRowEdits(value, stored),
      run: applyWindowEdit(value, stored, true),
    };
  };
  const base = { createdAt: at('2026-10-01', '08:00'), dueAt: old };

  it('moves every class on the shared time and never its state', () => {
    const { rows, run } = edited(
      {
        ...base,
        closeAt: old,
        periodAccess: {
          a: row('open', old + 30_000),
          b: row('closed', old),
          c: row('open', own),
        },
      },
      '15:00'
    );
    expect(rows).toEqual({ a: { closeAt: later }, b: { closeAt: later } });
    expect(run).toMatchObject({ closeAt: later, dueAt: later });
  });

  it('keeps the run open for a class scheduled later than the new time', () => {
    const { rows, run } = edited(
      {
        ...base,
        closeAt: old,
        periodAccess: {
          a: row('open', old),
          b: row('open', old),
          c: row('open', own),
        },
      },
      '08:00',
      '2026-10-02'
    );
    const moved = { closeAt: at('2026-10-02', '08:00') };
    expect(rows).toEqual({ a: moved, b: moved });
    expect(run.closeAt).toBe(own);
  });

  it('moves every class when each one closes at its own bell', () => {
    const { rows, run } = edited(
      {
        ...base,
        closeAt: old,
        periodAccess: {
          a: row('open', old - 7_200_000),
          b: row('closed', old - 3_600_000),
          c: row('open', old),
        },
      },
      '15:00'
    );
    expect(rows).toEqual({
      a: { closeAt: later },
      b: { closeAt: later },
      c: { closeAt: later },
    });
    expect(run).toMatchObject({ closeAt: later, dueAt: later });
  });

  it('writes only the rows when the run itself has no close', () => {
    const { rows, run } = edited(
      { ...base, periodAccess: { a: row('open', old), c: row('open', old) } },
      '15:00'
    );
    expect(rows).toEqual({ a: { closeAt: later }, c: { closeAt: later } });
    expect(run.closeAt).toBeUndefined();
  });
});
