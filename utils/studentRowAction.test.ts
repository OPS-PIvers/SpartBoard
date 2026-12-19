import { describe, expect, it } from 'vitest';
import {
  doorNote,
  studentRowAction,
  type StudentRowFacts,
} from './studentRowAction';

const base: StudentRowFacts = {
  submitted: false,
  focusLocked: false,
  doorShut: false,
  doorClosed: false,
  canUnlock: true,
  canUnsubmit: true,
  canLetIn: true,
};

describe('studentRowAction', () => {
  it('unlocks a focus lockout first', () => {
    expect(
      studentRowAction({ ...base, submitted: true, focusLocked: true })
    ).toBe('unlock');
  });
  it('unsubmits other submitted work', () => {
    expect(studentRowAction({ ...base, submitted: true })).toBe('unsubmit');
    expect(
      studentRowAction({ ...base, submitted: true, canUnsubmit: false })
    ).toBeNull();
  });
  it('reopens past a close and lets in otherwise', () => {
    expect(
      studentRowAction({ ...base, doorShut: true, doorClosed: true })
    ).toBe('reopen');
    expect(studentRowAction({ ...base, doorShut: true })).toBe('let-in');
    expect(
      studentRowAction({ ...base, doorShut: true, canLetIn: false })
    ).toBeNull();
  });
  it('offers nothing to a student who can work', () => {
    expect(studentRowAction(base)).toBeNull();
  });
});

describe('doorNote', () => {
  const row = (state: string, extra: Record<string, unknown> = {}) => ({
    status: 'active',
    periodAccess: {
      c1: {
        state,
        openAt: null,
        closeAt: null,
        bellPeriodId: null,
        verified: true,
        label: 'P1',
        ...extra,
      },
    },
  });
  it('names a paused class', () => {
    expect(doorNote(row('paused'), 'u1', 'c1', 1_000)).toBe('Class paused');
  });
  it('names a closed class', () => {
    expect(doorNote(row('closed', { closedAt: 500 }), 'u1', 'c1', 1_000)).toBe(
      'Class closed'
    );
  });
  it('says nothing for an open class or a paused student', () => {
    expect(doorNote(row('open'), 'u1', 'c1', 1_000)).toBeNull();
    expect(
      doorNote(
        { ...row('open'), pausedStudents: { u1: 900 } },
        'u1',
        'c1',
        1_000
      )
    ).toBeNull();
  });
});
