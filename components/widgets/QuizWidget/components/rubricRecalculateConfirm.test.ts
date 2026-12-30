import { describe, expect, it, vi } from 'vitest';
import { confirmRubricRecalculate } from './rubricRecalculateConfirm';

describe('confirmRubricRecalculate', () => {
  it('asks Quiz teachers to send grades again and Writing teachers only to recalculate', async () => {
    const showConfirm = vi.fn(() => Promise.resolve(true));
    await confirmRubricRecalculate(showConfirm, 2, 'quiz');
    await confirmRubricRecalculate(showConfirm, 1, 'writing');
    expect(showConfirm.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      'This change will recalculate the score for 2 students. Send grades again if they were already sent.',
      'This change will recalculate the score for 1 student.',
    ]);
  });

  it('skips the question when no score changes', async () => {
    const showConfirm = vi.fn(() => Promise.resolve(false));
    await expect(
      confirmRubricRecalculate(showConfirm, 0, 'writing')
    ).resolves.toBe(true);
    expect(showConfirm).not.toHaveBeenCalled();
  });
});
