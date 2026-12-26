import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningSet } from '@/types';
import {
  assignGuidedLearning,
  type GuidedLearningAssignDeps,
} from './guidedLearningAssign';

const deleted = vi.hoisted(() => [] as string[]);
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  deleteDoc: (path: string) => {
    deleted.push(path);
    return Promise.resolve();
  },
}));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));

const SET: GuidedLearningSet = {
  id: 'set-1',
  title: 'Cells',
  imageUrls: ['https://example.com/a.png'],
  steps: [],
  mode: 'structured',
  createdAt: 1,
  updatedAt: 1,
};

const deps = (
  createAssignment: GuidedLearningAssignDeps['createAssignment']
): GuidedLearningAssignDeps => ({
  uid: 'teacher-1',
  rosters: [],
  createSession: () => Promise.resolve('https://app/guided-learning/s1'),
  createAssignment,
  assignmentMode: 'submissions',
  addToast: vi.fn(),
});

beforeEach(() => {
  deleted.length = 0;
});

describe('assignGuidedLearning', () => {
  it('fails and removes the session when the assignment record is refused', async () => {
    const onAssigned = vi.fn();
    const onSessionCreated = vi.fn();
    await expect(
      assignGuidedLearning(
        deps(() => Promise.reject(new Error('refused'))),
        SET,
        'personal',
        [],
        undefined,
        { onAssigned, onSessionCreated }
      )
    ).rejects.toThrow('refused');
    expect(deleted).toEqual(['guided_learning_sessions/s1']);
    expect(onAssigned).not.toHaveBeenCalled();
    expect(onSessionCreated).not.toHaveBeenCalled();
  });
});
