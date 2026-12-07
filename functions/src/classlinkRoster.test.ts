import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Minimal harness mirroring studentIdentity.test.ts's pattern: onCall is
 * mocked to return the bare handler, secrets are stubbed with dummy values,
 * and axios is a controllable fake so ClassLink itself is never hit.
 */
const h: {
  axiosGet: ((url: string, cfg?: unknown) => Promise<unknown>) | null;
} = { axiosGet: null };

vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({ firestore: () => ({}) }));
const writeVerifiedClasses = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve()
);
vi.mock('./verifiedClassList', () => ({
  writeVerifiedClasses: (...args: unknown[]) => writeVerifiedClasses(...args),
}));

vi.mock('./secrets', () => ({
  CLASSLINK_CLIENT_ID: { value: () => 'test-client-id' },
  CLASSLINK_CLIENT_SECRET: { value: () => 'test-client-secret' },
  CLASSLINK_TENANT_URL: { value: () => 'https://tenant.example.com' },
}));

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
      this.name = 'HttpsError';
    }
  }
  return {
    // Return the bare handler so tests invoke it directly.
    onCall: (_options: unknown, handler: unknown) => handler,
    HttpsError,
  };
});

vi.mock('axios', () => ({
  default: {
    get: (url: string, cfg?: unknown) =>
      h.axiosGet
        ? h.axiosGet(url, cfg)
        : Promise.reject(new Error('no axios handler configured')),
    isAxiosError: () => false,
  },
}));

import { getClassLinkRosterV1 } from './classlinkRoster';

const callRoster = getClassLinkRosterV1 as unknown as (req: {
  auth?: { uid?: string; token: Record<string, unknown> };
  data?: unknown;
}) => Promise<{
  classes: unknown[];
  studentsByClass: Record<string, unknown[]>;
}>;

/** Assert a callable rejects with an HttpsError carrying `code`. */
async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

beforeEach(() => {
  h.axiosGet = null;
});

describe('getClassLinkRosterV1 — caller identity verification', () => {
  it('SECURITY: rejects a self-reported teacher email that is not verified', async () => {
    const promise = callRoster({
      auth: { token: { email: 'teacher@school.org', email_verified: false } },
      data: {},
    });
    await expectCode(promise, 'permission-denied');
    // The gate must fire before any ClassLink lookup is attempted.
    expect(h.axiosGet).toBeNull();
  });

  it('rejects a token with no email_verified claim at all', async () => {
    const promise = callRoster({
      auth: { token: { email: 'teacher@school.org' } },
      data: {},
    });
    await expectCode(promise, 'permission-denied');
  });

  it('allows a verified caller through to the ClassLink lookup', async () => {
    h.axiosGet = vi.fn((url: string) => {
      if (url.endsWith('/users')) {
        return Promise.resolve({
          data: { users: [{ sourcedId: 'teacher-1', role: 'teacher' }] },
        });
      }
      if (url.includes('/classes') && !url.includes('sourcedId')) {
        return Promise.resolve({ data: { classes: [] } });
      }
      return Promise.resolve({ data: { users: [] } });
    });

    const result = await callRoster({
      auth: { token: { email: 'teacher@school.org', email_verified: true } },
      data: {},
    });

    expect(result).toEqual({ classes: [], studentsByClass: {} });
    expect(h.axiosGet).toHaveBeenCalledTimes(2);
  });

  it("stores the teacher's ClassLink classes as their verified class list", async () => {
    writeVerifiedClasses.mockClear();
    h.axiosGet = vi.fn((url: string) => {
      if (url.endsWith('/users')) {
        return Promise.resolve({
          data: { users: [{ sourcedId: 'teacher-1', role: 'teacher' }] },
        });
      }
      if (url.endsWith('/users/teacher-1/classes')) {
        return Promise.resolve({
          data: { classes: [{ sourcedId: 'cl-1' }, { sourcedId: 'cl-2' }] },
        });
      }
      return Promise.resolve({ data: { users: [] } });
    });
    await callRoster({
      auth: {
        uid: 'teacher-uid',
        token: { email: 'teacher@school.org', email_verified: true },
      },
      data: {},
    });
    expect(writeVerifiedClasses).toHaveBeenCalledWith({}, 'teacher-uid', {
      classlink: null,
      test: null,
      addClasslink: ['cl-1', 'cl-2'],
    });
  });

  // A student's own Google session shares the staff domain; their record must never list classmates.
  it('SECURITY: returns nothing for a ClassLink student or role-less record', async () => {
    for (const user of [
      { sourcedId: 'kid-1', role: 'student' },
      { sourcedId: 'kid-2', roles: [{ roleType: 'primary' }] },
      { sourcedId: 'x-3' },
    ]) {
      h.axiosGet = vi.fn((url: string) =>
        url.endsWith('/users')
          ? Promise.resolve({ data: { users: [user] } })
          : Promise.reject(new Error(`unexpected ${url}`))
      );
      const result = await callRoster({
        auth: {
          token: { email: '704522@orono.k12.mn.us', email_verified: true },
        },
        data: {},
      });
      expect(result).toEqual({ classes: [], studentsByClass: {} });
      expect(h.axiosGet).toHaveBeenCalledTimes(1);
    }
  });
});

describe('getClassLinkRosterV1 — paging past ClassLink default page size', () => {
  // ClassLink returns 100 rows unless asked for more, and pages with limit/offset.
  const paged = (rows: unknown[], cfg: unknown) => {
    const params = (cfg as { params?: Record<string, string> } | undefined)
      ?.params;
    const offset = Number(params?.offset ?? 0);
    const limit = Number(params?.limit ?? 100);
    return rows.slice(offset, offset + limit);
  };
  const rows = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ sourcedId: `${prefix}-${i}` }));
  const verified = {
    uid: 'teacher-uid',
    token: { email: 'teacher@school.org', email_verified: true },
  };

  it('reads all 150 classes and all 150 students of a class', async () => {
    writeVerifiedClasses.mockClear();
    const classes = rows('cl', 150);
    const students = rows('st', 150);
    h.axiosGet = vi.fn((url: string, cfg?: unknown) => {
      if (url.endsWith('/users')) {
        return Promise.resolve({
          data: { users: [{ sourcedId: 'teacher-1', role: 'teacher' }] },
        });
      }
      if (url.endsWith('/users/teacher-1/classes')) {
        return Promise.resolve({ data: { classes: paged(classes, cfg) } });
      }
      if (url.endsWith('/classes/cl-0/students')) {
        return Promise.resolve({ data: { users: paged(students, cfg) } });
      }
      return Promise.resolve({ data: { users: [] } });
    });

    const result = await callRoster({ auth: verified, data: {} });

    expect(result.classes).toHaveLength(150);
    expect(result.studentsByClass['cl-0']).toHaveLength(150);
    expect(result.studentsByClass['cl-149']).toEqual([]);
    const added = (
      writeVerifiedClasses.mock.calls[0]?.[2] as { addClasslink: string[] }
    ).addClasslink;
    expect(added).toHaveLength(150);
  });

  it('fails rather than return a class list cut off at the page cap', async () => {
    writeVerifiedClasses.mockClear();
    const classes = rows('cl', 5000);
    h.axiosGet = vi.fn((url: string, cfg?: unknown) =>
      url.endsWith('/users')
        ? Promise.resolve({
            data: { users: [{ sourcedId: 'teacher-1', role: 'teacher' }] },
          })
        : Promise.resolve({ data: { classes: paged(classes, cfg) } })
    );

    await expectCode(callRoster({ auth: verified, data: {} }), 'internal');
    expect(writeVerifiedClasses).not.toHaveBeenCalled();
  });

  it('puts a timeout on the teacher lookup request', async () => {
    const cfgs: unknown[] = [];
    h.axiosGet = vi.fn((url: string, cfg?: unknown) => {
      if (url.endsWith('/users')) cfgs.push(cfg);
      return Promise.resolve({ data: { users: [] } });
    });
    await callRoster({ auth: verified, data: {} });
    expect((cfgs[0] as { timeout?: number }).timeout).toBeGreaterThan(0);
  });

  it('fails instead of returning empty rosters once the time budget is spent', async () => {
    const now = vi.spyOn(Date, 'now');
    let t = 1_000_000;
    now.mockImplementation(() => t);
    h.axiosGet = vi.fn((url: string, cfg?: unknown) => {
      if (url.endsWith('/users')) {
        return Promise.resolve({
          data: { users: [{ sourcedId: 'teacher-1', role: 'teacher' }] },
        });
      }
      if (url.endsWith('/users/teacher-1/classes')) {
        t += 100_000;
        return Promise.resolve({
          data: { classes: paged(rows('cl', 3), cfg) },
        });
      }
      return Promise.resolve({ data: { users: [] } });
    });
    try {
      await expectCode(callRoster({ auth: verified, data: {} }), 'internal');
    } finally {
      now.mockRestore();
    }
  });
});
