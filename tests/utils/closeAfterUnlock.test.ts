import { describe, expect, it } from 'vitest';
import { closeWithPass } from '@/utils/periodAccess';
import {
  needsLetInToResume,
  resumePassUntil,
} from '@/utils/perClassConversion';
import { withPassWindow } from '@/utils/studentLanding';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const row = (closeAt: number | null, state = 'open' as const) => ({
  state,
  openAt: null,
  closeAt,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
});

describe('closeWithPass', () => {
  it('moves a past close to a pass that runs later', () => {
    const s = { studentAccess: { u: NOW + HOUR } };
    expect(closeWithPass(s, 'u', NOW - HOUR)).toBe(NOW + HOUR);
  });
  it('keeps the close without a pass, for another student, or with no close', () => {
    const s = { studentAccess: { other: NOW + HOUR } };
    expect(closeWithPass(s, 'u', NOW - HOUR)).toBe(NOW - HOUR);
    expect(
      closeWithPass({ studentAccess: { u: NOW + HOUR } }, 'u', undefined)
    ).toBe(undefined);
    expect(closeWithPass(s, null, NOW - HOUR)).toBe(NOW - HOUR);
  });
  it('keeps a later close over an earlier pass', () => {
    const s = { studentAccess: { u: NOW } };
    expect(closeWithPass(s, 'u', NOW + HOUR)).toBe(NOW + HOUR);
  });
  it("uses the student's own pass on a per-student run", () => {
    const s = { studentTimes: true, studentAccess: { u: NOW } };
    expect(closeWithPass(s, 'u', NOW + HOUR)).toBe(NOW);
    expect(closeWithPass({ studentTimes: true }, 'u', NOW + HOUR)).toBe(
      NOW + HOUR
    );
  });
});

describe('needsLetInToResume', () => {
  it('is true once the class row closed', () => {
    const s = { status: 'active', periodAccess: { c: row(NOW - HOUR) } };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
  it('is true once the quiz itself closed, even with an open row', () => {
    const s = {
      status: 'active',
      closeAt: NOW - HOUR,
      periodAccess: { c: row(null) },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
  it('is true past a Manual due that locks classes', () => {
    const s = {
      status: 'active',
      dueLocks: true,
      dueAt: NOW - HOUR,
      periodAccess: { c: row(null) },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
  it('is false while the class is open and nothing closed', () => {
    const s = {
      status: 'active',
      closeAt: NOW + HOUR,
      periodAccess: { c: row(NOW + HOUR) },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(false);
  });
});

describe('needsLetInToResume with a pass already given', () => {
  it('leaves a running or scheduled pass alone', () => {
    const s = {
      status: 'active',
      closeAt: NOW - HOUR,
      periodAccess: { c: row(NOW - HOUR) },
      studentAccess: { u: NOW + 2 * HOUR },
      studentAccessFrom: { u: NOW + HOUR },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(false);
  });
  it('replaces a pass that ran out', () => {
    const s = {
      status: 'active',
      periodAccess: { c: row(NOW - HOUR) },
      studentAccess: { u: NOW - 1 },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
});

describe('resumePassUntil', () => {
  it('runs to the end of the local day', () => {
    const end = new Date(resumePassUntil(NOW));
    expect(end.getHours()).toBe(23);
    expect(end.getMinutes()).toBe(59);
    expect(end.toDateString()).toBe(new Date(NOW).toDateString());
  });
});

describe('withPassWindow on a Scheduled close', () => {
  const summary = (studentAccess: Record<string, number>) =>
    ({
      compositeId: 'quiz:s1',
      kind: 'quiz',
      closeAt: NOW - HOUR,
      periodGate: {
        periodAccess: { c: row(NOW - HOUR) },
        studentAccess,
        periodKeys: ['c'],
      },
    }) as unknown as AssignmentSummary;
  it('moves the close to a running pass, for that student only', () => {
    const a = summary({ u: NOW + HOUR });
    expect(withPassWindow(a, 'u', NOW).closeAt).toBe(NOW + HOUR);
    expect(withPassWindow(a, 'other', NOW).closeAt).toBe(NOW - HOUR);
  });
});

describe('withPassWindow due time for a make-up student', () => {
  const summary = (close: number | null) =>
    ({
      compositeId: 'quiz:s1',
      kind: 'quiz',
      dueAt: NOW + 3 * HOUR,
      periodGate: {
        periodAccess: { c: row(close) },
        studentAccess: { u: NOW + 2 * HOUR, later: NOW + 5 * HOUR },
        studentAccessFrom: { u: NOW + HOUR, later: NOW - HOUR },
        periodKeys: ['c'],
      },
    }) as unknown as AssignmentSummary;
  it('is when their own time ends, once their class has closed', () => {
    const a = summary(NOW - HOUR);
    expect(withPassWindow(a, 'u', NOW).dueAt).toBe(NOW + 2 * HOUR);
    expect(withPassWindow(a, 'later', NOW).dueAt).toBe(NOW + 3 * HOUR);
    expect(withPassWindow(a, 'other', NOW).dueAt).toBe(NOW + 3 * HOUR);
  });
  it('stays the class due time while the class is open', () => {
    expect(withPassWindow(summary(null), 'u', NOW).dueAt).toBe(NOW + 3 * HOUR);
  });
});
