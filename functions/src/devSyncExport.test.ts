import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verify, adminDocs } = vi.hoisted(() => ({
  verify: {
    payload: null as Record<string, unknown> | null,
    calls: [] as unknown[],
  },
  adminDocs: { ids: ['boss@x.org', 'paul.ivers@orono.k12.mn.us'] as string[] },
}));

vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken(arg: unknown) {
      verify.calls.push(arg);
      const payload = verify.payload;
      if (!payload) return Promise.reject(new Error('bad'));
      return Promise.resolve({ getPayload: () => payload });
    }
  },
  GoogleAuth: class {
    getAccessToken = () => Promise.resolve('tok');
  },
}));

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: () => ({
    getUserByEmail: (email: string) =>
      email === 'paul.ivers@orono.k12.mn.us'
        ? Promise.resolve({
            uid: 'p1',
            emailVerified: true,
            providerData: [{ providerId: 'google.com' }],
          })
        : Promise.reject(new Error('auth/user-not-found')),
  }),
  firestore: Object.assign(
    vi.fn(() => ({
      doc: (path: string) => ({ path }),
      collection: () => ({
        get: () =>
          Promise.resolve({ docs: adminDocs.ids.map((id) => ({ id })) }),
      }),
    })),
    { Timestamp: class {}, GeoPoint: class {} }
  ),
}));

vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));

vi.mock('firebase-functions/v2/https', () => ({
  onCall: vi.fn((_opts: unknown, handler: unknown) => handler),
  onRequest: vi.fn((_opts: unknown, handler: unknown) => handler),
  HttpsError: class HttpsError extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));

import {
  DEV_SYNC_CALLER,
  devSyncExportV1,
  exportListKind,
  isDevCaller,
  parseExportRequest,
  runExport,
} from './devSyncExport';
import { DEV_SYNC_EXPORT_URL, type MaterialsPage } from './devSyncFromProd';

const base = 'projects/spartboard/databases/(default)/documents/';
const t = '2026-09-22T00:00:00Z';
const doc = (path: string, fields: Record<string, unknown> = {}) => ({
  name: base + path,
  createTime: t,
  fields,
});

function stubFirestore(pages: Record<string, unknown[]>): string[] {
  const listed: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = decodeURIComponent(
        url.split('/documents/')[1].split('?')[0]
      );
      listed.push(path);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ documents: pages[path] ?? [] }),
      });
    })
  );
  return listed;
}

describe('exportListKind', () => {
  it('allows config collections, org config subcollections and Sketches', () => {
    expect(exportListKind('admin_settings')).toBe('whole');
    expect(exportListKind('organizations')).toBe('whole');
    expect(exportListKind('organizations/orono/buildings')).toBe('whole');
    expect(exportListKind('organizations/orono/members')).toBe('members');
    expect(exportListKind('playground_sketches')).toBe('sketches');
  });

  it('refuses student data, user trees and path tricks', () => {
    for (const path of [
      'users',
      'users/abc/quizzes',
      'pin_index',
      'lti_launch_codes',
      'mcp_oauth',
      'quiz_sessions',
      'organizations/orono/students',
      'organizations/orono/../users',
      'organizations/orono/buildings/hs/secret',
      'admin_settings/x/y',
      '',
      42,
    ]) {
      expect(exportListKind(path)).toBeNull();
    }
  });
});

describe('parseExportRequest', () => {
  it('accepts a synced collection for an email', () => {
    expect(
      parseExportRequest({
        op: 'materials',
        email: ' Boss@X.org ',
        collection: 'quizzes',
      })
    ).toEqual({ op: 'materials', email: 'boss@x.org', collection: 'quizzes' });
  });

  it('refuses odd page tokens', () => {
    expect(
      parseExportRequest({ op: 'list', path: 'admins', pageToken: 'a b' })
    ).toBeNull();
    expect(
      parseExportRequest({ op: 'list', path: 'admins', pageToken: 'abc=' })
    ).toEqual({ op: 'list', path: 'admins', pageToken: 'abc=' });
  });

  it('refuses collections outside the materials allowlist', () => {
    for (const collection of ['responses', 'mcp_grants', 'assignments']) {
      expect(
        parseExportRequest({ op: 'materials', email: 'a@x.org', collection })
      ).toBeNull();
    }
    expect(
      parseExportRequest({
        op: 'materials',
        email: 'a/b',
        collection: 'quizzes',
      })
    ).toBeNull();
    expect(parseExportRequest({ op: 'list', path: 'users' })).toBeNull();
    expect(parseExportRequest(null)).toBeNull();
  });

  it('accepts a verified class list read for an email only', () => {
    expect(
      parseExportRequest({ op: 'verifiedClasses', email: ' Boss@X.org ' })
    ).toEqual({ op: 'verifiedClasses', email: 'boss@x.org' });
    expect(
      parseExportRequest({ op: 'verifiedClasses', email: 'a/b' })
    ).toBeNull();
    expect(parseExportRequest({ op: 'verifiedClasses' })).toBeNull();
    expect(
      parseExportRequest({
        op: 'verifiedClasses',
        email: 'a@x.org',
        pageToken: 'abc',
      })
    ).toBeNull();
  });
});

describe('isDevCaller', () => {
  beforeEach(() => {
    verify.payload = null;
    verify.calls = [];
  });

  it('accepts only the dev functions identity for this audience', async () => {
    verify.payload = { email: DEV_SYNC_CALLER, email_verified: true };
    expect(await isDevCaller('Bearer abc')).toBe(true);
    expect(verify.calls).toContainEqual({
      idToken: 'abc',
      audience: DEV_SYNC_EXPORT_URL,
    });
  });

  it('refuses other identities, bad tokens and missing headers', async () => {
    verify.payload = {
      email: 'someone@spartboard-dev.iam.gserviceaccount.com',
      email_verified: true,
    };
    expect(await isDevCaller('Bearer abc')).toBe(false);
    verify.payload = { email: DEV_SYNC_CALLER, email_verified: false };
    expect(await isDevCaller('Bearer abc')).toBe(false);
    verify.payload = null;
    expect(await isDevCaller('Bearer abc')).toBe(false);
    expect(await isDevCaller(undefined)).toBe(false);
    expect(await isDevCaller('Basic abc')).toBe(false);
  });
});

describe('runExport', () => {
  afterEach(() => vi.unstubAllGlobals());

  const body = async (req: Parameters<typeof runExport>[0]) => {
    const out = await runExport(req, 'tok');
    if (out.status !== 200) throw new Error(`status ${out.status}`);
    return out.body as {
      docs: { name: string; fields: Record<string, unknown> }[];
      nextPageToken?: string;
    };
  };

  it('keeps only admin, non-student members', async () => {
    stubFirestore({
      'organizations/orono/members': [
        doc('organizations/orono/members/boss@x.org', {
          roleId: { stringValue: 'teacher' },
        }),
        doc('organizations/orono/members/kid@x.org', {
          roleId: { stringValue: 'student' },
        }),
        doc('organizations/orono/members/staff@x.org'),
      ],
    });
    const out = await body({ op: 'list', path: 'organizations/orono/members' });
    expect(out.docs.map((d) => d.name.split('/').pop())).toEqual([
      'boss@x.org',
    ]);
  });

  it('drops the Storage picture from Sketches before they leave prod', async () => {
    stubFirestore({
      playground_sketches: [
        doc('playground_sketches/s1', {
          title: { stringValue: 'x' },
          picturePath: { stringValue: 'p.png' },
        }),
      ],
    });
    const out = await body({ op: 'list', path: 'playground_sketches' });
    expect(Object.keys(out.docs[0].fields)).toEqual(['title']);
  });

  it('keeps student emails in user roles on prod', async () => {
    stubFirestore({
      admin_settings: [
        doc('admin_settings/user_roles', {
          teachers: { arrayValue: {} },
          students: { arrayValue: {} },
        }),
        doc('admin_settings/other', { students: { stringValue: 'x' } }),
      ],
    });
    const out = await body({ op: 'list', path: 'admin_settings' });
    expect(Object.keys(out.docs[0].fields)).toEqual(['teachers']);
    expect(Object.keys(out.docs[1].fields)).toEqual(['students']);
  });

  it('passes the page token through', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        urls.push(url);
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ documents: [], nextPageToken: 'n2' }),
        });
      })
    );
    const out = await body({
      op: 'list',
      path: 'standards_catalog',
      pageToken: 'n1',
    });
    expect(urls[0]).toContain('pageToken=n1');
    expect(out.nextPageToken).toBe('n2');
  });

  it('refuses materials for anyone outside the sync list, even an admin', async () => {
    const listed = stubFirestore({});
    expect(
      await runExport(
        { op: 'materials', email: 'boss@x.org', collection: 'rosters' },
        'tok'
      )
    ).toEqual({ status: 403 });
    expect(
      await runExport(
        { op: 'materials', email: 'teacher@x.org', collection: 'rosters' },
        'tok'
      )
    ).toEqual({ status: 403 });
    expect(listed).toEqual([]);
  });

  it("returns a listed admin's materials with roster names stripped", async () => {
    stubFirestore({
      'users/p1/rosters': [
        doc('users/p1/rosters/r1', {
          name: { stringValue: '3rd hour' },
          students: { arrayValue: {} },
        }),
      ],
    });
    const out = await runExport(
      {
        op: 'materials',
        email: 'paul.ivers@orono.k12.mn.us',
        collection: 'rosters',
      },
      'tok'
    );
    expect(out.status).toBe(200);
    const page = (out as { body: MaterialsPage }).body;
    expect(page.prodUid).toBe('p1');
    expect(page.entries).toHaveLength(1);
    expect(Object.keys(page.entries[0].fields ?? {})).toEqual(['name']);
  });
});

describe('runExport verified class list', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubDoc(found: Record<string, unknown>): string[] {
    const read: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const path = url.split('/documents/')[1];
        read.push(path);
        const fields = found[path];
        return Promise.resolve(
          fields
            ? {
                ok: true,
                status: 200,
                json: () => Promise.resolve(doc(path, fields as never)),
              }
            : { ok: false, status: 404, text: () => Promise.resolve('') }
        );
      })
    );
    return read;
  }

  it("returns only the list fields of a listed admin's own doc", async () => {
    const read = stubDoc({
      'verified_classes/p1': {
        ids: { arrayValue: { values: [{ stringValue: 'c1' }] } },
        classlink: { arrayValue: { values: [{ stringValue: 'c1' }] } },
        classlinkAt: { integerValue: '5' },
        note: { stringValue: 'not on the list' },
      },
    });
    const out = await runExport(
      { op: 'verifiedClasses', email: 'paul.ivers@orono.k12.mn.us' },
      'tok'
    );
    expect(read).toEqual(['verified_classes/p1']);
    expect(out.status).toBe(200);
    const body = (out as { body: { fields: Record<string, unknown> } }).body;
    expect(Object.keys(body.fields).sort()).toEqual([
      'classlink',
      'classlinkAt',
      'ids',
    ]);
  });

  it('answers with no fields when prod has no list', async () => {
    stubDoc({});
    const out = await runExport(
      { op: 'verifiedClasses', email: 'paul.ivers@orono.k12.mn.us' },
      'tok'
    );
    expect(out).toEqual({ status: 200, body: { fields: null } });
  });

  it('refuses anyone outside the sync list, even an admin', async () => {
    const read = stubDoc({});
    expect(
      await runExport({ op: 'verifiedClasses', email: 'boss@x.org' }, 'tok')
    ).toEqual({ status: 403 });
    expect(read).toEqual([]);
  });
});

describe('devSyncExportV1', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  const call = async (env: string, auth?: string) => {
    process.env.GCLOUD_PROJECT = env;
    const res = {
      code: 0,
      status(c: number) {
        this.code = c;
        return this;
      },
      send: vi.fn(),
      json: vi.fn(),
    };
    const handler = devSyncExportV1 as unknown as (
      req: unknown,
      res: unknown
    ) => Promise<void>;
    await handler(
      {
        method: 'POST',
        get: () => auth,
        body: { op: 'list', path: 'admin_settings' },
      },
      res
    );
    return res.code;
  };

  it('does nothing outside the prod project', async () => {
    expect(await call('spartboard-dev', 'Bearer abc')).toBe(404);
  });

  it('refuses a caller without a dev ID token', async () => {
    verify.payload = null;
    expect(await call('spartboard', 'Bearer abc')).toBe(403);
  });
});
