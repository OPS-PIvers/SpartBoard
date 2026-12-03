// getPreviewUsageV1 caller gate: only a verified admin email reads the counts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeStubFirestore } from './testing/stubFirestore';

let db = makeStubFirestore().db;
vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(() => db, {
    FieldValue: { serverTimestamp: () => 'TS', delete: () => 'DEL' },
  }),
}));
vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return { onCall: (_o: unknown, h: unknown) => h, HttpsError: FakeHttpsError };
});

import { getPreviewUsageV1 } from './previewUsage';

type Handler = (req: unknown) => Promise<{ counts: unknown }>;
const call = getPreviewUsageV1 as unknown as Handler;
const ADMIN = 'boss@orono.k12.mn.us';
const req = (token: Record<string, unknown>) => ({
  auth: { uid: 'u1', token: { email: ADMIN, email_verified: true, ...token } },
  data: {},
});

beforeEach(() => {
  db = makeStubFirestore({ [`admins/${ADMIN}`]: { email: ADMIN } }).db;
});

describe('getPreviewUsageV1 caller gate', () => {
  it('serves a verified admin', async () => {
    await expect(call(req({}))).resolves.toMatchObject({ counts: {} });
  });

  it.each([
    ['an unverified email', { email_verified: false }],
    ['a missing email_verified', { email_verified: undefined }],
    ['an anonymous token', { firebase: { sign_in_provider: 'anonymous' } }],
    ['a student token', { studentRole: true }],
    ['a PIN token', { pinLogin: true }],
  ])('refuses %s matching an /admins doc', async (_label, token) => {
    await expect(call(req(token))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});
