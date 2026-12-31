import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(
  (): { docs: Record<string, Record<string, unknown> | 'denied'> } => ({
    docs: {},
  })
);

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/hooks/useStudentAssignments', () => ({
  KIND_CONFIG: {
    flashcards: { collectionName: 'flashcard_sessions' },
    quiz: { collectionName: 'quiz_sessions' },
  },
}));
vi.mock('@/utils/assignmentPseudonym', () => ({ getCachedPseudonym: vi.fn() }));
vi.mock('@/utils/miniAppResults', () => ({
  readOwnMiniAppSubmission: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  getDoc: (path: string) => {
    const data = h.docs[path];
    return data === 'denied'
      ? Promise.reject(
          Object.assign(new Error('denied'), { code: 'permission-denied' })
        )
      : Promise.resolve({ exists: () => data !== undefined, data: () => data });
  },
}));

import { readStudentResponseDoc } from '@/utils/studentResponseDoc';

const PROGRESS = 'flashcard_sessions/s1/progress/u1';
const RECEIPT = 'flashcard_sessions/s1/receipts/u1';
const read = (kind: 'flashcards' | 'quiz' = 'flashcards') =>
  readStudentResponseDoc({ kind, sessionId: 's1' }, 'u1');

beforeEach(() => {
  h.docs = {};
});

describe('readStudentResponseDoc for a Check with hidden results', () => {
  it('reads the receipt when the progress doc is closed to the student', async () => {
    h.docs = { [PROGRESS]: 'denied', [RECEIPT]: { submittedAt: 5 } };
    await expect(read()).resolves.toEqual({ submittedAt: 5 });
  });

  it('still fails when no receipt explains the refusal', async () => {
    h.docs = { [PROGRESS]: 'denied' };
    await expect(read()).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('never hides a refusal on another kind', async () => {
    h.docs = { 'quiz_sessions/s1/responses/u1': 'denied' };
    await expect(read('quiz')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});
