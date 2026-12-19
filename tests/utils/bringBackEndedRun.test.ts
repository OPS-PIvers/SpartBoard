import { describe, it, expect, vi } from 'vitest';
import type { QuizAssignment } from '@/types';

const fs = vi.hoisted(() => ({ updateDoc: vi.fn(() => Promise.resolve()) }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ path: path.join('/') })),
  updateDoc: fs.updateDoc,
}));

import { bringBackEndedRun } from '@/utils/bringBackEndedRun';

const a = {
  id: 'a1',
  teacherUid: 't1',
  doneAt: 111,
  closedAt: 222,
} as unknown as QuizAssignment;

const lifecycle = (resume: () => Promise<void>) =>
  ({
    reopenAssignment: vi.fn(() => Promise.resolve()),
    resumeAssignment: vi.fn(resume),
    deactivateAssignment: vi.fn(() => Promise.resolve()),
    pauseAssignment: vi.fn(),
  }) as never;

describe('bringBackEndedRun', () => {
  it('re-ends, restores the marks and rethrows when resume throws', async () => {
    const lc = lifecycle(() => Promise.reject(new Error('boom'))) as {
      deactivateAssignment: ReturnType<typeof vi.fn>;
    };
    await expect(bringBackEndedRun(a, lc as never)).rejects.toThrow('boom');
    expect(lc.deactivateAssignment).toHaveBeenCalledWith('a1');
    expect(fs.updateDoc).toHaveBeenCalledWith(expect.anything(), {
      doneAt: 111,
      closedAt: 222,
    });
  });

  it('returns an undo that ends the run again with the marks back', async () => {
    fs.updateDoc.mockClear();
    const lc = lifecycle(() => Promise.resolve()) as {
      deactivateAssignment: ReturnType<typeof vi.fn>;
    };
    const undo = await bringBackEndedRun(a, lc as never);
    expect(lc.deactivateAssignment).not.toHaveBeenCalled();
    await undo();
    expect(lc.deactivateAssignment).toHaveBeenCalledWith('a1');
    expect(fs.updateDoc).toHaveBeenCalledTimes(1);
  });
});
