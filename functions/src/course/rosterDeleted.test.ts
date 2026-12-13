import { describe, it, expect, vi, beforeEach } from 'vitest';

const registered = vi.hoisted((): { opts: { retry?: boolean } } => ({
  opts: {},
}));

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(),
  firestore: vi.fn(() => ({ db: true })),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentDeleted: (opts: { retry?: boolean }, handler: unknown) => {
    registered.opts = opts;
    return handler;
  },
}));
vi.mock('./saveCourse', () => ({
  dropDeletedRoster: vi.fn(() => Promise.resolve()),
}));

import * as admin from '../firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import { dropDeletedRoster } from './saveCourse';
import { courseRosterDeleted } from './rosterDeleted';

type Event = { time?: string; params: { uid: string; rosterId: string } };
const handler = courseRosterDeleted as unknown as (e: Event) => Promise<void>;
const fresh = (): Event => ({
  time: new Date().toISOString(),
  params: { uid: 'teacher-1', rosterId: 'roster-1' },
});
const stale: Event = { ...fresh(), time: '2020-01-01T00:00:00Z' };

function authWith(getUser: () => Promise<unknown>): void {
  vi.mocked(admin.auth).mockReturnValue({ getUser } as never);
}
const transient = () =>
  Promise.reject(
    Object.assign(new Error('unavailable'), {
      code: 'auth/internal-error',
      request: { headers: { authorization: 'Bearer secret' } },
    })
  );

describe('courseRosterDeleted', () => {
  beforeEach(() => {
    vi.mocked(dropDeletedRoster).mockClear();
    vi.mocked(logger.error).mockClear();
  });

  it('registers with retry so a thrown lookup error runs again', () => {
    expect(registered.opts.retry).toBe(true);
  });

  it('stamps the rewritten copies with the teacher district', async () => {
    authWith(() => Promise.resolve({ customClaims: { orgId: 'orono' } }));
    await handler(fresh());
    expect(dropDeletedRoster).toHaveBeenCalledWith(
      { db: true },
      'teacher-1',
      'roster-1',
      expect.any(Number),
      'orono'
    );
  });

  it('still removes the copies when the account is gone', async () => {
    authWith(() =>
      Promise.reject(
        Object.assign(new Error('no user'), { code: 'auth/user-not-found' })
      )
    );
    await handler(fresh());
    expect(dropDeletedRoster).toHaveBeenCalledWith(
      { db: true },
      'teacher-1',
      'roster-1',
      expect.any(Number),
      ''
    );
  });

  it('throws a clean error on a transient lookup failure, then removes the copies on retry', async () => {
    authWith(transient);
    const err: unknown = await handler(fresh()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('auth/internal-error');
    expect(err).not.toHaveProperty('request');
    expect(dropDeletedRoster).not.toHaveBeenCalled();

    authWith(() => Promise.resolve({ customClaims: {} }));
    await handler(fresh());
    expect(dropDeletedRoster).toHaveBeenCalledTimes(1);
  });

  it('logs and drops a failing event older than the retry budget', async () => {
    authWith(transient);
    await expect(handler(stale)).resolves.toBeUndefined();
    expect(dropDeletedRoster).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'courseRosterDeleted: dropping stale event after retries',
      expect.anything()
    );
  });
});
