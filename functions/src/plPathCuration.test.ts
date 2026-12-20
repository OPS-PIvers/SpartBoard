import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  auth: vi.fn(),
}));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class HttpsError extends Error {},
}));

import type * as admin from './firebaseAdmin';
import { curatePath } from './plPaths';
import { makeStubFirestore } from './testing/stubFirestore';

const path = {
  type: 'path',
  status: 'published',
  ownerEmail: 'ann@x.org',
  nodes: [
    { id: 'a', moduleId: 'm1', next: { kind: 'go', to: 'b' } },
    { id: 'b', moduleId: 'm2', next: { kind: 'go', to: '' } },
  ],
};

const setup = () =>
  makeStubFirestore({
    'pl_modules/p1': path,
    'pl_roles/boss@x.org': { role: 'manager' },
    'pl_roles/ann@x.org': { role: 'author' },
  });

describe('curatePath', () => {
  it('curates only modules the Manager saved that are still on the path', async () => {
    const stub = setup();
    await curatePath(
      stub.db as unknown as admin.firestore.Firestore,
      'boss@x.org',
      'p1',
      ['m1', 'x9']
    );
    expect(stub.get('pl_path_curation/p1')?.moduleIds).toEqual(['m1']);
  });

  it("records a Manager's path modules", async () => {
    const stub = setup();
    expect(
      await curatePath(
        stub.db as unknown as admin.firestore.Firestore,
        'boss@x.org',
        'p1',
        ['m1', 'm2']
      )
    ).toBe(true);
    expect(stub.get('pl_path_curation/p1')).toMatchObject({
      ownerEmail: 'ann@x.org',
      moduleIds: ['m1', 'm2'],
      by: 'boss@x.org',
    });
  });

  it('records nothing for an Author or a missing path', async () => {
    const stub = setup();
    const db = stub.db as unknown as admin.firestore.Firestore;
    expect(await curatePath(db, 'ann@x.org', 'p1', ['m1'])).toBe(false);
    expect(await curatePath(db, 'boss@x.org', 'nope', ['m1'])).toBe(false);
    expect(stub.has('pl_path_curation/p1')).toBe(false);
  });
});
