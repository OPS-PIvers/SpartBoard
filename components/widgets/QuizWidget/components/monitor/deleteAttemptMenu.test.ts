import { describe, it, expect, vi } from 'vitest';
import {
  attemptLabel,
  deleteAttemptError,
  deleteAttemptMenuItem,
  deleteAttemptMessage,
  savedAttempts,
} from './deleteAttemptMenu';

const tour = { 'data-tour': 'a' } as never;
const pickTour = { 'data-tour': 'b' } as never;

describe('deleteAttemptMessage', () => {
  it('names the attempt that comes back, with Reopen only where it exists', () => {
    expect(deleteAttemptMessage({ attempt: 3, backTo: 1, limited: true })).toBe(
      "This will delete the student's third attempt. Their first attempt will come back as submitted."
    );
    expect(
      deleteAttemptMessage({
        attempt: 2,
        backTo: 1,
        limited: false,
        canReopen: true,
      })
    ).toBe(
      "This will delete the student's second attempt. Their first attempt will come back as submitted. Select Reopen to let them keep working on their first attempt."
    );
  });

  it('says an earlier attempt still counts only when attempts are limited', () => {
    expect(
      deleteAttemptMessage({ attempt: 1, backTo: null, limited: true })
    ).toBe(
      "This will delete the student's first attempt. The deleted attempt still counts toward the attempt limit."
    );
    expect(
      deleteAttemptMessage({ attempt: 1, backTo: null, limited: false })
    ).toBe("This will delete the student's first attempt.");
  });

  it('tells a missing attempt from a failed delete', () => {
    expect(deleteAttemptError({ code: 'functions/not-found' })).toBe(
      'This attempt is no longer saved.'
    );
    expect(deleteAttemptError(new Error('offline'))).toBe(
      'Could not delete the attempt. Try again.'
    );
  });
});

describe('Delete attempt menu', () => {
  it('names attempts in words up to ten', () => {
    expect(attemptLabel(1)).toBe('First attempt');
    expect(attemptLabel(2)).toBe('Second attempt');
    expect(attemptLabel(10)).toBe('Tenth attempt');
    expect(attemptLabel(11)).toBe('Attempt 11');
  });

  it('is offered only once a student has two attempts', () => {
    expect(deleteAttemptMenuItem([1], tour, pickTour, vi.fn())).toBeNull();
    expect(deleteAttemptMenuItem([], tour, pickTour, vi.fn())).toBeNull();
  });

  it('lists every attempt oldest first and picks by number', () => {
    const onPick = vi.fn();
    const item = deleteAttemptMenuItem([1, 2, 4], tour, pickTour, onPick);
    expect(item?.label).toBe('Delete attempt');
    expect(item?.submenu?.map((s) => s.label)).toEqual([
      'First attempt',
      'Second attempt',
      'Fourth attempt',
    ]);
    item?.submenu?.[2].onClick();
    expect(onPick).toHaveBeenCalledWith(4);
  });
});

describe('savedAttempts', () => {
  it('lists every number that was not deleted', () => {
    expect(savedAttempts(3)).toEqual([1, 2, 3]);
    expect(savedAttempts(4, [1, 3])).toEqual([2, 4]);
    expect(savedAttempts(0)).toEqual([]);
  });
});
