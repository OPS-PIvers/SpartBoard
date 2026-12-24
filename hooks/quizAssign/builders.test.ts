import { describe, expect, it } from 'vitest';
import { applyWhen } from '@/utils/assignAvailability';
import { SAMPLE_ROSTERS } from '@/components/common/library/assignStepper/assignStepperTestRosters';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
import { combineDateAndTime } from '@/utils/localDate';
import {
  buildAssignCreateOptions,
  buildAssignSessionTargets,
} from './builders';

const rosters = SAMPLE_ROSTERS.slice(0, 2);
const spec = (opens: string, closes: string) => ({
  opens: { day: '2026-12-03', time: opens },
  closes: { day: '2026-12-03', time: closes },
});

describe('buildAssignSessionTargets per-class times without bells', () => {
  it('saves each class its own Opens and Closes on its row', () => {
    const { targeting } = applyWhen(
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        availability: {
          all: spec('08:00', '23:59'),
          byRoster: {
            [rosters[0].id]: spec('08:00', '09:00'),
            [rosters[1].id]: spec('10:00', '11:00'),
          },
          allowLate: false,
        },
      },
      {
        mode: 'scheduled',
        manualAvailable: true,
        rosters,
        bellWindow: undefined,
        now: new Date(2026, 11, 2, 12),
      }
    );
    const { sessionPeriodAccess } = buildAssignSessionTargets({
      mode: 'student',
      rosters,
      rosterIds: rosters.map((r) => r.id),
      periodPlan: targeting.periodPlan,
      sharedWindow: targeting,
      bellWindow: undefined,
      manualStart: false,
    });
    const rows = Object.values(sessionPeriodAccess ?? {});
    const row = (id: string) => rows.find((r) => r.rosterId === id);
    expect(row(rosters[0].id)).toMatchObject({
      state: 'open',
      openAt: combineDateAndTime('2026-12-03', '08:00'),
      closeAt: combineDateAndTime('2026-12-03', '09:00'),
    });
    expect(row(rosters[1].id)).toMatchObject({
      state: 'open',
      openAt: combineDateAndTime('2026-12-03', '10:00'),
      closeAt: combineDateAndTime('2026-12-03', '11:00'),
    });
    expect(targeting.openAt).toBe(combineDateAndTime('2026-12-03', '08:00'));
  });
});

describe('buildAssignCreateOptions starting status without classes', () => {
  const status = (
    audience: 'staff' | 'students',
    manualStart: boolean,
    mode: 'student' | 'teacher' = 'student'
  ) =>
    buildAssignCreateOptions({
      mode,
      now: 0,
      stepper: { manualStart, audience },
      rosters: [],
      rosterIds: [],
      derived: { classIds: [], rosterIds: [], classPeriodByClassId: {} },
      periodGate: undefined,
      sessionPeriodAccess: null,
      resolvedTargeting: EMPTY_ASSIGN_TARGETING_VALUE,
      dueAt: null,
    } as unknown as Parameters<typeof buildAssignCreateOptions>[0])
      .initialStatus;

  it('opens a scheduled staff quiz and keeps a Manual or live one paused', () => {
    expect(status('staff', false)).toBe('active');
    expect(status('staff', true)).toBe('paused');
    expect(status('staff', false, 'teacher')).toBe('paused');
    expect(status('students', false)).toBe('paused');
  });
});

describe('buildAssignCreateOptions Manual due mark', () => {
  const due = combineDateAndTime('2026-12-03', '09:00') ?? 0;
  const build = (
    manualStart: boolean,
    closeAt: number | undefined,
    dueAt: number | null
  ) =>
    buildAssignCreateOptions({
      mode: 'student',
      now: 0,
      stepper: { manualStart },
      rosters: [],
      rosterIds: [],
      derived: { classIds: [], rosterIds: [], classPeriodByClassId: {} },
      periodGate: undefined,
      sessionPeriodAccess: null,
      resolvedTargeting: { ...EMPTY_ASSIGN_TARGETING_VALUE, closeAt },
      dueAt,
    } as unknown as Parameters<typeof buildAssignCreateOptions>[0]);

  it('marks a Manual due that closes at the due time', () => {
    expect(build(true, due, due)).toMatchObject({ manualDue: true });
  });

  it('leaves a Scheduled, late-allowed or undated assignment unmarked', () => {
    expect(build(false, due, due)).not.toHaveProperty('manualDue');
    expect(build(true, undefined, due)).not.toHaveProperty('manualDue');
    expect(build(true, undefined, null)).not.toHaveProperty('manualDue');
  });
});
