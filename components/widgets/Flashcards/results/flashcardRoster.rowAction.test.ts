import { describe, expect, it, vi } from 'vitest';
import { flashcardMenuItems } from './flashcardRoster';

const fn = () => vi.fn<() => void>();

describe('flashcardMenuItems row action labels', () => {
  it('uses the action label when one is given', () => {
    const letIn = Object.assign(fn(), { label: 'Reopen' });
    const unlock = Object.assign(fn(), { label: 'Unsubmit' });
    const labels = flashcardMenuItems(letIn, fn(), undefined, unlock).map(
      (i) => i.label
    );
    expect(labels).toEqual(['Reopen', 'Unsubmit', 'Remove student']);
  });

  it('keeps the old words without one', () => {
    const labels = flashcardMenuItems(fn(), fn(), undefined, fn()).map(
      (i) => i.label
    );
    expect(labels).toEqual(['Let in now', 'Unlock attempt', 'Remove student']);
  });
});
