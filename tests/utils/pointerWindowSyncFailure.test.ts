import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDoc } from 'firebase/firestore';
import {
  setPointerWindowSyncFailureHandler,
  syncPointerWindows,
} from '@/utils/pointerWindowSync';

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  deleteField: vi.fn(),
  doc: vi.fn(),
  FieldPath: class {},
  getDoc: vi.fn(),
  updateDoc: vi.fn(),
}));

const target = {
  uid: 't1',
  kind: 'quiz' as const,
  assignmentCollection: 'quiz_assignments',
  assignmentId: 'a1',
};

describe('syncPointerWindows failure', () => {
  afterEach(() => setPointerWindowSyncFailureHandler(null));

  it('stays silent when nothing needs syncing', async () => {
    vi.mocked(getDoc).mockResolvedValue({ data: () => undefined } as never);
    const handler = vi.fn();
    setPointerWindowSyncFailureHandler(handler);
    await syncPointerWindows(vi.fn(), target, { closeAt: null }, null);
    expect(handler).not.toHaveBeenCalled();
  });

  it('tells the teacher and does not throw', async () => {
    vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
    const handler = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setPointerWindowSyncFailureHandler(handler);
    await expect(
      syncPointerWindows(vi.fn(), target, { closeAt: null }, null)
    ).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
