import { describe, it, expect, vi } from 'vitest';
import { Firestore, Timestamp, FieldPath } from 'firebase-admin/firestore';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), { Timestamp, FieldPath }),
}));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_o: unknown, h: () => Promise<void>) => h,
}));

import { scanQuery } from './finalizeExpiredQuizAttempts';

describe('scanQuery against the real Firestore SDK (offline)', () => {
  const db = new Firestore({ projectId: 'x' });

  it('builds a first page and a cursor page without throwing', () => {
    expect(() => scanQuery(db as never, 1e12, 2e12)).not.toThrow();
    expect(() =>
      scanQuery(db as never, 1e12, 2e12, {
        atMs: 1.5e12,
        path: 'quiz_sessions/s/responses/r',
      })
    ).not.toThrow();
  });
});
