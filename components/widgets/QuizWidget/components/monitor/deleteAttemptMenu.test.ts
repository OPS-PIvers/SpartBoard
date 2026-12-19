import { describe, it, expect, vi } from 'vitest';
import { attemptLabel, deleteAttemptMenuItem } from './deleteAttemptMenu';

const tour = { 'data-tour': 'a' } as never;
const pickTour = { 'data-tour': 'b' } as never;

describe('Delete attempt menu', () => {
  it('names attempts in words up to ten', () => {
    expect(attemptLabel(1)).toBe('First attempt');
    expect(attemptLabel(2)).toBe('Second attempt');
    expect(attemptLabel(10)).toBe('Tenth attempt');
    expect(attemptLabel(11)).toBe('Attempt 11');
  });

  it('is offered only once a student has two attempts', () => {
    expect(deleteAttemptMenuItem(1, tour, pickTour, vi.fn())).toBeNull();
    expect(deleteAttemptMenuItem(0, tour, pickTour, vi.fn())).toBeNull();
  });

  it('lists every attempt oldest first and picks by number', () => {
    const onPick = vi.fn();
    const item = deleteAttemptMenuItem(3, tour, pickTour, onPick);
    expect(item?.label).toBe('Delete attempt');
    expect(item?.submenu?.map((s) => s.label)).toEqual([
      'First attempt',
      'Second attempt',
      'Third attempt',
    ]);
    item?.submenu?.[1].onClick();
    expect(onPick).toHaveBeenCalledWith(2);
  });
});
