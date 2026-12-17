import { describe, expect, it, vi } from 'vitest';
import { flashcardMenuItems } from './flashcardRoster';

describe('flashcardMenuItems row action labels', () => {
  it('uses the action label when one is given', () => {
    const letIn = Object.assign(vi.fn(), { label: 'Reopen' });
    const unlock = Object.assign(vi.fn(), { label: 'Unsubmit' });
    const labels = flashcardMenuItems(letIn, vi.fn(), undefined, unlock).map(
      (i) => i.label
    );
    expect(labels).toEqual(['Reopen', 'Unsubmit', 'Remove student']);
  });

  it('keeps the old words without one', () => {
    const labels = flashcardMenuItems(vi.fn(), vi.fn(), undefined, vi.fn()).map(
      (i) => i.label
    );
    expect(labels).toEqual(['Let in now', 'Unlock attempt', 'Remove student']);
  });
});
