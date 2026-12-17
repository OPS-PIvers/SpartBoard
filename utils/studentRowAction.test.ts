import { describe, expect, it } from 'vitest';
import { studentRowAction, type StudentRowFacts } from './studentRowAction';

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
