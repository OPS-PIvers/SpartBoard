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
import { dropDeletedRoster } from './saveCourse';
import { courseRosterDeleted } from './rosterDeleted';

const handler = courseRosterDeleted as unknown as (event: {
  params: { uid: string; rosterId: string };
}) => Promise<void>;
const event = { params: { uid: 'teacher-1', rosterId: 'roster-1' } };

function authWith(getUser: () => Promise<unknown>): void {
  vi.mocked(admin.auth).mockReturnValue({ getUser } as never);
}

describe('courseRosterDeleted', () => {
  beforeEach(() => {
    vi.mocked(dropDeletedRoster).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('registers with retry so a thrown lookup error runs again', () => {
    expect(registered.opts.retry).toBe(true);
  });

  it('stamps the rewritten copies with the teacher district', async () => {
    authWith(() => Promise.resolve({ customClaims: { orgId: 'orono' } }));
    await handler(event);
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
    await handler(event);
    expect(dropDeletedRoster).toHaveBeenCalledWith(
      { db: true },
      'teacher-1',
      'roster-1',
      expect.any(Number),
      ''
    );
  });

  it('throws on a transient lookup error, then removes the copies on retry', async () => {
    const transient = Object.assign(new Error('unavailable'), {
      code: 'auth/internal-error',
    });
    authWith(() => Promise.reject(transient));
    await expect(handler(event)).rejects.toBe(transient);
    expect(dropDeletedRoster).not.toHaveBeenCalled();

    authWith(() => Promise.resolve({ customClaims: {} }));
    await handler(event);
    expect(dropDeletedRoster).toHaveBeenCalledTimes(1);
  });
});
