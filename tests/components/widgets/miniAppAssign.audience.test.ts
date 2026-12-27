import { describe, expect, it, vi } from 'vitest';
import { assignMiniApp } from '@/components/widgets/MiniApp/miniAppAssign';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
import type { MiniAppItem } from '@/types';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => vi.fn(() => Promise.resolve({ data: {} }))),
}));

describe('assignMiniApp audience', () => {
  it('passes staff to the teacher record as well as the session', async () => {
    const createSession = vi.fn(() => Promise.resolve('sess-1'));
    const createAssignment = vi.fn(() => Promise.resolve('a1'));
    await assignMiniApp(
      {
        uid: 't1',
        rosters: [],
        createSession,
        createAssignment,
        setTargetSkippedCount: vi.fn(),
        saveStandards: false,
        addToast: vi.fn(),
      },
      {
        app: { id: 'app-1', title: 'App' } as MiniAppItem,
        assignmentName: 'App',
        selectedRosters: [],
        mode: 'submissions',
        targeting: EMPTY_ASSIGN_TARGETING_VALUE,
        expandedTargeting: EMPTY_ASSIGN_TARGETING_VALUE,
        audience: 'staff',
      }
    );
    expect(createSession).toHaveBeenCalledWith(
      expect.anything(),
      't1',
      'App',
      expect.objectContaining({ audience: 'staff' })
    );
    expect(createAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ audience: 'staff' })
    );
  });
});
