import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  setPointerWindowSyncFailureHandler,
  syncPointerWindows,
} from '@/utils/pointerWindowSync';

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  deleteField: vi.fn(),
  doc: vi.fn(),
  FieldPath: class {},
  getDoc: vi.fn(() => Promise.reject(new Error('offline'))),
  updateDoc: vi.fn(),
}));

describe('syncPointerWindows failure', () => {
  afterEach(() => setPointerWindowSyncFailureHandler(null));

  it('tells the teacher and does not throw', async () => {
    const handler = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setPointerWindowSyncFailureHandler(handler);
    await expect(
      syncPointerWindows(
        vi.fn(),
        {
          uid: 't1',
          kind: 'quiz',
          assignmentCollection: 'quiz_assignments',
          assignmentId: 'a1',
        },
        { closeAt: null },
        null
      )
    ).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
