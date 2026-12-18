/* eslint-disable @typescript-eslint/unbound-method */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios, { type AxiosRequestConfig } from 'axios';

interface MockDocInput {
  id: string;
  data: Record<string, unknown>;
  /** Optional: populates ref.parent.parent.id for dashboard snapshots */
  ownerUid?: string;
  /** Optional: when true, simulates an anonymous auth user (no email, no providers) */
  anonymous?: boolean;
  /**
   * Optional: when true, the member doc exists (so the user counts toward
   * totals/domain/building buckets) but carries no `uid` — mirrors a user
   * who was invited but has never signed in. Engagement (monthly/daily,
   * lastSignInMs, lastEditMs) is forced to zero for these members.
   */
  invited?: boolean;
  /**
   * Optional: when true, simulates a signed-in Firebase Auth user who is NOT
   * a member of the requested org. Their auth account exists (so listUsers /
   * getUsers still returns them) and their dashboards/AI usage still live
   * under their uid, but the member doc at
   * `/organizations/{orgId}/members/{email}` does NOT exist, so they must
   * be excluded from every analytics metric.
   */
  nonMember?: boolean;
}

const mockFirestoreState = {
  admins: new Set<string>(),
  // Operator-org member emails whose status is deactivated.
  deactivatedMembers: new Set<string>(),
  users: [] as MockDocInput[],
  dashboards: [] as MockDocInput[],
  aiUsage: [] as MockDocInput[],
  // Map of path → doc data for `db.doc(path).get()` mocks. Used by the
  // adminAnalytics snapshot read tests (path:
  // `organizations/{orgId}/analytics/snapshot`) and any future test that
  // needs a deterministic doc fetch. Unset paths return `{ exists: false }`
  // via the default `mockFirestore.doc` fallback.
  docs: new Map<string, Record<string, unknown>>(),
  // Org records for the scheduled `recomputeAdminAnalytics` job. Each entry
  // is treated as a doc under `/organizations/{id}` with the given `status`.
  // The scheduler iterates this collection and only recomputes for orgs
  // with status in {active, trial}.
  organizations: [] as { id: string; status: string }[],
  // `organizations/{orgId}/analytics_days/{date}` docs keyed by full path.
  activityDays: new Map<string, Record<string, unknown>>(),
  // `student_sections` docs for the active-student counts and history.
  studentSections: [] as { id: string; orgId: string; updatedAt: number }[],
  // Quiz `responses` docs: [sessionsCollection, studentUid, joinedAt].
  studentResponses: [] as [string, string, number][],
  // Verified `organizations/{orgId}/domains` docs: [orgId, '@domain'].
  verifiedDomains: [] as [string, string][],
};

const toDocSnapshot = (doc: MockDocInput) => ({
  id: doc.id,
  exists: true,
  data: () => doc.data,
  ref: {
    parent: {
      parent: doc.ownerUid != null ? { id: doc.ownerUid } : null,
    },
  },
});

const toAsyncStream = (docs: MockDocInput[]) => ({
  async *[Symbol.asyncIterator]() {
    for (const doc of docs) {
      await Promise.resolve();
      yield toDocSnapshot(doc);
    }
  },
});

interface MockDocRef {
  path: string;
}

// Hoisted so cache tests can assert exact call counts across multiple
// invocations within a single test. Without this every `collection('admins')`
// call would build a fresh `vi.fn` and the count would always reset.
const adminDocGet = vi.fn((id: string) =>
  Promise.resolve({
    exists: mockFirestoreState.admins.has(id),
    get: () => undefined,
  })
);

// Hoisted for the same reason — the `gemini-functions` config read is the
// other target of the `generateWithAI` cache and needs a stable mock.
const geminiConfigDocGet = vi.fn(() =>
  Promise.resolve({
    exists: false,
    data: () => undefined as Record<string, unknown> | undefined,
  })
);

// Hoisted for the same reason — the `video-activity-audio-transcription`
// permission doc read is the target of `transcribeVideoWithGemini`'s
// accessLevel gate and needs a stable, independently resettable mock.
const audioTranscriptionPermDocGet = vi.fn(() =>
  Promise.resolve({
    exists: false,
    data: () => undefined as Record<string, unknown> | undefined,
  })
);

// Hoisted mock for `@google/genai`'s `Models.generateContent`. Any handler
// that reaches the actual Gemini call (e.g. an admin caller who clears every
// permission gate) must hit this stub, never the real network — a unit test
// must never depend on live network reachability to pass. Defaults to a fast
// rejection; tests that need a specific response call `mockResolvedValueOnce`.
const generateContentMock = vi.fn(() =>
  Promise.reject(new Error('generateContentMock: no response configured'))
);

// Storage bucket mocks.
const storageFileGetMetadata = vi.fn(() =>
  Promise.resolve([{ size: '0', contentType: 'image/jpeg' }])
);
const storageFileDownload = vi.fn(() => Promise.resolve([Buffer.from('test')]));
const storageFileDelete = vi.fn(() => Promise.resolve());
const mockStorageBucket = {
  file: vi.fn(() => ({
    getMetadata: storageFileGetMetadata,
    download: storageFileDownload,
    delete: storageFileDelete,
  })),
};

// Leaf doc for `activity_wall_sessions/{id}/submissions/{id}`.
const submissionRefGet = vi.fn(() =>
  Promise.resolve({
    exists: true,
    data: () => ({ storagePath: 'activity-wall/test.jpg' }),
  })
);
const submissionRefSet = vi.fn(() => Promise.resolve());
const submissionDoc = {
  get: submissionRefGet,
  set: submissionRefSet,
};

// Shared transaction mocks; tests override `transactionGet` per case.
const transactionGet = vi.fn(() =>
  Promise.resolve({
    exists: true,
    data: () => ({ storagePath: 'activity-wall/test.jpg' }),
  })
);
const transactionSet = vi.fn();
const mockTransaction = { get: transactionGet, set: transactionSet };
const runTransactionMock = vi.fn(
  (callback: (tx: typeof mockTransaction) => unknown) =>
    Promise.resolve(callback(mockTransaction))
);

const mockFirestore = {
  doc: vi.fn((path: string) => ({
    path,
    get: vi.fn(() => {
      const stashed = mockFirestoreState.docs.get(path);
      if (stashed) {
        return Promise.resolve({ exists: true, data: () => stashed });
      }
      return Promise.resolve({ exists: false });
    }),
    set: vi.fn((data: Record<string, unknown>) => {
      mockFirestoreState.docs.set(path, data);
      return Promise.resolve();
    }),
  })),
  batch: vi.fn(() => {
    const pending: [string, Record<string, unknown>][] = [];
    return {
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        pending.push([ref.path, data]);
      },
      commit: () => {
        for (const [path, data] of pending) {
          mockFirestoreState.activityDays.set(path, data);
        }
        return Promise.resolve();
      },
    };
  }),
  getAll: vi.fn((...refs: MockDocRef[]) => {
    return Promise.resolve(
      refs.map(() => ({ exists: false, data: () => ({}) }))
    );
  }),
  collection: vi.fn((name: string) => {
    if (name === 'admins') {
      return {
        doc: (id: string) => ({
          get: () => adminDocGet(id),
        }),
      };
    }

    if (name === 'global_permissions') {
      return {
        doc: (id: string) => ({
          get: () => {
            if (id === 'gemini-functions') return geminiConfigDocGet();
            if (id === 'video-activity-audio-transcription')
              return audioTranscriptionPermDocGet();
            const saved = mockFirestoreState.docs.get(
              `global_permissions/${id}`
            );
            return Promise.resolve(
              saved ? { exists: true, data: () => saved } : { exists: false }
            );
          },
        }),
      };
    }

    if (name === 'activity_wall_sessions') {
      return {
        doc: () => ({
          get: () => Promise.resolve({ exists: true, data: () => ({}) }),
          collection: () => ({
            doc: () => submissionDoc,
          }),
        }),
      };
    }

    if (name.startsWith('organizations/') && name.endsWith('/domains')) {
      const orgId = name.split('/')[1];
      return {
        where: () => ({
          get: () =>
            Promise.resolve({
              docs: mockFirestoreState.verifiedDomains
                .filter(([org]) => org === orgId)
                .map(([, domain]) => ({
                  get: (f: string) => (f === 'domain' ? domain : undefined),
                })),
            }),
        }),
      };
    }

    // Members collection for org-scoped analytics. Each `mockFirestoreState.users`
    // entry represents a member of the org with `id` as their uid, `email` as
    // their member email, and `buildings` as their admin-assigned buildingIds.
    if (name.startsWith('organizations/') && name.endsWith('/members')) {
      return {
        doc: (id: string) => ({
          get: () =>
            Promise.resolve(
              mockFirestoreState.deactivatedMembers.has(id)
                ? { exists: true, get: () => 'deactivated' }
                : { exists: false, get: () => undefined }
            ),
        }),
        get: vi.fn(() =>
          Promise.resolve({
            docs: mockFirestoreState.users
              .filter((u) => !u.anonymous && !u.nonMember)
              .map((u) => ({
                id: (u.data.email as string | undefined) ?? u.id,
                data: () => ({
                  email: u.data.email,
                  // Invited-but-never-signed-in members have no uid on the
                  // member doc. Production treats a non-string `uid` as null
                  // and skips engagement for them.
                  uid: u.invited || u.data.unlinked ? null : u.id,
                  buildingIds: u.data.buildings ?? [],
                  lastActive: u.data.memberLastActive,
                }),
              })),
          })
        ),
      };
    }

    if (name === 'users') {
      return {
        select: vi.fn(() => ({
          stream: vi.fn(() => toAsyncStream(mockFirestoreState.users)),
        })),
        where: vi.fn(
          (
            _field: string,
            _operator: string,
            ids: string[] | readonly string[]
          ) => ({
            select: vi.fn(() => ({
              get: vi.fn(() => {
                const idSet = new Set(ids);
                const matchedDocs = mockFirestoreState.users
                  .filter((doc) => idSet.has(doc.id))
                  .map((doc) =>
                    toDocSnapshot(
                      doc.data.profileEmail
                        ? {
                            ...doc,
                            data: { ...doc.data, email: doc.data.profileEmail },
                          }
                        : doc
                    )
                  );
                return Promise.resolve({ docs: matchedDocs });
              }),
            })),
          })
        ),
      };
    }

    if (name === 'student_sections') {
      return {
        where: (_f: string, _op: string, orgId: string) => ({
          select: () => ({
            get: () =>
              Promise.resolve({
                docs: mockFirestoreState.studentSections
                  .filter((d) => d.orgId === orgId)
                  .map((d) => ({
                    id: d.id,
                    get: (field: string) =>
                      field === 'updatedAt' ? d.updatedAt : undefined,
                  })),
              }),
          }),
        }),
      };
    }

    if (
      name.endsWith('/analytics_days') ||
      name.endsWith('/analytics_student_days')
    ) {
      return {
        doc: (id: string) => ({ id, path: `${name}/${id}` }),
        get: vi.fn(() =>
          Promise.resolve({
            docs: [...mockFirestoreState.activityDays.entries()]
              .filter(([path]) => path.startsWith(`${name}/`))
              .map(([path, data]) => ({
                id: path.slice(name.length + 1),
                data: () => data,
              })),
          })
        ),
      };
    }

    if (name === 'ai_usage') {
      return {
        doc: (id: string) => ({ id, path: `ai_usage/${id}` }),
        select: vi.fn(() => ({
          stream: vi.fn(() => toAsyncStream(mockFirestoreState.aiUsage)),
        })),
      };
    }

    // Top-level `organizations` collection — used by the scheduled
    // `recomputeAdminAnalytics` job to iterate every non-archived org.
    if (name === 'organizations') {
      return {
        get: vi.fn(() =>
          Promise.resolve({
            docs: mockFirestoreState.organizations.map((o) => ({
              id: o.id,
              data: () => ({ status: o.status }),
            })),
          })
        ),
      };
    }

    return {
      select: vi.fn(() => ({
        stream: vi.fn(() => toAsyncStream([])),
      })),
    };
  }),
  collectionGroup: vi.fn((name: string) => {
    // Only analytics tests seed domains; other suites keep the default stub.
    if (name === 'domains' && mockFirestoreState.verifiedDomains.length > 0) {
      return {
        where: (_f: string, _op: string, domain: string) => ({
          where: () => ({
            get: () =>
              Promise.resolve({
                docs: mockFirestoreState.verifiedDomains
                  .filter(([, d]) => d === domain)
                  .map(([org]) => ({
                    ref: {
                      path: `organizations/${org}/domains/d`,
                      parent: { parent: { id: org } },
                    },
                  })),
              }),
          }),
        }),
      };
    }

    if (name === 'dashboards') {
      return {
        select: vi.fn(() => ({
          stream: vi.fn(() => toAsyncStream(mockFirestoreState.dashboards)),
        })),
      };
    }

    if (name === 'responses' || name === 'submissions') {
      return {
        where: (_f: string, _op: string, ids: string[]) => ({
          where: () => ({
            select: () => ({
              get: () =>
                Promise.resolve({
                  docs: mockFirestoreState.studentResponses
                    .filter(
                      ([, uid]) => name === 'responses' && ids.includes(uid)
                    )
                    .map(([sessions, uid, at]) => ({
                      ref: { parent: { parent: { parent: { id: sessions } } } },
                      get: (field: string) =>
                        field === 'studentUid'
                          ? uid
                          : field === 'joinedAt'
                            ? at
                            : null,
                    })),
                }),
            }),
          }),
        }),
      };
    }

    return {
      select: vi.fn(() => ({
        stream: vi.fn(() => toAsyncStream([])),
      })),
    };
  }),
  runTransaction: runTransactionMock,
};

// Mock firebase-admin
vi.mock('./firebaseAdmin', () => {
  const firestoreFn = vi.fn(() => mockFirestore);
  Object.assign(firestoreFn, {
    FieldPath: {
      documentId: vi.fn(() => '__name__'),
    },
    // Sentinels — we don't assert their payload values, but the code
    // under test references them so they must exist.
    FieldValue: {
      delete: vi.fn(() => '__FV_DELETE__'),
      serverTimestamp: vi.fn(() => '__FV_SERVER_TIMESTAMP__'),
    },
  });

  const apps: unknown[] = [];
  return {
    apps,
    initializeApp: vi.fn(() => {
      if (apps.length === 0) apps.push({ name: '[DEFAULT]' });
    }),
    firestore: firestoreFn,
    storage: vi.fn(() => ({
      bucket: vi.fn(() => mockStorageBucket),
    })),
    auth: vi.fn(() => ({
      verifyIdToken: vi
        .fn()
        .mockResolvedValue({ email: 'admin@school.org', email_verified: true }),
      listUsers: vi.fn().mockImplementation(() => {
        const users = mockFirestoreState.users.map((u) => ({
          uid: u.id,
          email: u.anonymous ? undefined : (u.data.email as string),
          metadata: {
            lastSignInTime: u.data.lastLogin
              ? new Date(u.data.lastLogin as number).toISOString()
              : undefined,
          },
          providerData: u.anonymous ? [] : [{ providerId: 'google.com' }],
        }));
        return Promise.resolve({ users, pageToken: undefined });
      }),
      getUsers: vi
        .fn()
        .mockImplementation((ids: { uid?: string; email?: string }[]) => {
          const uidSet = new Set(ids.map((i) => i.uid).filter(Boolean));
          const emailSet = new Set(
            ids.map((i) => i.email?.toLowerCase()).filter(Boolean)
          );
          // Invited members have no Auth account, so email lookups miss them.
          const users = mockFirestoreState.users
            .filter(
              (u) =>
                uidSet.has(u.id) ||
                (!u.invited &&
                  emailSet.has((u.data.email as string)?.toLowerCase()))
            )
            .map((u) => ({
              uid: u.id,
              email: u.anonymous ? undefined : (u.data.email as string),
              metadata: {
                lastSignInTime: u.data.lastLogin
                  ? new Date(u.data.lastLogin as number).toISOString()
                  : undefined,
                lastRefreshTime: u.data.lastRefresh
                  ? new Date(u.data.lastRefresh as number).toISOString()
                  : undefined,
              },
            }));
          return Promise.resolve({ users });
        }),
    })),
  };
});

// Mock firebase-functions/v2/https
// onCall returns a wrapper that accepts the legacy v1 (data, context)
// invocation pattern used by the existing tests and translates it into the
// v2 { data, auth } request shape that the real handlers now expect.
vi.mock('firebase-functions/v2/https', () => ({
  onCall: <T>(
    _options: unknown,
    handler: (request: {
      data: T;
      auth?: { token: { email: string }; uid: string };
    }) => Promise<unknown>
  ) => {
    return (
      data: T,
      context?: { auth?: { token: { email: string }; uid: string } }
    ) => handler({ data, auth: context?.auth });
  },
  onRequest: <Req, Res>(
    _options: unknown,
    handler: (req: Req, res: Res) => unknown
  ) => handler,
  HttpsError: class extends Error {
    constructor(code: string, message: string) {
      super(message);
      this.name = code;
    }
  },
}));

// Mock firebase-functions/v2 (setGlobalOptions)
vi.mock('firebase-functions/v2', () => ({
  setGlobalOptions: vi.fn(),
}));

// Mock firebase-functions/v2/scheduler — `onSchedule` returns the handler
// directly so tests can invoke the recompute job by calling
// `recomputeAdminAnalytics()` like a plain async function.
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_options: unknown, handler: () => Promise<void>) => handler,
}));

vi.mock('firebase-functions/v2/storage', () => ({
  onObjectFinalized: (_options: unknown, handler: unknown) => handler,
}));

// Mock firebase-functions/params (defineSecret)
vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({
    value: () => process.env[name] ?? `mock-${name}`,
    name,
  }),
}));

// The teacher gate has its own tests (aiCallerGate.test.ts); these suites test what runs after it.
vi.mock('./aiCallerGate', () => ({
  assertAiTeacherCaller: vi.fn(() => Promise.resolve()),
  isAiTeacherCaller: vi.fn(() => Promise.resolve(true)),
}));

// Mock axios
vi.mock('axios');
vi.mock('dns', () => {
  const lookup = () =>
    Promise.resolve([{ address: '93.184.216.34', family: 4 }]);
  return { default: { promises: { lookup } }, promises: { lookup } };
});

// Stub GoogleGenAI so tests don't make live Vertex AI calls under network/CPU contention.
vi.mock('@google/genai', async (importOriginal) => {
  // Keep every real export (e.g. the `Type` enum used at runtime to build
  // response schemas) — only the network-calling `GoogleGenAI` class itself
  // needs to be replaced.
  const actual = await importOriginal<typeof import('@google/genai')>();
  return {
    ...actual,
    // `GoogleGenAI` is invoked with `new` in aiGeneration.ts — the mock
    // implementation must be an ordinary function (not an arrow function),
    // since arrow functions have no [[Construct]] and throw "is not a
    // constructor" when called via `new`.
    GoogleGenAI: vi.fn().mockImplementation(function GoogleGenAIMock() {
      return { models: { generateContent: generateContentMock } };
    }),
  };
});

// Import the function under test
import {
  fetchExternalProxy,
  checkUrlCompatibility,
  adminAnalytics,
  getPseudonymsForAssignmentV1,
  generateWithAI,
  generateVideoActivity,
  transcribeVideoWithGemini,
  generateGuidedLearning,
  draftGuidedLearningStepTextV1,
  __getCachedAdminStatus,
  __getGeminiModelConfig,
  __resetGenerateWithAICaches,
  __resolveCallerIsAdmin,
  __isVerifiedBetaMember,
} from './index';
import * as barrel from './index';
import * as admin from './firebaseAdmin';
import { computeAnalyticsForOrg } from './adminAnalyticsCompute';
import {
  SNAPSHOT_SCHEMA_VERSION,
  recomputeAdminAnalytics,
  type AnalyticsSnapshotDoc,
} from './adminAnalyticsSnapshot';

describe('fetchExternalProxy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    mockFirestoreState.users = [];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [];
  });

  it('should throw unauthenticated error if no auth context', async () => {
    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(
      handler({ url: 'https://api.openweathermap.org/data/2.5/weather' }, {})
    ).rejects.toThrow('The function must be called while authenticated.');
  });

  it('should throw invalid-argument for invalid host', async () => {
    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(
      handler({ url: 'https://example.com/weather' }, { auth: { uid: '123' } })
    ).rejects.toThrow(
      'Invalid proxy URL. Only https://api.openweathermap.org, https://owc.enterprise.earthnetworks.com, and https://orono.api.nutrislice.com are allowed.'
    );
  });

  it('should throw invalid-argument for invalid protocol', async () => {
    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(
      handler(
        { url: 'http://api.openweathermap.org/data' },
        { auth: { uid: '123' } }
      )
    ).rejects.toThrow(
      'Invalid proxy URL. Only https://api.openweathermap.org, https://owc.enterprise.earthnetworks.com, and https://orono.api.nutrislice.com are allowed.'
    );
  });

  it('should return data successfully for valid openweathermap url', async () => {
    const mockGet = vi.mocked(axios.get);
    mockGet.mockResolvedValue({ data: { temp: 72 } });

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ temp: number }>;
    const result = await handler(
      { url: 'https://api.openweathermap.org/data/2.5/weather?q=London' },
      { auth: { uid: '123' } }
    );

    expect(mockGet).toHaveBeenCalledWith(
      'https://api.openweathermap.org/data/2.5/weather?q=London',
      expect.any(Object)
    );
    expect(result).toEqual({ temp: 72 });
  });

  it('should return data successfully for valid earthnetworks url', async () => {
    const mockGet = vi.mocked(axios.get);
    mockGet.mockResolvedValue({ data: { o: { t: 72, ic: 0 } } });

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ o: { t: number; ic: number } }>;
    const result = await handler(
      {
        url: 'https://owc.enterprise.earthnetworks.com/Data/GetData.ashx?si=BLLST',
      },
      { auth: { uid: '123' } }
    );

    expect(mockGet).toHaveBeenCalledWith(
      'https://owc.enterprise.earthnetworks.com/Data/GetData.ashx?si=BLLST',
      expect.any(Object)
    );
    expect(result).toEqual({ o: { t: 72, ic: 0 } });
  });

  it('should throw internal error if axios throws', async () => {
    const mockGet = vi.mocked(axios.get);
    mockGet.mockRejectedValue(new Error('Network error'));

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(
      handler(
        { url: 'https://api.openweathermap.org/data/2.5/weather?q=London' },
        { auth: { uid: '123' } }
      )
    ).rejects.toThrow('Network error');
  });

  it('passes a 1 MB response-size cap to axios', async () => {
    const mockGet = vi.mocked(axios.get);
    mockGet.mockResolvedValue({ data: {} });

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await handler(
      { url: 'https://api.openweathermap.org/data/2.5/weather?q=London' },
      { auth: { uid: '123' } }
    );

    expect(mockGet).toHaveBeenCalledWith(
      'https://api.openweathermap.org/data/2.5/weather?q=London',
      expect.objectContaining({
        maxContentLength: 1_048_576,
        maxBodyLength: 1_048_576,
      })
    );
  });

  it('disables axios redirects so the allowlist stays load-bearing under 3xx', async () => {
    // SSRF guard: the allowlist check only validates the initial URL.
    // If axios followed redirects, an allowlisted host could 302 to an
    // arbitrary off-allowlist host and the proxy would happily fetch it.
    const mockGet = vi.mocked(axios.get);
    mockGet.mockResolvedValue({ data: {} });

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await handler(
      { url: 'https://api.openweathermap.org/data/2.5/weather?q=London' },
      { auth: { uid: '123' } }
    );

    expect(mockGet).toHaveBeenCalledWith(
      'https://api.openweathermap.org/data/2.5/weather?q=London',
      expect.objectContaining({ maxRedirects: 0 })
    );
  });

  it('sends a browser User-Agent so Nutrislice does not refuse the request', async () => {
    const mockGet = vi.mocked(axios.get);
    mockGet.mockResolvedValue({ data: {} });

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    const url =
      'https://orono.api.nutrislice.com/menu/api/weeks/school/schumann-elementary/menu-type/lunch/2026/10/02/';
    await handler({ url }, { auth: { uid: '123' } });

    const config = mockGet.mock.calls[0]?.[1];
    expect(mockGet.mock.calls[0]?.[0]).toBe(url);
    expect(config?.headers?.['User-Agent']).toMatch(/^Mozilla\/5\.0 /);
  });

  it('translates an axios maxContentLength error into a resource-exhausted HttpsError', async () => {
    const mockGet = vi.mocked(axios.get);
    // Axios's actual message format when the limit is exceeded. `vi.mock('axios')`
    // auto-mocks `isAxiosError` to a fn that returns undefined; force it to
    // return true so the size-limit branch is reached.
    vi.mocked(axios.isAxiosError).mockReturnValueOnce(true);
    mockGet.mockRejectedValue(
      new Error('maxContentLength size of 1048576 exceeded')
    );

    const handler = fetchExternalProxy as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(
      handler(
        { url: 'https://api.openweathermap.org/data/2.5/weather?q=London' },
        { auth: { uid: '123' } }
      )
    ).rejects.toThrow(/exceeded the .* KB proxy limit/);
  });
});

describe('checkUrlCompatibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    mockFirestoreState.users = [];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [];
  });

  it('should throw unauthenticated error if no auth context', async () => {
    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(handler({ url: 'https://example.com' }, {})).rejects.toThrow(
      'The function must be called while authenticated.'
    );
  });

  it('should return isEmbeddable false for x-frame-options deny', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({
      headers: {
        'x-frame-options': 'DENY',
      },
    });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ isEmbeddable: boolean; reason: string }>;
    const result = await handler(
      { url: 'https://example.com' },
      { auth: { uid: '123' } }
    );

    expect(result.isEmbeddable).toBe(false);
    expect(result.reason).toContain('X-Frame-Options: DENY');
  });

  it('should return isEmbeddable false for x-frame-options sameorigin', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({
      headers: {
        'x-frame-options': 'SAMEORIGIN',
      },
    });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ isEmbeddable: boolean; reason: string }>;
    const result = await handler(
      { url: 'https://example.com' },
      { auth: { uid: '123' } }
    );

    expect(result.isEmbeddable).toBe(false);
    expect(result.reason).toContain('X-Frame-Options: SAMEORIGIN');
  });

  it('should return isEmbeddable false for strict content-security-policy', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({
      headers: {
        'content-security-policy':
          "default-src 'self'; frame-ancestors 'none';",
      },
    });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ isEmbeddable: boolean; reason: string }>;
    const result = await handler(
      { url: 'https://example.com' },
      { auth: { uid: '123' } }
    );

    expect(result.isEmbeddable).toBe(false);
    expect(result.reason).toContain(
      'strict Content Security Policy (frame-ancestors)'
    );
  });

  it('should return isEmbeddable true if no restrictive headers are present', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({
      headers: {},
    });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ isEmbeddable: boolean; reason: string }>;
    const result = await handler(
      { url: 'https://example.com' },
      { auth: { uid: '123' } }
    );

    expect(result.isEmbeddable).toBe(true);
    expect(result.reason).toBe('');
  });

  it('should return isEmbeddable false and uncertain true if axios throws', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockRejectedValue(new Error('Network error on head request'));

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<{ isEmbeddable: boolean; uncertain: boolean; error: string }>;
    const result = await handler(
      { url: 'https://example.com' },
      { auth: { uid: '123' } }
    );

    expect(result.isEmbeddable).toBe(false);
    expect(result.uncertain).toBe(true);
    expect(result.error).toContain('Network error on head request');
  });

  // Regression: IPv6 loopback and private-range addresses were not covered
  // by the IPv4-only blocklist patterns, letting a user submit
  // `https://[::1]/...` to probe internal services (SSRF). The fix adds
  // IPv6 patterns to the blocklist so these throw `invalid-argument` before
  // `axios.head` is ever called.
  it('blocks IPv6 loopback [::1] to prevent SSRF', async () => {
    const mockHead = vi.mocked(axios.head);
    // Should never reach axios — the guard must throw first.
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;

    await expect(
      handler({ url: 'https://[::1]/internal' }, { auth: { uid: '123' } })
    ).rejects.toThrow(/private or reserved/i);
    expect(mockHead).not.toHaveBeenCalled();
  });

  it('blocks IPv4-mapped IPv6 address [::ffff:127.0.0.1] to prevent SSRF', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;

    await expect(
      handler(
        { url: 'https://[::ffff:127.0.0.1]/internal' },
        { auth: { uid: '123' } }
      )
    ).rejects.toThrow(/private or reserved/i);
    expect(mockHead).not.toHaveBeenCalled();
  });

  it('blocks IPv4-compatible IPv6 address [::127.0.0.1] to prevent SSRF', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;

    await expect(
      handler(
        { url: 'https://[::127.0.0.1]/internal' },
        { auth: { uid: '123' } }
      )
    ).rejects.toThrow(/private or reserved/i);
    expect(mockHead).not.toHaveBeenCalled();
  });

  it('blocks ULA IPv6 range [fc00::1] to prevent SSRF', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;

    await expect(
      handler({ url: 'https://[fc00::1]/internal' }, { auth: { uid: '123' } })
    ).rejects.toThrow(/private or reserved/i);
    expect(mockHead).not.toHaveBeenCalled();
  });

  it('blocks link-local IPv6 range [fe80::1] to prevent SSRF', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;

    await expect(
      handler({ url: 'https://[fe80::1]/internal' }, { auth: { uid: '123' } })
    ).rejects.toThrow(/private or reserved/i);
    expect(mockHead).not.toHaveBeenCalled();
  });

  it('blocks deprecated site-local IPv6 range [fec0::1] to prevent SSRF', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;

    await expect(
      handler({ url: 'https://[fec0::1]/internal' }, { auth: { uid: '123' } })
    ).rejects.toThrow(/private or reserved/i);
    expect(mockHead).not.toHaveBeenCalled();
  });

  it.each([
    'https://100.64.0.1/',
    'https://198.18.0.1/',
    'https://224.0.0.1/',
    'https://[64:ff9b::7f00:1]/',
    'https://[2002:7f00:1::]/',
  ])('blocks reserved literal IP %s', async (url) => {
    const mockHead = vi.mocked(axios.head);
    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await expect(handler({ url }, { auth: { uid: '123' } })).rejects.toThrow(
      /private or reserved/i
    );
    expect(mockHead).not.toHaveBeenCalled();
  });

  // Regression: checkUrlCompatibility called axios.head() without maxRedirects:0,
  // so a public URL that 302-redirected to a private/internal IP (e.g. the GCP
  // metadata endpoint at 169.254.169.254) would bypass the blocklist entirely —
  // the same SSRF redirect bypass that was already fixed in fetchExternalProxy.
  it('disables axios redirects so the SSRF blocklist stays load-bearing under 3xx', async () => {
    const mockHead = vi.mocked(axios.head);
    mockHead.mockResolvedValue({ headers: {} });

    const handler = checkUrlCompatibility as unknown as (
      req: unknown,
      context: unknown
    ) => Promise<unknown>;
    await handler(
      { url: 'https://example.com/embed-test' },
      { auth: { uid: '123' } }
    );

    expect(mockHead).toHaveBeenCalledWith(
      'https://example.com/embed-test',
      expect.objectContaining({ maxRedirects: 0 })
    );
  });
});

describe('adminAnalytics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.verifiedDomains = [['orono', '@district.org']];
    mockFirestoreState.admins = new Set<string>(['admin@school.org']);
    mockFirestoreState.users = [];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [];
    mockFirestoreState.docs = new Map();
  });

  it('aggregates users by domain and building, including no-building users', async () => {
    const now = Date.now();
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher1@district.org',
          lastLogin: now - 2 * 60 * 60 * 1000,
          buildings: ['north', 'south'],
        },
      },
      {
        id: 'uid2',
        data: {
          email: 'teacher2@district.org',
          lastLogin: now - 10 * 24 * 60 * 60 * 1000,
          buildings: [],
        },
      },
      {
        id: 'uid3',
        data: {
          email: 'teacher3@other.org',
          lastLogin: now - 45 * 24 * 60 * 60 * 1000,
          buildings: ['north'],
        },
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'dash1',
        ownerUid: 'uid1',
        data: { updatedAt: now - 1 * 60 * 60 * 1000, widgets: [] },
      },
      {
        id: 'dash2',
        ownerUid: 'uid2',
        data: { updatedAt: now - 10 * 24 * 60 * 60 * 1000, widgets: [] },
      },
    ];

    mockFirestoreState.aiUsage = [
      { id: 'uid1_2026-03-30', data: { count: 10 } },
      { id: 'uid_missing_2026-03-30', data: { count: 7 } },
      { id: 'uid2_smart-poll_2026-03-30', data: { count: 99 } },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    expect(capturedData.users.total).toBe(3);
    expect(capturedData.users.monthly).toBe(2);
    expect(capturedData.users.daily).toBe(1);
    expect(capturedData.users.domains['district.org']).toEqual({
      total: 2,
      monthly: 2,
      weekly: 1,
      daily: 1,
    });
    expect(capturedData.users.buildings.north).toEqual({
      total: 2,
      monthly: 1,
      weekly: 1,
      daily: 1,
    });
    expect(capturedData.users.buildings.none).toEqual({
      total: 1,
      monthly: 1,
      weekly: 0,
      daily: 0,
    });
    expect(capturedData.users.domainBuilding['district.org'].none).toEqual({
      total: 1,
      monthly: 1,
      weekly: 0,
      daily: 0,
    });
    expect(capturedData.api.totalCalls).toBe(10);
  });

  it('counts blooms-ai usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: blooms-ai was missing from GEMINI_SPECIFIC_FEATURES in
    // adminAnalyticsCompute.ts. A doc like `uid1_blooms-ai_2026-06-02` was
    // treated as an "overall" doc with uid = `uid1_blooms-ai`, which never
    // matched any org member, so the call was silently dropped from totalCalls
    // and byFeature['blooms-ai'] was never populated.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-02', data: { count: 5 } },
      // Per-feature blooms-ai doc — should count toward byFeature['blooms-ai']
      // but NOT toward totalCalls (to avoid double-counting)
      { id: 'uid1_blooms-ai_2026-06-02', data: { count: 3 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(5);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['blooms-ai']).toBe(3);
  });

  it('splits read-aloud scans out of ocr usage docs', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      { id: 'uid1_2026-06-02', data: { count: 6 } },
      { id: 'uid1_ocr_2026-06-02', data: { count: 5, readAloudCount: 2 } },
      { id: 'uid1_ocr_2026-06-01', data: { count: 1 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.api.totalCalls).toBe(6);
    expect(result.api.byFeature['ocr']).toBe(4);
    expect(result.api.byFeature['ocr-read-aloud']).toBe(2);
  });

  it('counts video-activity-recommend usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: video-activity-recommend was missing from
    // GEMINI_SPECIFIC_FEATURES in adminAnalyticsCompute.ts AND had no
    // specificFeatureId assignment in generateWithAI. A doc like
    // `uid1_video-activity-recommend_2026-06-04` was treated as an "overall"
    // doc with uid = `uid1_video-activity-recommend`, which never matched any
    // org member, so the call was silently dropped from totalCalls and
    // byFeature['video-activity-recommend'] was never populated.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-04', data: { count: 7 } },
      // Per-feature video-activity-recommend doc — should count toward
      // byFeature['video-activity-recommend'] but NOT toward totalCalls
      { id: 'uid1_video-activity-recommend_2026-06-04', data: { count: 4 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(7);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['video-activity-recommend']).toBe(4);
  });

  it('counts dashboard-layout usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: dashboard-layout was missing from GEMINI_SPECIFIC_FEATURES
    // in adminAnalyticsCompute.ts AND had no specificFeatureId assignment in
    // generateWithAI. A doc like `uid1_dashboard-layout_2026-06-05` was treated
    // as an "overall" doc with uid = `uid1_dashboard-layout`, which never
    // matched any org member, so the call was silently dropped from totalCalls
    // and byFeature['dashboard-layout'] was never populated.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-05', data: { count: 6 } },
      // Per-feature dashboard-layout doc — should count toward
      // byFeature['dashboard-layout'] but NOT toward totalCalls
      { id: 'uid1_dashboard-layout_2026-06-05', data: { count: 2 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(6);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['dashboard-layout']).toBe(2);
  });

  it('counts instructional-routine usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: instructional-routine was missing from
    // GEMINI_SPECIFIC_FEATURES in adminAnalyticsCompute.ts AND had no
    // specificFeatureId assignment in generateWithAI. A doc like
    // `uid1_instructional-routine_2026-06-05` was treated as an "overall" doc
    // with uid = `uid1_instructional-routine`, which never matched any org
    // member, so the call was silently dropped from totalCalls and
    // byFeature['instructional-routine'] was never populated.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-05', data: { count: 4 } },
      // Per-feature instructional-routine doc — should count toward
      // byFeature['instructional-routine'] but NOT toward totalCalls
      { id: 'uid1_instructional-routine_2026-06-05', data: { count: 3 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(4);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['instructional-routine']).toBe(3);
  });

  it('counts widget-builder usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: widget-builder was missing from GEMINI_SPECIFIC_FEATURES
    // in adminAnalyticsCompute.ts AND had no specificFeatureId assignment in
    // generateWithAI. A doc like `uid1_widget-builder_2026-06-07` was treated
    // as an "overall" doc with uid = `uid1_widget-builder`, which never
    // matched any org member, so the call was silently dropped from totalCalls
    // and byFeature['widget-builder'] was never populated.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-07', data: { count: 8 } },
      // Per-feature widget-builder doc — should count toward
      // byFeature['widget-builder'] but NOT toward totalCalls
      { id: 'uid1_widget-builder_2026-06-07', data: { count: 5 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(8);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['widget-builder']).toBe(5);
  });

  it('counts widget-explainer usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: widget-explainer was missing from GEMINI_SPECIFIC_FEATURES
    // in adminAnalyticsCompute.ts AND had no specificFeatureId assignment in
    // generateWithAI. A doc like `uid1_widget-explainer_2026-06-07` was treated
    // as an "overall" doc with uid = `uid1_widget-explainer`, which never
    // matched any org member, so the call was silently dropped from totalCalls
    // and byFeature['widget-explainer'] was never populated.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-07', data: { count: 6 } },
      // Per-feature widget-explainer doc — should count toward
      // byFeature['widget-explainer'] but NOT toward totalCalls
      { id: 'uid1_widget-explainer_2026-06-07', data: { count: 2 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(6);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['widget-explainer']).toBe(2);
  });

  it('counts video-activity-audio-transcription usage docs toward byFeature without corrupting uid parsing', async () => {
    // Regression for: video-activity-audio-transcription must remain in
    // GEMINI_SPECIFIC_FEATURES so that docs written by `transcribeVideoWithGemini`
    // (shape: `{uid}_video-activity-audio-transcription_{date}`) are classified
    // as per-feature records rather than overall records. The feature ID uses
    // only hyphens, so split('_') gives exactly three parts:
    //   ["uid1", "video-activity-audio-transcription", "2026-06-10"]
    // Without the entry, `isSpecificFeature` would be false: `uidParts = slice(0,-1)` =
    // `["uid1", "video-activity-audio-transcription"]`, so uid =
    // `"uid1_video-activity-audio-transcription"`. That UID matches no member
    // → doc is silently dropped (counted nowhere). With the entry present the
    // doc lands in byFeature['video-activity-audio-transcription'] and is
    // excluded from totalCalls to avoid double-counting.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc — should count toward totalCalls
      { id: 'uid1_2026-06-10', data: { count: 2 } },
      // Per-feature transcription doc — should count toward
      // byFeature['video-activity-audio-transcription'] but NOT toward totalCalls
      {
        id: 'uid1_video-activity-audio-transcription_2026-06-10',
        data: { count: 1 },
      },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // totalCalls must only count the overall doc, not the per-feature doc
    expect(result.api.totalCalls).toBe(2);
    // byFeature must accumulate the per-feature doc
    expect(result.api.byFeature['video-activity-audio-transcription']).toBe(1);
  });

  it('counts back-translation calls in the translation byFeature bucket', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      { id: 'uid1_translation_2026-06-10', data: { count: 2, backCount: 3 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.api.byFeature['translation']).toBe(5);
  });

  it('reports PLC AI features and skips their sub-limit counters', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      { id: 'uid1_2026-06-10', data: { count: 3 } },
      { id: 'uid1_plc-meeting-ai-notes_2026-06-10', data: { count: 1 } },
      { id: 'uid1_plc-meeting-transcribe_2026-06-10', data: { count: 1 } },
      { id: 'uid1_plc-goal-coach_2026-06-10', data: { count: 2 } },
      { id: 'uid1_plc-goal-coach-checks_2026-06-10', data: { count: 2 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.api.byFeature['plc-meeting-ai-notes']).toBe(1);
    expect(result.api.byFeature['plc-goal-coach']).toBe(2);
    expect(result.api.byFeature['plc-meeting-transcribe']).toBeUndefined();
    expect(result.api.totalCalls).toBe(3);
  });

  it('leaves read-aloud text-to-speech out of AI usage', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      { id: 'uid1_2026-06-10', data: { count: 2 } },
      { id: 'uid1_tts_2026-06-10', data: { count: 40, chars: 9000 } },
      { id: 'global_tts_2026-06', data: { neural2Chars: 9000 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.api.byFeature['tts']).toBeUndefined();
    expect(result.api.totalCalls).toBe(2);
  });

  it('adds paper and translation counts to the totals, which have no overall doc', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      { id: 'uid1_2026-06-10', data: { count: 4 } },
      { id: 'uid1_quiz_2026-06-10', data: { count: 4 } },
      {
        id: 'uid1_paper-handwritten-responses_2026-06-10',
        data: { count: 6 },
      },
      { id: 'uid1_translation_2026-06-10', data: { count: 2, backCount: 1 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.api.totalCalls).toBe(13);
    expect(result.api.byFeature['quiz']).toBe(4);
  });

  it('does not populate a phantom byFeature bucket for guided-learning (stale GEMINI_SPECIFIC_FEATURES entry)', async () => {
    // Root cause: `guided-learning` was listed in GEMINI_SPECIFIC_FEATURES even
    // though no Cloud Function ever writes a `{uid}_guided-learning_{date}` doc
    // to ai_usage. `generateGuidedLearning` is admin-only and skips all usage
    // counters entirely.
    //
    // With the phantom entry PRESENT, the analytics parser sets isSpecificFeature=true
    // for any doc whose second-to-last underscore-segment is 'guided-learning'. The
    // uid is correctly extracted (slice(0,-2)), the doc matches a member, and the
    // count lands in aiCallsByFeature['guided-learning'] — a phantom bucket that will
    // always be empty in production but would appear in the byFeature output if any
    // doc with that shape existed. More critically, the count is excluded from
    // totalAiCalls (the per-feature branch skips the totalAiCalls increment), so
    // the analytics underreports overall usage.
    //
    // Fix: remove 'guided-learning' from GEMINI_SPECIFIC_FEATURES. After the fix,
    // any doc of the form `uid_guided-learning_date` is parsed as an overall doc
    // with uid = `uid_guided-learning` — a UID that matches no member, so the doc
    // is silently dropped. This is the correct behavior: since generateGuidedLearning
    // writes no usage counters at all, no such docs exist in production, and there
    // is nothing to count.
    //
    // The test exposes the phantom entry: on current code a doc matching the
    // guided-learning pattern (with a known member uid1) populates
    // byFeature['guided-learning'], which must NOT happen.
    mockFirestoreState.users = [
      {
        id: 'uid1',
        data: {
          email: 'teacher@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [
      // Overall usage doc to anchor totalCalls.
      { id: 'uid1_2026-06-10', data: { count: 5 } },
      // Hypothetical doc whose second-to-last underscore-segment is 'guided-learning'.
      // With the phantom GEMINI_SPECIFIC_FEATURES entry PRESENT, isSpecificFeature=true:
      //   uid = 'uid1' (matches member), count goes to byFeature['guided-learning']
      //   and is excluded from totalAiCalls.
      // After the fix (entry removed), isSpecificFeature=false:
      //   uid = 'uid1_guided-learning' (no member match) → doc dropped silently.
      { id: 'uid1_guided-learning_2026-06-10', data: { count: 4 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    // The phantom byFeature bucket must NOT appear in the output.
    // Before this fix, 'guided-learning' was in GEMINI_SPECIFIC_FEATURES, so
    // the count of 4 landed in aiCallsByFeature['guided-learning'] and surfaced
    // in byFeature. After the fix the entry is gone, isSpecificFeature is false,
    // and the doc's uid doesn't match any member, so nothing is written to byFeature.
    expect(result.api.byFeature['guided-learning']).toBeUndefined();
    // Correctness check: totalCalls should equal the overall doc's count (5).
    // Note: this assertion passes in both pre-fix and post-fix states — in both
    // cases the guided-learning doc's count does not reach totalAiCalls. The
    // discriminating assertion is byFeature['guided-learning'] === undefined above.
    expect(result.api.totalCalls).toBe(5);
  });

  it('returns topUsers with resolved email and unknown fallback', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid_a',
        data: {
          email: 'known@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
      {
        id: 'uid_b',
        data: {
          email: '',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];

    mockFirestoreState.aiUsage = [
      { id: 'uid_a_2026-03-30', data: { count: 5 } },
      { id: 'uid_b_2026-03-30', data: { count: 3 } },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    expect(capturedData.api.topUsers[0]).toEqual({
      uid: 'uid_a',
      count: 5,
      email: 'known@district.org',
    });
    expect(capturedData.api.topUsers[1]).toEqual({
      uid: 'uid_b',
      count: 3,
      email: 'Unknown (uid_b)',
    });
  });

  it('labels topUsers from the org roster, never the user profile email', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid_a',
        data: {
          email: 'heavy@district.org',
          profileEmail: 'colleague@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.aiUsage = [
      { id: 'uid_a_2026-03-30', data: { count: 9 } },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    expect(capturedData.api.topUsers[0]).toEqual({
      uid: 'uid_a',
      count: 9,
      email: 'heavy@district.org',
    });
  });

  it('reports no usage for an unlinked member on a domain this org does not own', async () => {
    const now = Date.now();
    mockFirestoreState.users = [
      {
        id: 'uid_foreign',
        data: {
          email: 'teacher@victim.org',
          lastLogin: now,
          buildings: [],
          unlinked: true,
        },
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'dash-foreign',
        ownerUid: 'uid_foreign',
        data: { updatedAt: now, widgets: [{ type: 'clock' }] },
      },
    ];
    mockFirestoreState.aiUsage = [
      { id: 'uid_foreign_2026-09-30', data: { count: 4 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.users.total).toBe(1);
    expect(result.users.registered).toBe(0);
    expect(result.users.withDashboards).toBe(0);
    expect(result.api.totalCalls).toBe(0);
  });

  it('returns usersByType with correct count and resolved emails', async () => {
    mockFirestoreState.users = [
      {
        id: 'uid_alice',
        data: {
          email: 'alice@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
      {
        id: 'uid_bob',
        data: {
          email: 'bob@district.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];
    // alice has both clock and timer; bob has only clock
    // alice appears on two dashboards — should be counted once per widget
    mockFirestoreState.dashboards = [
      {
        id: 'dash-alice-1',
        ownerUid: 'uid_alice',
        data: {
          updatedAt: Date.now(),
          widgets: [{ type: 'clock' }, { type: 'timer' }],
        },
      },
      {
        id: 'dash-alice-2',
        ownerUid: 'uid_alice',
        data: {
          updatedAt: Date.now(),
          widgets: [{ type: 'clock' }],
        },
      },
      {
        id: 'dash-bob-1',
        ownerUid: 'uid_bob',
        data: {
          updatedAt: Date.now(),
          widgets: [{ type: 'clock' }],
        },
      },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    // clock: 2 distinct users (alice counted once despite 2 dashboards)
    expect(capturedData.widgets.usersByType.clock.count).toBe(2);
    expect(capturedData.widgets.usersByType.clock.emails).toHaveLength(2);
    expect(capturedData.widgets.usersByType.clock.emails).toContain(
      'alice@district.org'
    );
    expect(capturedData.widgets.usersByType.clock.emails).toContain(
      'bob@district.org'
    );

    // timer: only alice
    expect(capturedData.widgets.usersByType.timer.count).toBe(1);
    expect(capturedData.widgets.usersByType.timer.emails).toEqual([
      'alice@district.org',
    ]);
  });

  it('caps usersByType emails at 20 and reports accurate count up to 100', async () => {
    // Create 25 distinct users all with the same widget
    const users: MockDocInput[] = Array.from({ length: 25 }, (_, i) => ({
      id: `uid_${i}`,
      data: {
        email: `user${i}@district.org`,
        lastLogin: Date.now(),
        buildings: [],
      },
    }));
    mockFirestoreState.users = users;
    mockFirestoreState.dashboards = users.map((u) => ({
      id: `dash-${u.id}`,
      ownerUid: u.id,
      data: { updatedAt: Date.now(), widgets: [{ type: 'clock' }] },
    }));

    const capturedData = await computeAnalyticsForOrg('orono');

    // All 25 distinct users tracked (well within the 100-cap)
    expect(capturedData.widgets.usersByType.clock.count).toBe(25);
    // Emails preview capped at 20
    expect(capturedData.widgets.usersByType.clock.emails).toHaveLength(20);
  });

  it('excludes anonymous auth users from all analytics metrics', async () => {
    const now = Date.now();
    mockFirestoreState.users = [
      {
        id: 'uid_teacher',
        data: {
          email: 'teacher@school.org',
          lastLogin: now - 2 * 60 * 60 * 1000,
          buildings: ['north'],
        },
      },
      {
        id: 'uid_anon1',
        anonymous: true,
        data: {
          lastLogin: now - 1 * 60 * 60 * 1000,
          buildings: [],
        },
      },
      {
        id: 'uid_anon2',
        anonymous: true,
        data: {
          lastLogin: now - 30 * 60 * 1000,
          buildings: [],
        },
      },
    ];

    mockFirestoreState.dashboards = [
      {
        id: 'dash-teacher',
        ownerUid: 'uid_teacher',
        data: {
          updatedAt: now,
          widgets: [{ type: 'clock' }],
        },
      },
      {
        id: 'dash-anon1',
        ownerUid: 'uid_anon1',
        data: {
          updatedAt: now,
          widgets: [{ type: 'clock' }, { type: 'timer' }],
        },
      },
    ];

    mockFirestoreState.aiUsage = [
      { id: 'uid_teacher_2026-03-30', data: { count: 5 } },
      { id: 'uid_anon1_2026-03-30', data: { count: 10 } },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    // Only the teacher should be counted — anonymous users excluded
    expect(capturedData.users.total).toBe(1);
    expect(capturedData.users.registered).toBe(1);
    expect(capturedData.users.monthly).toBe(1);
    expect(capturedData.users.daily).toBe(1);

    // No 'unknown' domain should appear
    expect(capturedData.users.domains['unknown']).toBeUndefined();
    expect(capturedData.users.domains['school.org']).toEqual({
      total: 1,
      monthly: 1,
      weekly: 1,
      daily: 1,
    });

    // Only teacher's dashboard counted
    expect(capturedData.users.withDashboards).toBe(1);
    expect(capturedData.dashboards.total).toBe(1);

    // Only teacher's AI usage counted
    expect(capturedData.api.totalCalls).toBe(5);
  });

  it('excludes signed-in auth users who are not members of the requested org', async () => {
    // Tenant-isolation contract: membership is determined by the presence of
    // a member doc at `/organizations/{orgId}/members/{email}`, NOT by the
    // user's email domain or the existence of a Firebase Auth account. A
    // signed-in user must not leak into analytics just because they:
    //   (a) belong to a different org (foreign domain), OR
    //   (b) share an approved domain with real members but were never invited
    //       (e.g., signed in via Google SSO, got an auth account, created
    //       some dashboards, but the admin never added them to the roster).
    // Locks in the fix for the "foreign-domain users leaking into analytics"
    // bug (PR #1375) and the related "approved-domain but not invited" case.
    const now = Date.now();
    mockFirestoreState.users = [
      // Real org member.
      {
        id: 'uid_member',
        data: {
          email: 'member@school.org',
          lastLogin: now - 2 * 60 * 60 * 1000,
          buildings: ['north'],
        },
      },
      // Case (a): signed-in auth user from a different org — real email,
      // real uid, real dashboards, but no member doc for this org.
      {
        id: 'uid_foreign',
        nonMember: true,
        data: {
          email: 'foreign@other-district.org',
          lastLogin: now - 1 * 60 * 60 * 1000,
          buildings: [],
        },
      },
      // Case (b): signed-in auth user whose email domain MATCHES the real
      // member's domain (e.g., an approved-domain user who SSO'd in but was
      // never invited). Must still be excluded — domain match alone doesn't
      // grant org membership.
      {
        id: 'uid_uninvited_same_domain',
        nonMember: true,
        data: {
          email: 'uninvited@school.org',
          lastLogin: now - 30 * 60 * 1000,
          buildings: [],
        },
      },
    ];

    mockFirestoreState.dashboards = [
      {
        id: 'dash-member',
        ownerUid: 'uid_member',
        data: { updatedAt: now, widgets: [{ type: 'clock' }] },
      },
      {
        id: 'dash-foreign',
        ownerUid: 'uid_foreign',
        data: {
          updatedAt: now,
          widgets: [{ type: 'clock' }, { type: 'timer' }],
        },
      },
      {
        id: 'dash-uninvited',
        ownerUid: 'uid_uninvited_same_domain',
        data: {
          updatedAt: now,
          widgets: [{ type: 'stopwatch' }],
        },
      },
    ];

    mockFirestoreState.aiUsage = [
      { id: 'uid_member_2026-03-30', data: { count: 5 } },
      { id: 'uid_foreign_2026-03-30', data: { count: 99 } },
      { id: 'uid_uninvited_same_domain_2026-03-30', data: { count: 42 } },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    // Only the invited member counts toward totals.
    expect(capturedData.users.total).toBe(1);

    // Foreign domain must not surface.
    expect(capturedData.users.domains['other-district.org']).toBeUndefined();

    // Approved-but-uninvited user must not inflate the approved-domain
    // bucket — the bucket total matches the member roster, not the auth
    // population that happens to share a domain.
    expect(capturedData.users.domains['school.org']).toEqual({
      total: 1,
      monthly: 1,
      weekly: 1,
      daily: 1,
    });

    // Non-member dashboards/AI usage must not leak into totals.
    expect(capturedData.users.withDashboards).toBe(1);
    expect(capturedData.dashboards.total).toBe(1);
    expect(capturedData.api.totalCalls).toBe(5);

    // Non-member widget types must not show up.
    expect(capturedData.widgets.usersByType.timer).toBeUndefined();
    expect(capturedData.widgets.usersByType.stopwatch).toBeUndefined();
    expect(capturedData.widgets.usersByType.clock?.count).toBe(1);

    // Neither non-member may appear in the per-user drilldown.
    const foreignRow = capturedData.users.userList.find(
      (u: { email: string }) => u.email === 'foreign@other-district.org'
    );
    expect(foreignRow).toBeUndefined();
    const uninvitedRow = capturedData.users.userList.find(
      (u: { email: string }) => u.email === 'uninvited@school.org'
    );
    expect(uninvitedRow).toBeUndefined();
  });

  it('counts invited-but-never-signed-in members toward totals with zero engagement', async () => {
    const now = Date.now();
    mockFirestoreState.users = [
      // Active signed-in member with a recent dashboard edit.
      {
        id: 'uid_active',
        data: {
          email: 'active@district.org',
          lastLogin: now - 60 * 60 * 1000,
          buildings: ['north'],
        },
      },
      // Invited member: member doc exists but `uid` is null on the doc,
      // so there is no Auth metadata to join and no dashboards can be
      // attributed. Should still count toward total/domain/building.
      {
        id: 'uid_invited_unused',
        data: {
          email: 'invited@district.org',
          buildings: ['north'],
        },
        invited: true,
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'dash-active',
        ownerUid: 'uid_active',
        data: {
          updatedAt: now - 60 * 60 * 1000,
          widgets: [{ type: 'clock' }],
        },
      },
    ];

    const capturedData = await computeAnalyticsForOrg('orono');

    // Totals include the invited member.
    expect(capturedData.users.total).toBe(2);
    // Only the active member has a recent edit.
    expect(capturedData.users.monthly).toBe(1);
    expect(capturedData.users.daily).toBe(1);

    // Domain bucket: both members share the same domain.
    expect(capturedData.users.domains['district.org']).toEqual({
      total: 2,
      monthly: 1,
      weekly: 1,
      daily: 1,
    });

    // Building bucket: both members are assigned to 'north'.
    expect(capturedData.users.buildings.north).toEqual({
      total: 2,
      monthly: 1,
      weekly: 1,
      daily: 1,
    });

    // Per-user drilldown: the invited member is present with zero engagement.
    const invitedRow = capturedData.users.userList.find(
      (u) => u.email === 'invited@district.org'
    );
    expect(invitedRow).toBeDefined();
    if (!invitedRow) throw new Error('unreachable');
    expect(invitedRow.lastSignInMs).toBe(0);
    expect(invitedRow.lastEditMs).toBe(0);
    expect(invitedRow.hasDashboard).toBe(false);
    expect(invitedRow.isMonthlyActive).toBe(false);
    expect(invitedRow.isDailyActive).toBe(false);

    // Only the active member owns a dashboard.
    expect(capturedData.users.withDashboards).toBe(1);
    expect(capturedData.dashboards.total).toBe(1);
  });

  it('resolves members without a linked uid by email and counts every activity signal', async () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    mockFirestoreState.users = [
      // Seeded admin: no uid on the member doc, but a real Auth account.
      {
        id: 'uid_seeded',
        data: {
          email: 'Admin@District.org',
          lastLogin: now - 90 * day,
          lastRefresh: now - 2 * 60 * 60 * 1000,
          buildings: [],
          unlinked: true,
        },
      },
      // Uses the app without editing boards; only the member stamp is recent.
      {
        id: 'uid_viewer',
        data: {
          email: 'viewer@district.org',
          lastLogin: now - 60 * day,
          memberLastActive: new Date(now - 5 * day).toISOString(),
          buildings: [],
        },
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'dash-seeded',
        ownerUid: 'uid_seeded',
        data: { updatedAt: now - 40 * day, widgets: [{ type: 'clock' }] },
      },
    ];
    mockFirestoreState.aiUsage = [
      { id: 'uid_seeded_2026-09-30', data: { count: 4 } },
    ];

    const result = await computeAnalyticsForOrg('orono');

    expect(result.users.registered).toBe(2);
    expect(result.users.monthly).toBe(2);
    expect(result.users.daily).toBe(1);
    expect(result.users.withDashboards).toBe(1);
    expect(result.api.totalCalls).toBe(4);
    const seeded = result.users.userList.find(
      (u) => u.email === 'admin@district.org'
    );
    expect(seeded?.hasAccount).toBe(true);
    expect(seeded?.lastEditMs).toBe(now - 40 * day);
    expect(seeded?.lastActiveMs).toBe(now - 2 * 60 * 60 * 1000);
    expect(seeded?.isDailyActive).toBe(true);
    const viewer = result.users.userList.find(
      (u) => u.email === 'viewer@district.org'
    );
    expect(viewer?.lastActiveMs).toBe(now - 5 * day);
    expect(viewer?.isMonthlyActive).toBe(true);
    expect(viewer?.isDailyActive).toBe(false);
  });

  it('returns 400 when orgId is missing from the request body', async () => {
    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
    const statusSpy = vi.fn().mockReturnThis();
    const jsonSpy = vi.fn().mockReturnThis();
    const setHeaderSpy = vi.fn().mockReturnThis();
    const mockRes = {
      status: statusSpy,
      json: jsonSpy,
      setHeader: setHeaderSpy,
      getHeader: vi.fn().mockReturnValue(''),
    };

    const mockReq = {
      headers: {
        origin: 'http://localhost',
        authorization: 'Bearer mock-token',
      },
      body: {},
    };

    await (adminAnalytics as any)(mockReq, mockRes);

    expect(statusSpy).toHaveBeenCalledWith(400);
    // The error body and X-Request-Id header must carry the same
    // correlation id so Cloud Logging alerts can be pivoted back to the
    // exact client-visible response.
    const jsonCall = jsonSpy.mock.calls[0]?.[0] as
      { error?: string; requestId?: string } | undefined;
    expect(jsonCall?.error).toBe('invalid-argument');
    expect(typeof jsonCall?.requestId).toBe('string');
    expect(jsonCall?.requestId?.length ?? 0).toBeGreaterThan(0);
    expect(setHeaderSpy).toHaveBeenCalledWith(
      'X-Request-Id',
      jsonCall?.requestId
    );
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
  });

  it('returns 403 when caller is neither super admin nor an org admin', async () => {
    // No /admins entry and no member doc for this caller → denied.
    mockFirestoreState.admins = new Set<string>();

    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
    const statusSpy = vi.fn().mockReturnThis();
    const jsonSpy = vi.fn().mockReturnThis();
    const setHeaderSpy = vi.fn().mockReturnThis();
    const mockRes = {
      status: statusSpy,
      json: jsonSpy,
      setHeader: setHeaderSpy,
      getHeader: vi.fn().mockReturnValue(''),
    };

    const mockReq = {
      headers: {
        origin: 'http://localhost',
        authorization: 'Bearer mock-token',
      },
      body: { orgId: 'orono' },
    };

    await (adminAnalytics as any)(mockReq, mockRes);

    expect(statusSpy).toHaveBeenCalledWith(403);
    const jsonCall = jsonSpy.mock.calls[0]?.[0] as
      { error?: string; requestId?: string } | undefined;
    expect(jsonCall?.error).toBe('permission-denied');
    expect(typeof jsonCall?.requestId).toBe('string');
    expect(jsonCall?.requestId?.length ?? 0).toBeGreaterThan(0);
    expect(setHeaderSpy).toHaveBeenCalledWith(
      'X-Request-Id',
      jsonCall?.requestId
    );
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
  });

  it('rejects cross-org callers and never reads the requested orgs data', async () => {
    // Cross-tenant isolation contract: a caller who is a member of org-a must
    // not be able to receive org-b analytics by passing `orgId: 'org-b'`.
    // Membership is decided by the per-org member doc at
    // `/organizations/{orgId}/members/{email}`. Existing nonMember tests prove
    // that a non-member's *own* data is excluded from totals — they do NOT
    // prove that a member of one org is rejected when probing another org.
    // Locks in the auth gate at the top of `adminAnalytics` (see lines
    // ~2113-2144 of functions/src/index.ts) and guarantees the function never
    // touches `organizations/org-b/*` Firestore paths after the gate fails.

    // No super-admin entry; alice is not in /admins.
    mockFirestoreState.admins = new Set<string>();

    // Caller is alice@org-a.com (the verifyIdToken mock normally returns
    // admin@school.org — override for this test only).
    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
    const adminMock = (await import('./firebaseAdmin')) as any;
    const originalAuth = adminMock.auth;
    adminMock.auth = vi.fn(() => ({
      verifyIdToken: vi
        .fn()
        .mockResolvedValue({ email: 'alice@org-a.com', email_verified: true }),
      listUsers: vi.fn().mockResolvedValue({ users: [], pageToken: undefined }),
      getUsers: vi.fn().mockResolvedValue({ users: [] }),
    }));

    // Spy on Firestore reads. The default `mockFirestore.doc(...).get()` returns
    // `{ exists: false }`, so the per-org member doc lookup at
    // `organizations/org-b/members/alice@org-a.com` resolves to "not a member"
    // and the function must short-circuit with 403 before reading the org-b
    // members collection.
    const docSpy = vi.spyOn(mockFirestore, 'doc');
    const collectionSpy = vi.spyOn(mockFirestore, 'collection');

    // Org-b is seeded with data that MUST NOT leak. If the auth gate ever
    // misfires and the streaming reads run, these values would surface in the
    // response.
    mockFirestoreState.users = [
      {
        id: 'uid_orgb_member',
        data: {
          email: 'secret@org-b.com',
          lastLogin: Date.now(),
          buildings: ['org-b-north'],
        },
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'dash-orgb-secret',
        ownerUid: 'uid_orgb_member',
        data: {
          updatedAt: Date.now(),
          widgets: [{ type: 'org-b-only-widget' }],
        },
      },
    ];
    mockFirestoreState.aiUsage = [
      { id: 'uid_orgb_member_2026-03-30', data: { count: 999 } },
    ];

    const statusSpy = vi.fn().mockReturnThis();
    const jsonSpy = vi.fn().mockReturnThis();
    const setHeaderSpy = vi.fn().mockReturnThis();
    const mockRes = {
      status: statusSpy,
      json: jsonSpy,
      setHeader: setHeaderSpy,
      getHeader: vi.fn().mockReturnValue(''),
    };

    const mockReq = {
      headers: {
        origin: 'http://localhost',
        authorization: 'Bearer alice-token',
      },
      body: { orgId: 'org-b' },
    };

    try {
      await (adminAnalytics as any)(mockReq, mockRes);

      // Forbidden: alice is not a member of org-b and not a super admin.
      expect(statusSpy).toHaveBeenCalledWith(403);
      const jsonCall = jsonSpy.mock.calls[0]?.[0] as
        { error?: string } | undefined;
      expect(jsonCall?.error).toBe('permission-denied');

      // Tenant isolation: the auth gate must run BEFORE any reads against
      // `organizations/org-b/*`. The post-gate code paths read
      // `collection('organizations/org-b/members')`, `collectionGroup('dashboards')`,
      // etc. None of those should have fired.
      const orgBMembersCalled = collectionSpy.mock.calls.some(
        (call) =>
          typeof call[0] === 'string' &&
          (call[0].includes('organizations/org-b') ||
            call[0] === 'ai_usage' ||
            call[0] === 'users')
      );
      expect(orgBMembersCalled).toBe(false);

      // The org-b roster fetch is also exposed via `db.doc()` in adjacent
      // helpers; assert nothing under organizations/org-b was fetched beyond
      // the gate's single member-doc lookup.
      const orgBDocReads = docSpy.mock.calls.filter(
        (call) =>
          typeof call[0] === 'string' &&
          call[0].startsWith('organizations/org-b/')
      );
      // Exactly one allowed read: the auth gate's
      // `organizations/org-b/members/{email}` probe. Anything else is a leak.
      expect(orgBDocReads.length).toBe(1);
      expect(orgBDocReads[0][0]).toBe(
        'organizations/org-b/members/alice@org-a.com'
      );

      // The actual streaming reads (collectionGroup('dashboards')) must not
      // have run either. `mockFirestore.collectionGroup` is the entry point;
      // assert it was never called.
      expect(mockFirestore.collectionGroup).not.toHaveBeenCalled();
    } finally {
      adminMock.auth = originalAuth;
      docSpy.mockRestore();
      collectionSpy.mockRestore();
    }
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
  });

  it('returns 503 when no analytics snapshot exists yet for the org', async () => {
    // Cold-start contract: a brand-new org has no entry at
    // `organizations/{orgId}/analytics/snapshot` until the scheduled
    // `recomputeAdminAnalytics` job has run at least once. The HTTP handler
    // must return a deterministic 503 with `error: 'not-yet-computed'` so
    // the UI can show "Analytics ready after the next scheduled refresh"
    // rather than spinning forever or surfacing a generic error.
    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
    const statusSpy = vi.fn().mockReturnThis();
    const jsonSpy = vi.fn().mockReturnThis();
    const setHeaderSpy = vi.fn().mockReturnThis();
    const mockRes = {
      status: statusSpy,
      json: jsonSpy,
      setHeader: setHeaderSpy,
      getHeader: vi.fn().mockReturnValue(''),
    };

    const mockReq = {
      headers: {
        origin: 'http://localhost',
        authorization: 'Bearer mock-token',
      },
      body: { orgId: 'orono' },
    };

    await (adminAnalytics as any)(mockReq, mockRes);

    expect(statusSpy).toHaveBeenCalledWith(503);
    const jsonCall = jsonSpy.mock.calls[0]?.[0] as
      { error?: string; message?: string } | undefined;
    expect(jsonCall?.error).toBe('not-yet-computed');
    expect(jsonCall?.message ?? '').toMatch(/scheduled refresh/i);

    // Crucially: the snapshot-only hot path must not have hit either of the
    // unbounded streaming reads that the old inline-compute implementation
    // did. Verifies the cost-saving invariant — if a regression reintroduces
    // the streams, this assertion catches it.
    expect(mockFirestore.collectionGroup).not.toHaveBeenCalled();
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
  });

  it('returns the cached snapshot payload + meta when one exists', async () => {
    // Seed a snapshot doc at the canonical path. The hot path should read
    // this verbatim and round-trip the payload to the caller alongside the
    // freshness metadata the UI badge consumes.
    const computedAt = Date.now() - 60 * 60 * 1000; // 1 hour ago
    const nextRecomputeAt = computedAt + 24 * 60 * 60 * 1000;
    const seedSnapshot: AnalyticsSnapshotDoc = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      computedAt,
      nextRecomputeAt,
      computeDurationMs: 42_000,
      payload: {
        users: {
          total: 7,
          registered: 7,
          registeredIsFallback: false,
          monthly: 5,
          weekly: 3,
          daily: 2,
          withDashboards: 6,
          domains: {
            'district.org': { total: 7, monthly: 5, weekly: 3, daily: 2 },
          },
          buildings: { north: { total: 7, monthly: 5, weekly: 3, daily: 2 } },
          domainBuilding: {},
          userList: [],
        },
        widgets: { totalInstances: {}, activeInstances: {}, usersByType: {} },
        dashboards: { total: 6, avgWidgetsPerDashboard: 3.5 },
        api: {
          totalCalls: 123,
          activeUsers: 4,
          topUsers: [],
          avgDailyCalls: 41,
          avgDailyCallsPerUser: 10.25,
          byFeature: {},
        },
      },
    };
    mockFirestoreState.docs.set(
      'organizations/orono/analytics/snapshot',
      seedSnapshot as unknown as Record<string, unknown>
    );

    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */
    let captured: unknown;
    const statusSpy = vi.fn().mockReturnThis();
    const jsonSpy = vi.fn().mockImplementation((data: unknown) => {
      captured = data;
      return data;
    });
    const mockRes = {
      status: statusSpy,
      json: jsonSpy,
      setHeader: vi.fn().mockReturnThis(),
      getHeader: vi.fn().mockReturnValue(''),
    };

    const mockReq = {
      headers: {
        origin: 'http://localhost',
        authorization: 'Bearer mock-token',
      },
      body: { orgId: 'orono' },
    };

    await (adminAnalytics as any)(mockReq, mockRes);
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call */

    // 200 (no explicit status call — Express defaults to 200 when only
    // `res.json` is invoked).
    expect(statusSpy).not.toHaveBeenCalledWith(503);
    expect(statusSpy).not.toHaveBeenCalledWith(500);

    const body = captured as {
      users?: { total?: number };
      dashboards?: { total?: number };
      meta?: { computedAt?: number; nextRecomputeAt?: number };
    };
    expect(body.users?.total).toBe(7);
    expect(body.dashboards?.total).toBe(6);
    expect(body.meta?.computedAt).toBe(computedAt);
    expect(body.meta?.nextRecomputeAt).toBe(nextRecomputeAt);

    // No streaming reads on the cached path.
    expect(mockFirestore.collectionGroup).not.toHaveBeenCalled();
  });
});

describe('recomputeAdminAnalytics (scheduled)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.verifiedDomains = [];
    mockFirestoreState.admins = new Set<string>();
    mockFirestoreState.users = [];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [];
    mockFirestoreState.docs = new Map();
    mockFirestoreState.organizations = [];
    mockFirestoreState.activityDays = new Map();
    mockFirestoreState.studentSections = [];
    mockFirestoreState.studentResponses = [];
    // The 5 AM CDT run; midday runs skip saving the day.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 9, 2, 10, 0, 30));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('records student days and estimates past ones from assignment opens', async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    mockFirestoreState.organizations = [{ id: 'orono', status: 'active' }];
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: { email: 'a@orono.k12.mn.us', lastLogin: now },
      },
    ];
    mockFirestoreState.studentSections = [
      { id: 'stu-1', orgId: 'orono', updatedAt: now - 60 * 1000 },
      { id: 'stu-2', orgId: 'orono', updatedAt: now - 5 * day },
      { id: 'stu-other', orgId: 'elsewhere', updatedAt: now },
    ];
    mockFirestoreState.studentResponses = [
      ['quiz_sessions', 'stu-1', Date.UTC(2026, 0, 15, 17)],
      ['quiz_sessions', 'stu-other', Date.UTC(2026, 0, 16, 17)],
      ['plc_sessions', 'stu-2', Date.UTC(2026, 0, 17, 17)],
    ];
    const run = recomputeAdminAnalytics as unknown as () => Promise<void>;
    await run();

    const studentDays = [...mockFirestoreState.activityDays.entries()].filter(
      ([path]) => path.includes('/analytics_student_days/')
    );
    const measured = studentDays.filter(([, d]) => d.estimated === false);
    expect(measured).toHaveLength(1);
    expect(measured[0][1].activeUids).toEqual(['stu-1']);
    const estimatedDates = studentDays
      .filter(([, d]) => d.estimated === true)
      .map(([path]) => path.split('/').pop());
    expect(estimatedDates).toContain('2026-01-15');
    expect(estimatedDates).not.toContain('2026-01-16');
    expect(estimatedDates).not.toContain('2026-01-17');

    const snapshot = mockFirestoreState.docs.get(
      'organizations/orono/analytics/snapshot'
    ) as { payload: { history?: { studentDays?: unknown[] } } };
    expect(snapshot.payload.history?.studentDays?.at(-1)).toEqual(
      expect.objectContaining({ dau: 1, mau: 2, estimated: false })
    );
    expect(
      mockFirestoreState.docs.get(
        'organizations/orono/analytics/student_history_estimate'
      )
    ).toBeDefined();
  });

  it('records the measured day and attaches the history series', async () => {
    mockFirestoreState.organizations = [{ id: 'orono', status: 'active' }];
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: { email: 'a@orono.k12.mn.us', lastLogin: Date.now() },
      },
      {
        id: 'uid-2',
        data: {
          email: 'b@orono.k12.mn.us',
          lastLogin: Date.now() - 10 * 24 * 60 * 60 * 1000,
        },
      },
    ];
    await (recomputeAdminAnalytics as unknown as () => Promise<void>)();

    const days = [...mockFirestoreState.activityDays.entries()].filter(
      ([, d]) => d.estimated === false
    );
    expect(days).toHaveLength(1);
    expect(days[0][0]).toMatch(/^organizations\/orono\/analytics_days\//);
    expect(days[0][1]).toEqual({ activeUids: ['uid-1'], estimated: false });
    const snapshot = mockFirestoreState.docs.get(
      'organizations/orono/analytics/snapshot'
    ) as { payload: { history?: { days: unknown[] } } };
    expect(snapshot.payload.history?.days.at(-1)).toEqual(
      expect.objectContaining({ dau: 1, mau: 2, estimated: false })
    );
  });

  it('saves widget daily and monthly users and compares with saved days', async () => {
    mockFirestoreState.organizations = [{ id: 'orono', status: 'active' }];
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: {
          email: 'a@orono.k12.mn.us',
          lastLogin: Date.now(),
          buildings: ['middle'],
        },
      },
      {
        id: 'uid-2',
        data: { email: 'b@orono.k12.mn.us', lastLogin: Date.now() },
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'dash-1',
        ownerUid: 'uid-1',
        data: {
          updatedAt: Date.now(),
          widgets: [
            { type: 'timer', lastUse: { uid: 'uid-1', at: Date.now() - 1000 } },
          ],
        },
      },
      {
        id: 'dash-2',
        ownerUid: 'uid-2',
        data: {
          updatedAt: Date.now(),
          widgets: [
            {
              type: 'timer',
              lastUse: { uid: 'uid-2', at: Date.now() - 5 * 86400000 },
            },
          ],
        },
      },
    ];
    mockFirestoreState.docs.set(
      'organizations/orono/analytics_widget_days/2026-09-30',
      { counts: { timer: { daily: 2, monthly: 2 } } }
    );
    await (recomputeAdminAnalytics as unknown as () => Promise<void>)();

    expect(
      mockFirestoreState.docs.get(
        'organizations/orono/analytics_widget_days/2026-10-01'
      )
    ).toEqual({
      date: '2026-10-01',
      counts: { timer: { daily: 1, monthly: 2 } },
    });
    const snapshot = mockFirestoreState.docs.get(
      'organizations/orono/analytics/snapshot'
    ) as {
      payload: { widgets: { usage?: Record<string, Record<string, unknown>> } };
    };
    expect(snapshot.payload.widgets.usage?.timer).toMatchObject({
      daily: 1,
      monthly: 2,
      dailyPrev: 2,
      monthlyPrev: null,
      buildings: { middle: 1, none: 1 },
    });
  });

  it('refreshes KPIs at midday without saving a day or running the estimate', async () => {
    vi.setSystemTime(Date.UTC(2026, 9, 2, 17, 0, 30));
    mockFirestoreState.organizations = [{ id: 'orono', status: 'active' }];
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: { email: 'a@orono.k12.mn.us', lastLogin: Date.now() },
      },
    ];
    mockFirestoreState.studentSections = [
      { id: 'stu-1', orgId: 'orono', updatedAt: Date.now() - 60 * 1000 },
    ];
    mockFirestoreState.activityDays.set(
      'organizations/orono/analytics_days/2026-10-01',
      { activeUids: ['uid-1'], estimated: false }
    );
    await (recomputeAdminAnalytics as unknown as () => Promise<void>)();

    expect([...mockFirestoreState.activityDays.keys()]).toEqual([
      'organizations/orono/analytics_days/2026-10-01',
    ]);
    expect(
      mockFirestoreState.docs.get(
        'organizations/orono/analytics/history_estimate'
      )
    ).toBeUndefined();
    expect(
      mockFirestoreState.docs.get(
        'organizations/orono/analytics/student_history_estimate'
      )
    ).toBeUndefined();
    const snapshot = mockFirestoreState.docs.get(
      'organizations/orono/analytics/snapshot'
    ) as unknown as AnalyticsSnapshotDoc;
    expect(snapshot.payload.users.total).toBe(1);
    expect(snapshot.payload.history?.days.at(-1)).toEqual(
      expect.objectContaining({ date: '2026-10-01', dau: 1 })
    );
    // Next run is 3 PM CDT.
    expect(snapshot.nextRecomputeAt).toBe(Date.UTC(2026, 9, 2, 20));
  });

  it('still writes the KPI snapshot when history fails', async () => {
    mockFirestoreState.organizations = [{ id: 'orono', status: 'active' }];
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: { email: 'a@orono.k12.mn.us', lastLogin: Date.now() },
      },
    ];
    mockFirestoreState.activityDays = {
      entries: () => {
        throw new Error('history read failed');
      },
    } as unknown as Map<string, Record<string, unknown>>;
    await (recomputeAdminAnalytics as unknown as () => Promise<void>)();

    const snapshot = mockFirestoreState.docs.get(
      'organizations/orono/analytics/snapshot'
    ) as { payload: { users: { total: number }; history?: unknown } };
    expect(snapshot.payload.users.total).toBe(1);
    expect(snapshot.payload.history).toBeUndefined();
  });

  it('fills estimated days once per org', async () => {
    const day = 24 * 60 * 60 * 1000;
    mockFirestoreState.organizations = [{ id: 'orono', status: 'active' }];
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: { email: 'a@orono.k12.mn.us', lastLogin: Date.now() },
      },
    ];
    mockFirestoreState.dashboards = [
      {
        id: 'd1',
        ownerUid: 'uid-1',
        data: { createdAt: Date.now() - 50 * day, updatedAt: Date.now() },
      },
    ];
    mockFirestoreState.aiUsage = [
      { id: 'uid-1_2026-01-15', data: { count: 2 } },
    ];
    const run = recomputeAdminAnalytics as unknown as () => Promise<void>;

    await run();
    const estimated = [...mockFirestoreState.activityDays.entries()].filter(
      ([, d]) => d.estimated === true
    );
    expect(estimated.map(([path]) => path.split('/').pop())).toContain(
      '2026-01-15'
    );
    expect(estimated.length).toBeGreaterThanOrEqual(2);
    expect(
      mockFirestoreState.docs.get(
        'organizations/orono/analytics/history_estimate'
      )
    ).toBeDefined();

    // The marker stops a second fill even after estimated days are cleared.
    for (const [path] of estimated)
      mockFirestoreState.activityDays.delete(path);
    await run();
    expect(
      [...mockFirestoreState.activityDays.values()].some((d) => d.estimated)
    ).toBe(false);
  });

  it('writes a snapshot doc only for orgs with status active or trial; skips archived', async () => {
    // Mix of statuses across three orgs. The scheduler must recompute for
    // the active + trial ones and explicitly skip the archived org so a
    // legacy/deactivated tenant doesn't waste compute on every run.
    mockFirestoreState.organizations = [
      { id: 'orono', status: 'active' },
      { id: 'demo-school', status: 'trial' },
      { id: 'legacy-school', status: 'archived' },
    ];

    // Seed a single member so `computeAnalyticsForOrg` has a roster to iterate.
    // Reused across orgs since `mockFirestoreState.users` is global to the
    // mock; the per-org `members` collection lookup returns the same list,
    // which is fine for the org-filtering assertion this test is about.
    mockFirestoreState.users = [
      {
        id: 'uid-1',
        data: {
          email: 'teacher@orono.k12.mn.us',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];

    // The test mock for `firebase-functions/v2/scheduler` returns the inner
    // handler directly, so the type-system view (a `ScheduleFunction` taking
    // event + context) doesn't match the actual runtime shape (a thunk).
    // Cast to a no-arg async function for the call.
    await (recomputeAdminAnalytics as unknown as () => Promise<void>)();

    // The two active/trial orgs each got a snapshot written; the archived
    // org did not. Verifies the `ACTIVE_ORG_STATUSES` filter at the top of
    // the scheduler — a regression that recomputes archived orgs would
    // immediately get caught here.
    expect(
      mockFirestoreState.docs.get('organizations/orono/analytics/snapshot')
    ).toBeDefined();
    expect(
      mockFirestoreState.docs.get(
        'organizations/demo-school/analytics/snapshot'
      )
    ).toBeDefined();
    expect(
      mockFirestoreState.docs.get(
        'organizations/legacy-school/analytics/snapshot'
      )
    ).toBeUndefined();

    // Snapshot shape: schemaVersion + computedAt + nextRecomputeAt (the
    // noon run) + payload. Lock in the contract the reader at
    // `readAnalyticsSnapshot` enforces.
    const written = mockFirestoreState.docs.get(
      'organizations/orono/analytics/snapshot'
    ) as unknown as AnalyticsSnapshotDoc;
    expect(written.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(typeof written.computedAt).toBe('number');
    expect(written.nextRecomputeAt).toBe(Date.UTC(2026, 9, 2, 17));
    expect(written.payload.users.total).toBe(1);
  });

  it('survives a per-org compute failure and continues to the next org', async () => {
    // Pin the failure: the first org's member-roster read rejects, while
    // the second org's read succeeds. The scheduler must log the failure,
    // skip writing a snapshot for the failing org, and still complete the
    // recompute for the healthy one. Without this resilience, a single
    // misconfigured org would starve every other tenant of fresh analytics.
    mockFirestoreState.organizations = [
      { id: 'broken-org', status: 'active' },
      { id: 'healthy-org', status: 'active' },
    ];
    mockFirestoreState.users = [
      {
        id: 'uid-2',
        data: {
          email: 'teacher@healthy.org',
          lastLogin: Date.now(),
          buildings: [],
        },
      },
    ];

    // Force the first call to `collection('organizations/broken-org/members')`
    // to reject. Subsequent calls (healthy-org) use the normal mock path.
    //
    // Direct property replacement rather than `vi.spyOn` because spying on a
    // property that's already a `vi.fn()` collapses identities — the captured
    // "original" reference ends up being the spy itself, and a delegating
    // impl that calls `original(name)` infinite-loops. Swapping the property
    // with a fresh wrapper and calling the saved original breaks the cycle.
    const originalCollection = mockFirestore.collection;
    const wrappedCollection = vi.fn((name: string) => {
      if (name === 'organizations/broken-org/members') {
        return {
          get: vi.fn(() =>
            Promise.reject(new Error('synthetic failure: roster read'))
          ),
        };
      }
      return originalCollection(name);
    });
    mockFirestore.collection = wrappedCollection;

    try {
      // The test mock for `firebase-functions/v2/scheduler` returns the inner
      // handler directly, so the type-system view (a `ScheduleFunction` taking
      // event + context) doesn't match the actual runtime shape (a thunk).
      // Cast to a no-arg async function for the call.
      await (recomputeAdminAnalytics as unknown as () => Promise<void>)();

      expect(
        mockFirestoreState.docs.get(
          'organizations/broken-org/analytics/snapshot'
        )
      ).toBeUndefined();
      expect(
        mockFirestoreState.docs.get(
          'organizations/healthy-org/analytics/snapshot'
        )
      ).toBeDefined();
    } finally {
      mockFirestore.collection = originalCollection;
    }
  });

  it('throws when every active org fails so Cloud Scheduler marks the run failed', async () => {
    // Mixed-results path is silent so a single misconfigured org doesn't spam
    // alerts (covered by the test above). But if every active org fails,
    // there's nothing to log-alert on per-org and the scheduler run looks
    // healthy by default — the throw is what tells Cloud Scheduler to mark
    // the run failed so the next-run-failure alarm fires.
    mockFirestoreState.organizations = [
      { id: 'broken-org-1', status: 'active' },
      { id: 'broken-org-2', status: 'active' },
    ];

    const originalCollection = mockFirestore.collection;
    const wrappedCollection = vi.fn((name: string) => {
      if (
        name === 'organizations/broken-org-1/members' ||
        name === 'organizations/broken-org-2/members'
      ) {
        return {
          get: vi.fn(() =>
            Promise.reject(new Error('synthetic failure: roster read'))
          ),
        };
      }
      return originalCollection(name);
    });
    mockFirestore.collection = wrappedCollection;

    try {
      await expect(
        (recomputeAdminAnalytics as unknown as () => Promise<void>)()
      ).rejects.toThrow(/all 2 org\(s\) failed/);
    } finally {
      mockFirestore.collection = originalCollection;
    }
  });
});

describe('getPseudonymsForAssignmentV1', () => {
  // The PII gate at functions/src/index.ts ~3087-3137 verifies that the
  // calling teacher actually teaches the requested class via
  //   (classesResp.data.classes ?? []).some((c) => c.sourcedId === classId)
  // before disclosing student names + pseudonyms. A regression here would
  // leak student PII across teacher boundaries. These tests pin the
  // behaviour of that predicate (strict ===, no normalization, deny on
  // missing/empty teacher records).
  const TEACHER_AUTH = {
    uid: 'teacher-uid',
    token: {
      email: 'teacher@district.org',
      email_verified: true,
      // studentRole intentionally absent (false) — teachers never carry it.
    },
  };

  // Build URL-aware axios.get mock: dispatches by URL substring so that the
  // teacher lookup, the teacher's classes lookup, and the class students
  // lookup can each return distinct payloads.
  const installAxiosMock = (responses: {
    teacher?: unknown;
    classes?: unknown;
    students?: unknown;
  }) => {
    vi.mocked(axios.get).mockImplementation((url: string) => {
      // Teacher lookup: /ims/oneroster/v1p1/users (with email filter)
      if (url.endsWith('/ims/oneroster/v1p1/users')) {
        return Promise.resolve({ data: responses.teacher ?? { users: [] } });
      }
      // Teacher's classes: /ims/oneroster/v1p1/users/{sourcedId}/classes
      if (
        url.includes('/ims/oneroster/v1p1/users/') &&
        url.endsWith('/classes')
      ) {
        return Promise.resolve({ data: responses.classes ?? { classes: [] } });
      }
      // Class students: /ims/oneroster/v1p1/classes/{classId}/students
      if (
        url.includes('/ims/oneroster/v1p1/classes/') &&
        url.endsWith('/students')
      ) {
        return Promise.resolve({ data: responses.students ?? { users: [] } });
      }
      return Promise.reject(new Error(`Unexpected URL in test: ${url}`));
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    mockFirestoreState.users = [];
    mockFirestoreState.dashboards = [];
    mockFirestoreState.aiUsage = [];
    // Provide non-empty secret values so the early "Server configuration
    // missing" guard is not hit; the defineSecret mock falls back to
    // `mock-${name}` when env vars are absent.
    process.env.STUDENT_PSEUDONYM_HMAC_SECRET = 'test-hmac-secret';
    process.env.CLASSLINK_CLIENT_ID = 'test-client-id';
    process.env.CLASSLINK_CLIENT_SECRET = 'test-client-secret';
    process.env.CLASSLINK_TENANT_URL = 'https://example.classlink.test';
  });

  /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment */

  it('returns pseudonyms when the teacher actually teaches the requested class', async () => {
    installAxiosMock({
      teacher: {
        users: [
          {
            sourcedId: 'teacher-sid',
            email: 'teacher@district.org',
            role: 'teacher',
          },
        ],
      },
      classes: { classes: [{ sourcedId: 'c-1', title: 'Period 1' }] },
      students: {
        users: [
          {
            sourcedId: 'student-1-sid',
            givenName: 'Alex',
            familyName: 'Stone',
            email: 's1@district.org',
          },
        ],
      },
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    const result = (await handler(
      { assignmentId: 'asn-1', classId: 'c-1' },
      { auth: TEACHER_AUTH }
    )) as {
      pseudonyms: Record<
        string,
        { targetRefKey: string } & Record<string, unknown>
      >;
    };

    expect(result.pseudonyms['student-1-sid']).toBeDefined();
    expect(result.pseudonyms['student-1-sid'].targetRefKey).toBe(
      'classlink:student-1-sid'
    );
  });

  it('returns every student of a class larger than the ClassLink default page', async () => {
    const roster = Array.from({ length: 150 }, (_, i) => ({
      sourcedId: `s-${i}`,
      givenName: 'S',
      familyName: String(i),
    }));
    vi.mocked(axios.get).mockImplementation(
      (url: string, cfg?: AxiosRequestConfig) => {
        if (url.endsWith('/ims/oneroster/v1p1/users')) {
          return Promise.resolve({
            data: { users: [{ sourcedId: 't', role: 'teacher' }] },
          });
        }
        if (url.endsWith('/classes')) {
          return Promise.resolve({ data: { classes: [{ sourcedId: 'c-1' }] } });
        }
        // ClassLink serves 100 rows unless told otherwise.
        const params = (cfg?.params ?? {}) as Record<string, string>;
        const limit = Number(params.limit ?? 100);
        const offset = Number(params.offset ?? 0);
        return Promise.resolve({
          data: { users: roster.slice(offset, offset + limit) },
        });
      }
    );

    const handler = getPseudonymsForAssignmentV1 as any;
    const result = (await handler(
      { assignmentId: 'asn-1', classId: 'c-1' },
      { auth: TEACHER_AUTH }
    )) as { pseudonyms: Record<string, unknown> };

    expect(Object.keys(result.pseudonyms)).toHaveLength(150);
  });

  it("rejects with permission-denied when the requested classId isn't in the teacher's classes", async () => {
    installAxiosMock({
      teacher: {
        users: [
          {
            sourcedId: 'teacher-sid',
            email: 'teacher@district.org',
            role: 'teacher',
          },
        ],
      },
      classes: { classes: [{ sourcedId: 'c-1', title: 'Period 1' }] },
      // students should never be requested if the gate denies — but harmless if it is.
      students: { users: [] },
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler({ assignmentId: 'asn-1', classId: 'c-2' }, { auth: TEACHER_AUTH })
    ).rejects.toThrow('Not a teacher of this class.');
  });

  it('rejects on case-mismatched classId because the predicate is strict equality', async () => {
    // The predicate is `c.sourcedId === classId` with no normalization. 'C-1'
    // and 'c-1' must not match. If this test ever fails, someone introduced
    // case-folding into the gate — re-evaluate whether that's safe before
    // updating the test.
    installAxiosMock({
      teacher: {
        users: [
          {
            sourcedId: 'teacher-sid',
            email: 'teacher@district.org',
            role: 'teacher',
          },
        ],
      },
      classes: { classes: [{ sourcedId: 'c-1', title: 'Period 1' }] },
      students: { users: [] },
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler({ assignmentId: 'asn-1', classId: 'C-1' }, { auth: TEACHER_AUTH })
    ).rejects.toThrow('Not a teacher of this class.');
  });

  it('rejects when the teacher record has no classes', async () => {
    installAxiosMock({
      teacher: {
        users: [
          {
            sourcedId: 'teacher-sid',
            email: 'teacher@district.org',
            role: 'teacher',
          },
        ],
      },
      classes: { classes: [] },
      students: { users: [] },
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler({ assignmentId: 'asn-1', classId: 'c-1' }, { auth: TEACHER_AUTH })
    ).rejects.toThrow('Not a teacher of this class.');
  });

  it('rejects when OneRoster returns an empty users array (teacher not in roster)', async () => {
    // Production short-circuits on `(teacherResp.data.users ?? [])[0]` being
    // undefined and throws not-found rather than crashing on `.classes` of
    // undefined. This locks in the "deny, not crash" behaviour.
    installAxiosMock({
      teacher: { users: [] },
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler({ assignmentId: 'asn-1', classId: 'c-1' }, { auth: TEACHER_AUTH })
    ).rejects.toThrow('Teacher not found in ClassLink roster.');
  });

  it('rejects callers whose token carries studentRole=true', async () => {
    // Students must never reach the teacher-only endpoint, even if they
    // somehow obtain an email-bearing token. The gate at lines ~3053-3056
    // throws permission-denied with "Teacher account required.".
    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler(
        { assignmentId: 'asn-1', classId: 'c-1' },
        {
          auth: {
            uid: 'student-uid',
            token: {
              email: 'student@district.org',
              studentRole: true,
            },
          },
        }
      )
    ).rejects.toThrow('Teacher account required.');
  });

  // ── Test-class branch ─────────────────────────────────────────────────
  // These tests cover the branch added to resolve names for SSO students
  // who logged in via the `studentLoginV1` test bypass (test classes are
  // admin-managed mocks under `organizations/{orgId}/testClasses` that
  // bypass ClassLink/OneRoster entirely).

  /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return */

  /**
   * Wires up the mockFirestore primitives for the test-class branch:
   *   db.doc('organizations/{org}/members/{email}')   — membership gate
   *   db.doc('organizations/{org}/testClasses/{cid}') — test-class doc
   *   db.collection('users/{uid}/rosters').where('testClassId','==',cid)
   *                                                   — ownership gate
   *
   * Pass `null` for `testClass` to simulate a non-existent test-class doc
   * (so the function falls through to the ClassLink branch).
   */
  const installTestClassMocks = (opts: {
    orgId: string;
    teacherEmailLower: string;
    teacherUid: string;
    isMember: boolean;
    testClassPath: string;
    testClass: { memberEmails?: string[] } | null;
    roleId: string;
  }) => {
    const memberPath = `organizations/${opts.orgId}/members/${opts.teacherEmailLower}`;
    mockFirestore.doc.mockImplementation((path: string) => {
      if (path === memberPath) {
        return {
          path,
          get: vi.fn(() =>
            Promise.resolve({
              exists: opts.isMember,
              data: () => ({ roleId: opts.roleId }),
              get: (field: string) =>
                field === 'roleId' ? opts.roleId : undefined,
            })
          ),
        } as any;
      }
      if (path === opts.testClassPath) {
        return {
          path,
          get: vi.fn(() =>
            Promise.resolve(
              opts.testClass
                ? { exists: true, data: () => opts.testClass }
                : { exists: false, data: () => ({}) }
            )
          ),
        } as any;
      }
      return { path, get: vi.fn(() => Promise.resolve({ exists: false })) };
    });
  };

  it('returns pseudonyms keyed by HMAC("test:{email}") for a test-class assignment', async () => {
    installTestClassMocks({
      orgId: 'orono',
      teacherEmailLower: 'teacher@district.org',
      teacherUid: 'teacher-uid',
      isMember: true,
      testClassPath: 'organizations/orono/testClasses/mock-period-1',
      testClass: {
        memberEmails: [
          'sstudent25@orono.k12.mn.us',
          'OtherStudent@orono.k12.mn.us',
        ],
      },
      roleId: 'domain_admin',
    });
    // axios.get must NOT be called for the test-class branch — assert by
    // not installing any URL-aware responses (default reject would surface
    // an unexpected ClassLink call as a test failure).

    const handler = getPseudonymsForAssignmentV1 as any;
    const result = (await handler(
      {
        assignmentId: 'asn-1',
        classId: 'mock-period-1',
        orgId: 'orono',
      },
      { auth: TEACHER_AUTH }
    )) as {
      pseudonyms: Record<
        string,
        {
          studentUid: string;
          assignmentPseudonym: string;
          givenName: string;
          familyName: string;
          targetRefKey: string;
        }
      >;
    };

    // Two members → two pseudonym entries, keyed by lowercased email.
    expect(Object.keys(result.pseudonyms).sort()).toEqual([
      'otherstudent@orono.k12.mn.us',
      'sstudent25@orono.k12.mn.us',
    ]);

    // Display name is the email local-part (matches the import dialog).
    expect(result.pseudonyms['sstudent25@orono.k12.mn.us'].givenName).toBe(
      'sstudent25'
    );
    expect(result.pseudonyms['sstudent25@orono.k12.mn.us'].familyName).toBe('');
    expect(result.pseudonyms['otherstudent@orono.k12.mn.us'].givenName).toBe(
      'otherstudent'
    );

    // The studentUid is the same HMAC formula `studentLoginV1` uses for
    // test-bypass tokens (`HMAC(secret, "sid:test:{emailLower}")`). If the
    // formulas drift, name resolution silently breaks — pin them together.
    const cryptoJs = await import('crypto-js');
    const expectedSstudent25Uid = cryptoJs
      .HmacSHA256('sid:test:sstudent25@orono.k12.mn.us', 'test-hmac-secret')
      .toString(cryptoJs.enc.Hex);
    expect(result.pseudonyms['sstudent25@orono.k12.mn.us'].studentUid).toBe(
      expectedSstudent25Uid
    );

    // targetRefKey mirrors the refKey format used by studentAssignmentTargets.ts
    expect(result.pseudonyms['sstudent25@orono.k12.mn.us'].targetRefKey).toBe(
      'test:sstudent25@orono.k12.mn.us'
    );
    expect(result.pseudonyms['otherstudent@orono.k12.mn.us'].targetRefKey).toBe(
      'test:otherstudent@orono.k12.mn.us'
    );

    // Axios was NOT called — confirms the test-class branch short-circuits
    // before any ClassLink lookup.
    expect(vi.mocked(axios.get)).not.toHaveBeenCalled();
  });

  it('rejects when the teacher is not a member of the claimed orgId', async () => {
    installTestClassMocks({
      orgId: 'orono',
      teacherEmailLower: 'teacher@district.org',
      teacherUid: 'teacher-uid',
      isMember: false, // ← not in the org members collection
      testClassPath: 'organizations/orono/testClasses/mock-period-1',
      testClass: { memberEmails: ['s1@orono.k12.mn.us'] },
      roleId: 'domain_admin',
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler(
        {
          assignmentId: 'asn-1',
          classId: 'mock-period-1',
          orgId: 'orono',
        },
        { auth: TEACHER_AUTH }
      )
    ).rejects.toThrow('Not a member of this organization.');
  });

  it('rejects a teacher who is not a test-class authority', async () => {
    installTestClassMocks({
      orgId: 'orono',
      teacherEmailLower: 'teacher@district.org',
      teacherUid: 'teacher-uid',
      isMember: true,
      testClassPath: 'organizations/orono/testClasses/mock-period-1',
      testClass: { memberEmails: ['s1@orono.k12.mn.us'] },
      roleId: 'teacher', // ← not a test-class authority
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    await expect(
      handler(
        {
          assignmentId: 'asn-1',
          classId: 'mock-period-1',
          orgId: 'orono',
        },
        { auth: TEACHER_AUTH }
      )
    ).rejects.toThrow('Not a teacher of this test class.');
  });

  it('falls through to the ClassLink branch when the testClasses doc does not exist', async () => {
    installTestClassMocks({
      orgId: 'orono',
      teacherEmailLower: 'teacher@district.org',
      teacherUid: 'teacher-uid',
      isMember: true,
      testClassPath: 'organizations/orono/testClasses/c-1',
      testClass: null, // ← real ClassLink class, not a test class
      roleId: 'teacher', // ← irrelevant; the authority gate is only for test classes
    });
    // Configure the standard ClassLink mocks so the fall-through path
    // can complete and we can assert the existing branch behavior.
    installAxiosMock({
      teacher: {
        users: [
          {
            sourcedId: 'teacher-sid',
            email: 'teacher@district.org',
            role: 'teacher',
          },
        ],
      },
      classes: { classes: [{ sourcedId: 'c-1', title: 'Period 1' }] },
      students: {
        users: [
          {
            sourcedId: 'student-1-sid',
            givenName: 'Alex',
            familyName: 'Stone',
            email: 's1@district.org',
          },
        ],
      },
    });

    const handler = getPseudonymsForAssignmentV1 as any;
    const result = (await handler(
      { assignmentId: 'asn-1', classId: 'c-1', orgId: 'orono' },
      { auth: TEACHER_AUTH }
    )) as { pseudonyms: Record<string, unknown> };

    // The ClassLink branch keys by sourcedId, NOT by email. If this assertion
    // ever fails, double-check that the test-class branch isn't accidentally
    // catching real ClassLink classes.
    expect(result.pseudonyms['student-1-sid']).toBeDefined();
    expect(vi.mocked(axios.get)).toHaveBeenCalled();
  });

  /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return */
});

describe('getClassLinkRosterV1 chunked fan-out', () => {
  // Without batching, a teacher with N classes triggers N simultaneous HTTP
  // requests at ClassLink — audit item #5. The chunk size is 15 so peak
  // in-flight student requests must never exceed 15.
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('caps concurrent student requests at 15 even with 50 classes', async () => {
    const classes = Array.from({ length: 50 }, (_, i) => ({
      sourcedId: `class-${i}`,
      title: `Class ${i}`,
    }));

    let inFlight = 0;
    let peakInFlight = 0;
    let studentCalls = 0;

    vi.mocked(axios.get).mockImplementation((url: string) => {
      if (url.endsWith('/users')) {
        return Promise.resolve({
          data: { users: [{ sourcedId: 'teacher-sid', role: 'teacher' }] },
        });
      }
      if (url.endsWith('/teacher-sid/classes')) {
        return Promise.resolve({ data: { classes } });
      }
      // Student fetches — track concurrency.
      studentCalls += 1;
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      return new Promise((resolve) => {
        // Defer resolution to the next microtask so multiple in-flight
        // requests overlap if (and only if) the handler kicks them off
        // in parallel within a batch.
        setImmediate(() => {
          inFlight -= 1;
          resolve({ data: { users: [] } });
        });
      });
    });

    const { getClassLinkRosterV1: handler } = await import('./index');
    const result = await (
      handler as unknown as (
        req: unknown,
        ctx: unknown
      ) => Promise<{ classes: unknown[] }>
    )(
      {},
      {
        auth: {
          uid: 'teacher-uid',
          token: { email: 'teacher@school.org', email_verified: true },
        },
      }
    );

    expect(result.classes).toHaveLength(50);
    expect(studentCalls).toBe(50);
    expect(peakInFlight).toBeLessThanOrEqual(15);
    // 50 classes / 15 chunk size = 4 sequential batches (15 + 15 + 15 + 5).
    // Peak in-flight should equal the chunk size for the first three.
    expect(peakInFlight).toBeGreaterThan(1);
  });
});

describe('generateWithAI read caching', () => {
  // Cloud Functions 2nd-gen reuses warm instances, so the module-scope
  // caches in index.ts should turn repeat reads into no-ops within a
  // single warm instance (audit doc item #3). These tests pin that
  // contract — without them, a future refactor could silently restore
  // the per-invocation Firestore reads.
  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    mockFirestoreState.deactivatedMembers = new Set<string>();
    __resetGenerateWithAICaches();
  });

  it('SECURITY: a deactivated operator-org admin is not an admin', async () => {
    const db = admin.firestore();
    mockFirestoreState.admins.add('gone@school.org');
    mockFirestoreState.deactivatedMembers.add('gone@school.org');

    expect(await __getCachedAdminStatus(db, 'gone@school.org')).toBe(false);
  });

  it('caches admin status across warm-instance reads (same email = one Firestore read)', async () => {
    const db = admin.firestore();
    mockFirestoreState.admins.add('user@school.org');

    const first = await __getCachedAdminStatus(db, 'user@school.org');
    const second = await __getCachedAdminStatus(db, 'user@school.org');

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(adminDocGet).toHaveBeenCalledTimes(1);
    expect(adminDocGet).toHaveBeenCalledWith('user@school.org');
  });

  it('caches by email — different emails each trigger their own read', async () => {
    const db = admin.firestore();
    mockFirestoreState.admins.add('admin@school.org');

    await __getCachedAdminStatus(db, 'admin@school.org');
    await __getCachedAdminStatus(db, 'user@school.org');
    await __getCachedAdminStatus(db, 'admin@school.org');

    // First call for each email reads; the third call (repeat) is cached.
    expect(adminDocGet).toHaveBeenCalledTimes(2);
  });

  it('resetting caches forces a re-read on next call', async () => {
    const db = admin.firestore();
    await __getCachedAdminStatus(db, 'user@school.org');
    __resetGenerateWithAICaches();
    await __getCachedAdminStatus(db, 'user@school.org');

    expect(adminDocGet).toHaveBeenCalledTimes(2);
  });

  it('evicts the least-recently-used entry when the admin cache exceeds its bound', async () => {
    // Pins the size-cap contract — a warm instance that sees many distinct
    // callers must not grow the Map unboundedly. The cache is LRU, so
    // after filling beyond the cap the oldest *by recency* entries are
    // evicted; entries that were never re-touched stay at the front of
    // the eviction queue.
    const db = admin.firestore();
    // The implementation cap is 500; fill past it with unique emails.
    // Reading 510 distinct emails forces 10 evictions starting from the
    // oldest insertions.
    for (let i = 0; i < 510; i++) {
      await __getCachedAdminStatus(db, `bulk-${i}@school.org`);
    }
    expect(adminDocGet).toHaveBeenCalledTimes(510);

    // The first 10 should have been evicted. A re-probe of bulk-0 must
    // miss the cache and trigger another Firestore read.
    await __getCachedAdminStatus(db, 'bulk-0@school.org');
    expect(adminDocGet).toHaveBeenCalledTimes(511);

    // bulk-509 (the most recent) is still cached.
    await __getCachedAdminStatus(db, 'bulk-509@school.org');
    expect(adminDocGet).toHaveBeenCalledTimes(511);
  });

  it('LRU: a recently-accessed key survives eviction pressure that would drop it under FIFO', async () => {
    // The regression this guards against: under FIFO, a frequently-hit
    // key written early gets evicted by one-off lookups. Under LRU, a
    // hit promotes the key to the tail and it survives.
    const db = admin.firestore();

    // Insert bulk-0 first, then fill the cache up to (but not over) the
    // cap with 499 other distinct keys. After this, bulk-0 is the oldest
    // by insertion order.
    await __getCachedAdminStatus(db, 'bulk-0@school.org');
    for (let i = 1; i < 500; i++) {
      await __getCachedAdminStatus(db, `bulk-${i}@school.org`);
    }
    expect(adminDocGet).toHaveBeenCalledTimes(500);

    // Touch bulk-0 again — under LRU this promotes it to most-recently-used.
    // No Firestore read because it's still cached.
    await __getCachedAdminStatus(db, 'bulk-0@school.org');
    expect(adminDocGet).toHaveBeenCalledTimes(500);

    // Now push 10 brand-new entries past the cap. Under FIFO bulk-0 would
    // be evicted first; under LRU bulk-1 is now the oldest and gets dropped.
    for (let i = 500; i < 510; i++) {
      await __getCachedAdminStatus(db, `bulk-${i}@school.org`);
    }
    expect(adminDocGet).toHaveBeenCalledTimes(510);

    // bulk-0 must still be cached (the LRU promotion saved it).
    await __getCachedAdminStatus(db, 'bulk-0@school.org');
    expect(adminDocGet).toHaveBeenCalledTimes(510);

    // bulk-1 — never re-touched, oldest by recency — should now be evicted.
    await __getCachedAdminStatus(db, 'bulk-1@school.org');
    expect(adminDocGet).toHaveBeenCalledTimes(511);
  });

  // -------------------------------------------------------------------------
  // resolveCallerIsAdmin — caller identity verification (generateWithAI)
  // -------------------------------------------------------------------------
  //
  // SECURITY: an email/password account can self-report ANY email address at
  // sign-up — the ID token still carries that email with `email_verified:
  // false`. getCachedAdminStatus() treats a matching `admins/{email}` doc as
  // an admin bypass (elevated AI usage quota, no rate limits). Trusting
  // `token.email` unverified would let an attacker claim a real admin's
  // address and unlock that bypass without ever proving ownership of the
  // inbox. Same rail as resolveOrgForUser.ts / isAdmin() / migratePlcs.ts.
  describe('resolveCallerIsAdmin', () => {
    it('SECURITY: denies admin status for an unverified self-reported admin email', async () => {
      const db = admin.firestore();
      mockFirestoreState.admins.add('admin@school.org');

      const isAdmin = await __resolveCallerIsAdmin(db, {
        email: 'admin@school.org',
        email_verified: false,
      });

      expect(isAdmin).toBe(false);
      // Must short-circuit before ever consulting admins/{email}.
      expect(adminDocGet).not.toHaveBeenCalled();
    });

    it('denies admin status when email_verified is absent from the token', async () => {
      const db = admin.firestore();
      mockFirestoreState.admins.add('admin@school.org');

      const isAdmin = await __resolveCallerIsAdmin(db, {
        email: 'admin@school.org',
      });

      expect(isAdmin).toBe(false);
      expect(adminDocGet).not.toHaveBeenCalled();
    });

    it('grants admin status for a verified admin email', async () => {
      const db = admin.firestore();
      mockFirestoreState.admins.add('admin@school.org');

      const isAdmin = await __resolveCallerIsAdmin(db, {
        email: 'admin@school.org',
        email_verified: true,
      });

      expect(isAdmin).toBe(true);
      expect(adminDocGet).toHaveBeenCalledWith('admin@school.org');
    });

    it('SECURITY: denies admin status for a token with the deactivated claim', async () => {
      const db = admin.firestore();
      mockFirestoreState.admins.add('admin@school.org');

      const token = {
        email: 'admin@school.org',
        email_verified: true,
        deactivated: true,
      };
      const isAdmin = await __resolveCallerIsAdmin(db, token);

      expect(isAdmin).toBe(false);
      expect(adminDocGet).not.toHaveBeenCalled();
    });

    it('denies admin status for a verified non-admin email', async () => {
      const db = admin.firestore();

      const isAdmin = await __resolveCallerIsAdmin(db, {
        email: 'teacher@school.org',
        email_verified: true,
      });

      expect(isAdmin).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // isVerifiedBetaMember — beta-allowlist membership, same email_verified
  // gate as resolveCallerIsAdmin. SECURITY: without it, a self-reported,
  // unverified email matching a betaUsers entry unlocks a beta-gated Gemini
  // feature without proving inbox ownership.
  // -------------------------------------------------------------------------
  describe('isVerifiedBetaMember', () => {
    it('SECURITY: denies beta membership for an unverified self-reported beta email', () => {
      const isMember = __isVerifiedBetaMember(
        { email: 'beta@school.org', email_verified: false },
        ['beta@school.org']
      );
      expect(isMember).toBe(false);
    });

    it('denies beta membership when email_verified is absent from the token', () => {
      const isMember = __isVerifiedBetaMember({ email: 'beta@school.org' }, [
        'beta@school.org',
      ]);
      expect(isMember).toBe(false);
    });

    it('grants beta membership for a verified matching email', () => {
      const isMember = __isVerifiedBetaMember(
        { email: 'beta@school.org', email_verified: true },
        ['beta@school.org']
      );
      expect(isMember).toBe(true);
    });

    it('denies beta membership for a verified non-matching email', () => {
      const isMember = __isVerifiedBetaMember(
        { email: 'teacher@school.org', email_verified: true },
        ['beta@school.org']
      );
      expect(isMember).toBe(false);
    });
  });

  it('caches gemini-functions model config across warm-instance reads', async () => {
    const db = admin.firestore();
    geminiConfigDocGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        config: {
          advancedModel: 'gemini-2.5-pro',
          standardModel: 'gemini-2.5-flash',
        },
      }),
    });

    const first = await __getGeminiModelConfig(db);
    const second = await __getGeminiModelConfig(db);

    expect(first).toEqual({
      advancedModel: 'gemini-2.5-pro',
      standardModel: 'gemini-2.5-flash',
      usedFallback: false,
    });
    expect(second).toEqual(first);
    // The second call must NOT hit Firestore.
    expect(geminiConfigDocGet).toHaveBeenCalledTimes(1);
  });

  it('does not cache the fallback when the gemini-functions read throws', async () => {
    const db = admin.firestore();
    // Transient Firestore error — generateWithAI should not pin defaults
    // for the full TTL after a one-off blip.
    geminiConfigDocGet.mockRejectedValueOnce(
      new Error('Firestore unavailable')
    );
    geminiConfigDocGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({
        config: {
          advancedModel: 'gemini-2.5-pro',
          standardModel: 'gemini-2.5-flash',
        },
      }),
    });

    const first = await __getGeminiModelConfig(db);
    const second = await __getGeminiModelConfig(db);

    // First returns defaults (caught), second retries and succeeds.
    expect(first.advancedModel).not.toBe('gemini-2.5-pro');
    expect(second.advancedModel).toBe('gemini-2.5-pro');
    expect(geminiConfigDocGet).toHaveBeenCalledTimes(2);
  });
});

describe('getGeminiModelConfig usedFallback flag', () => {
  // Locks in the silent-failure-hunter contract from PR #1597 review: when the
  // Firestore read for admin model overrides throws (brownout / outage), the
  // function returns hardcoded defaults AND sets `usedFallback: true` so the
  // client can surface a one-time admin notice. Without the flag, regressions
  // in admin-configured AI quality are invisible.
  //
  // Uses an isolated `buildDb` rather than the shared scaffolding so the
  // assertions don't depend on global mock state. Resets the module cache
  // between cases so a successful read from one case doesn't satisfy the
  // throw-path read in the next.

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const buildDb = (
    geminiDocBehavior: 'success-with-overrides' | 'success-empty' | 'throws'
  ): any => ({
    collection: vi.fn((name: string) => {
      if (name !== 'global_permissions') {
        throw new Error(`Unexpected collection access: ${name}`);
      }
      return {
        doc: vi.fn((docId: string) => {
          if (docId !== 'gemini-functions') {
            throw new Error(`Unexpected doc access: ${docId}`);
          }
          return {
            get: vi.fn(() => {
              if (geminiDocBehavior === 'throws') {
                return Promise.reject(
                  new Error('Firestore unavailable (simulated brownout)')
                );
              }
              if (geminiDocBehavior === 'success-with-overrides') {
                return Promise.resolve({
                  data: () => ({
                    config: {
                      advancedModel: 'gemini-2.5-pro',
                      standardModel: 'gemini-2.5-flash',
                    },
                  }),
                });
              }
              // success-empty: doc exists but has no config
              return Promise.resolve({ data: () => ({}) });
            }),
          };
        }),
      };
    }),
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */

  beforeEach(() => {
    __resetGenerateWithAICaches();
  });

  it('sets usedFallback=true and returns defaults when the Firestore read throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    /* eslint-disable @typescript-eslint/no-unsafe-argument */
    const result = await __getGeminiModelConfig(buildDb('throws'));
    /* eslint-enable @typescript-eslint/no-unsafe-argument */

    expect(result.usedFallback).toBe(true);
    // Defaults must still be valid (non-empty) model names so generation can
    // proceed — the whole point of the fallback path is to keep AI working
    // during a Firestore brownout.
    expect(typeof result.advancedModel).toBe('string');
    expect(result.advancedModel.length).toBeGreaterThan(0);
    expect(typeof result.standardModel).toBe('string');
    expect(result.standardModel.length).toBeGreaterThan(0);

    // The log-only behavior is preserved alongside the new flag.
    expect(warnSpy).toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it('sets usedFallback=false when admin overrides load successfully', async () => {
    /* eslint-disable @typescript-eslint/no-unsafe-argument */
    const result = await __getGeminiModelConfig(
      buildDb('success-with-overrides')
    );
    /* eslint-enable @typescript-eslint/no-unsafe-argument */

    expect(result.usedFallback).toBe(false);
    expect(result.advancedModel).toBe('gemini-2.5-pro');
    expect(result.standardModel).toBe('gemini-2.5-flash');
  });

  it('sets usedFallback=false when the doc exists but carries no overrides', async () => {
    // No admin has tuned overrides yet — `cfg` is undefined and we fall
    // through to defaults. This is the steady-state for a fresh install
    // and must NOT trigger the fallback UI signal (which is reserved for
    // actual Firestore read failures).
    /* eslint-disable @typescript-eslint/no-unsafe-argument */
    const result = await __getGeminiModelConfig(buildDb('success-empty'));
    /* eslint-enable @typescript-eslint/no-unsafe-argument */

    expect(result.usedFallback).toBe(false);
  });
});

describe('index barrel — deployed export set', () => {
  // The barrel is the single source of truth for which Cloud Functions are
  // deployed. Renaming/removing an export silently re-targets or DELETES a
  // live deploy target, so the full set is pinned here. Adding a function
  // means adding its name below (and a re-export line in index.ts).
  //
  // The two `__`-prefixed entries are test-only introspection helpers, not
  // deploy targets — they're still exported from the barrel, so they're
  // included to keep the set exact.
  const EXPECTED_EXPORTS = [
    // ClassLink roster
    'getClassLinkRosterV1',
    'classlinkRosterSync',
    'refreshMyClassesV1',
    'verifiedClassesFill',
    // AI generation + test-only validators/introspection
    'generateWithAI',
    'generateVideoActivity',
    'transcribeVideoWithGemini',
    'translateQuizV1',
    'translateResponseV1',
    'transcribeSpeechV1',
    'tidyDictationV1',
    'getSpeechToTextAccessV1',
    'generateGuidedLearning',
    'getAiProviderStatusV1',
    'draftGuidedLearningStepTextV1',
    'validateAndBucketVideoQuestions',
    'validateAndBucketQuizQuestions',
    '__resetGenerateWithAICaches',
    '__getCachedAdminStatus',
    '__getGeminiModelConfig',
    '__resolveCallerIsAdmin',
    '__isVerifiedBetaMember',
    // External-content proxy
    'fetchExternalProxy',
    'checkUrlCompatibility',
    // Activity Wall archive
    'sweepActivityWallArchives',
    'archiveActivityWallSubmissionOnUpdate',
    'archiveActivityWallSubmissionOnCreate',
    'fetchLinkPreview',
    'fetchImportImage',
    'submitLunchCountV1',
    'fetchImportPageV1',
    'archiveProjectUploadOnCreate',
    'sweepProjectUploadArchives',
    'archiveQuizMediaArtifact',
    'sweepStuckQuizArchives',
    'synthesizeQuizAudioV1',
    'synthesizeGuidedLearningNarrationV1',
    'extractQuizFromDocumentV1',
    'extractStimulusReadAloudTextV1',
    'getQuizArtifactPlaybackUrl',
    // Handwritten paper answers: transcription worker, retry and sweeps
    'transcribePaperWrittenPageV1',
    'retryPaperTranscriptionV1',
    'sweepPaperTranscriptionJobs',
    'sweepPaperWrittenCrops',
    'archivePaperKeptPagesV1',
    'getPaperWrittenCropV1',
    'getPaperPageV1',
    'updatePaperTranscriptV1',
    'setPaperBubbleAnswerV1',
    'applyPaperNewerScanV1',
    'transcribePaperBlankV1',
    // Org-admin media review & compliance delete
    'listQuizMediaForOrgAdmin',
    'lookupSpeakReferencesV1',
    'hearSpeakIpaV1',
    'listSpeakWordsToCheckV1',
    'deleteQuizMediaForOrgAdmin',
    // Admin analytics endpoint
    'adminAnalytics',
    // Student identity
    'studentLoginV1',
    'getAssignmentPseudonymV1',
    'getStudentClassDirectoryV1',
    'reportStudentLoadIssueV1',
    'reportTransactionFailureV1',
    'getPseudonymsForAssignmentV1',
    'getGradebookRosterV1',
    'getCaseloadV1',
    'getCaseloadStudentV1',
    'getCaseloadWorkV1',
    'getSupportStaffStatusV1',
    'listSupportNotesV1',
    'saveSupportNoteV1',
    'getSupportNotesUnreadV1',
    'editSupportNoteV1',
    'deleteSupportNoteV1',
    'getSupportNotesLatestV1',
    'caseloadReopenV1',
    'caseloadUnlockAttemptV1',
    'caseloadPauseAttemptV1',
    'caseloadEndAttemptV1',
    'caseloadAddTimeV1',
    'getCaseloadLiveV1',
    'getCaseloadNowV1',
    'getCaseloadPaperCopyV1',
    'saveCaseloadPaperCopyV1',
    'caseloadStartAttemptV1',
    'setCaseloadStartHoldV1',
    'startHeldStudentV1',
    'checkStartHoldV1',
    'commitRosterPinIndexV1',
    'controlSubAssignmentV1',
    'commitProjectGroupsV1',
    'submitProjectGroupV1',
    'pinLoginV1',
    'claimPaperResponseV1',
    'releasePaperResponseV1',
    // Individual assignment targeting (M17 A2 / A2b)
    'setAssignmentTargetsV1',
    // Professional Learning progress
    'plProgressV1',
    'plPublishModuleV1',
    'plModuleReportV1',
    'plPathReportV1',
    'plDistrictReportV1',
    'plEventCodesV1',
    'plGrantAttemptV1',
    'plAssignedEmails',
    'plLearningReminders',
    'plRemindNotFinishedV1',
    'plFoldQuizSession',
    'plFoldVideoSession',
    'plFoldGuidedSession',
    'plFoldMiniAppSession',
    'plFoldFlashcardSession',
    'plStaffQuizResponse',
    'plStaffVideoResponse',
    'plStaffGuidedResponse',
    'plStaffMiniAppResponse',
    'plStaffFlashcardProgress',
    // Quiz passwords
    'setQuizPasswordsV1',
    'unlockQuizWithPasswordV1',
    // Paper answer sheets (Increment 2 + Q34 pointers)
    'importPaperResponsesV1',
    'publishPaperResultsV1',
    'paperRewordSyncV1',
    'cleanupPaperRewordLog',
    // Paper answer sheets, delegated to a PLC teammate (read path)
    'getTeammatePrintContextV1',
    'createTeammatePaperBatchV1',
    'withdrawTeammatePaperBatchV1',
    'cleanupQuizAssignmentPointers',
    'cleanupVideoActivityAssignmentPointers',
    'cleanupGuidedLearningAssignmentPointers',
    'cleanupMiniAppAssignmentPointers',
    'cleanupFlashcardAssignmentPointers',
    'cleanupWritingAssignmentPointers',
    // Writing assignment
    'assignWritingV1',
    'deleteWritingSessionV1',
    'endWritingSessionV1',
    'updateWritingSessionV1',
    'cleanupWritingSessionData',
    'openWritingV1',
    'turnInWritingV1',
    'takeBackWritingV1',
    'turnInTimedWritingV1',
    'returnWritingV1',
    'returnWritingForRevisionV1',
    'saveWritingFeedbackV1',
    'setWritingResultsV1',
    'purgeWritingLogs',
    'purgeSupportStaffYear',
    'saveStudentVersionV1',
    'removeStudentVersionV1',
    'chooseStudentVersionV1',
    'listStudentVersionsV1',
    'getStudentVersionQuestionsV1',
    'getMyStudentVersionsV1',
    'markStudentVersionSessionV1',
    'getSupportAccommodationsV1',
    'saveSupportAccommodationsV1',
    'setWritingPeerReviewV1',
    'writingPeerReviewV1',
    // Substitute shares
    'launchSubAssignmentV1',
    'loadSubShareFilesV1',
    // Flashcards Check submission
    'submitFlashcardCheckV1',
    'recordFlashcardCheckRatingsV1',
    'reopenFlashcardCheckV1',
    'submitMiniAppResultV1',
    'publishMiniAppScoresV1',
    'setMiniAppStudentResultsV1',
    'resolveFlashcardFlagV1',
    'rescoreFlashcardCheckV1',
    // Shared board Activity Wall editing
    'saveSharedActivityWallV1',
    // Video Activity answer key
    'checkVideoActivityAnswerV1',
    'scrubVideoActivitySessionKeyV1',
    // Quiz score on submit
    'scoreQuizOnSubmitV1',
    'getMyQuizAttemptsV1',
    'getMyPreviousAnswersV1',
    'deleteQuizAttemptV1',
    'mergeQuizAssignmentsV1',
    // Review self-paced game
    'checkQuizGameAnswerV1',
    // Bank-slot quiz draws
    'drawQuizBankQuestionsV1',
    // Organizations
    'createOrganizationInvites',
    'claimOrganizationInvite',
    'resolveOrgForUser',
    'organizationMembersSync',
    'organizationMemberCounters',
    'organizationBuildingCounters',
    'resetOrganizationUserPassword',
    'deleteOrganizationUser',
    'featurePermissionsMirror',
    'globalPermissionsMirror',
    'setPreviewOptInV1',
    'recordPreviewUseV1',
    'recordTourPromptsV1',
    'getPreviewUsageV1',
    'startViewAsSessionV1',
    'updateViewAsSessionV1',
    'revertViewAsChangeV1',
    'startViewAsStudentV1',
    'getViewAsDriveTokenV1',
    'getOrgUserActivity',
    'getActiveStudentsV1',
    'addSupportStaffCaseloadV1',
    'findSupportStaffStudentsV1',
    'suggestSupportStaffCaseloadV1',
    'listSupportStaffCaseloadV1',
    'listSupportStaffRequestsV1',
    'removeSupportStaffCaseloadV1',
    'respondSupportStaffRequestsV1',
    'setSupportStaffNoticeV1',
    'syncSupportStaffCaseloads',
    // PLC invites / rollout emails
    'plcInvitationEmail',
    'rolloutRequestEmail',
    // Synced groups (share-id entry points)
    'joinSyncedQuizGroup',
    'leaveSyncedQuizGroup',
    'joinSyncedVideoActivityGroup',
    'leaveSyncedVideoActivityGroup',
    // PLC sync joins
    'joinPlcQuizSyncGroup',
    'joinPlcAssignmentSyncGroup',
    'joinPlcVideoActivitySyncGroup',
    // PLC clean-detach (Wave 4, §5.3)
    'detachPlcSyncLinkage',
    // PLC nightly GC sweep (Wave 4, §5.3/§3.4/§3.1/§3.3)
    'gcPlcOrphans',
    // PLC opt-in weekly digest (Wave 4, §5/§8/§2.3)
    'plcWeeklyDigest',
    'groupReminderEmails',
    'prepareQuizReadAloudV1',
    // PLC analytics rollup + migration + discovery mirror
    'markPlcAssessmentDirtyOnSession',
    'markPlcAssessmentDirtyOnResponse',
    'markPlcAssessmentDirtyOnVideoSession',
    'markPlcAssessmentDirtyOnVideoResponse',
    'markPlcAssessmentDirtyOnFlashcardSession',
    'markPlcAssessmentDirtyOnFlashcardProgress',
    'markPlcAssessmentDirtyOnFlashcardSet',
    'recomputePlcAssessments',
    'pollCodePointer',
    'resolvePollCodeV1',
    'mintPollCodeV1',
    'claimPollCodeV1',
    'guidedLearningLateRevealKey',
    // Gradebook grade index + student projection
    'gradeIndexQuizResponse',
    'gradeIndexVideoResponse',
    'gradeIndexGuidedLearningResponse',
    'gradeIndexFlashcardProgress',
    'gradeIndexProjectGrade',
    'gradeIndexMiniAppSubmission',
    'gradeIndexWallSubmission',
    'gradeIndexWritingResponse',
    'gradeIndexQuizSession',
    'gradeIndexVideoSession',
    'gradeIndexGuidedLearningSession',
    'gradeIndexFlashcardSession',
    'gradeIndexProjectRun',
    'gradeIndexMiniAppSession',
    'gradeIndexWallSession',
    'gradeIndexWritingSession',
    'gradeIndexQuizKey',
    'gradeIndexQuizAssignment',
    'gradeIndexVideoKey',
    'gradeIndexGuidedLearningAssignment',
    'gradeIndexProjectGroup',
    'gradeIndexStudentPointer',
    'gradeIndexProjection',
    'gradeIndexMark',
    'gradeIndexColumn',
    'gradeIndexClassSettings',
    'gradeIndexConfig',
    'gradeIndexPlcConfig',
    'gradeIndexDistrictConfig',
    'gradeIndexRecompute',
    'quizAttemptGradeWrite',
    'migratePlcs',
    'mirrorPlcIndex',
    'cascadePlcDeleteV1',
    'stampPlcSeatsOnQuizHeaderDelete',
    'stampPlcSeatsOnAssignmentHeaderDelete',
    'stampPlcSeatsOnVideoHeaderDelete',
    'createBuildingGroupV1',
    'syncBuildingGroupV1',
    'syncedBankOwnerRegistry',
    'onUserProfileBuildingsChangedV1',
    'plcMembershipV1',
    'plcContentWriteV1',
    'plcNotesWriteV1',
    'plcSettingsV1',
    'plcTeamItemsV1',
    'orgAdminV1',
    'shareMembershipV1',
    'setPlcNormingFlagV1',
    'finalizePlcRecordingV1',
    'deletePlcRecordingAudioV1',
    'finalizeStalePlcRecordings',
    'sweepPlcRecordingAudio',
    'onPlcMeetingSegmentUploaded',
    'cleanupPlcNormingOnMembership',
    'cleanupPlcNormingOnResponseDelete',
    'cleanupPlcNormingOnSessionDelete',
    'requestPlcMeetingNotesV1',
    'resolvePlcMeetingNotesDraftV1',
    'runPlcMeetingNotesJob',
    'plcGoalCoachV1',
    'importConvertV1',
    'writeWebTourTextV1',
    'generateHelpDetailsV1',
    'freshserviceV1',
    'webToursListV1',
    'webTourLoadV1',
    'webTourRunV1',
    'tourPublicStepsV1',
    'tourPublicLinkGuard',
    'tourPublicLinkStartV1',
    'tourRunCounter',
    'schoologyImportStatusV1',
    'schoologyImportInboxV1',
    'schoologyImportInboxCleanup',
    'importStatusV1',
    'importInboxV1',
    'focusStatusV1',
    'focusReportV1',
    // Dev-only prod → dev materials sync
    'syncMyMaterialsFromProdV1',
    'devSyncExportV1',
    'syncConfigFromProdV1',
    'gradebookDemoV1',
    // Guided Learning Storage slide GC
    'gcGuidedLearningMedia',
    'gcBuildingGuidedLearningMedia',
    'releaseGuidedLearningMediaV1',
    'gcGuidedLearningMediaSweep',
    'glBuildingIndexMirror',
    'glTourSnapshots',
    'webTourCleanup',
    'sharedBoardItemsCleanup',
    'tourAnchorApi',
    'tourAnchorBatchTrigger',
    'tourAnchorSweep',
    'rebuildGlBuildingIndexV1',
    // Admin analytics snapshot + maintenance
    'recomputeAdminAnalytics',
    'expireSubShares',
    // Focus sessions (Chrome extension FS3)
    'focusStartV1',
    'focusExtendV1',
    'focusReleaseV1',
    'focusAddSiteV1',
    'focusEndV1',
    'focusOpenV1',
    'focusPanelV1',
    'focusSweepSessions',
    'saveCourseV1',
    'courseRosterDeleted',
    'addSupportStaffV1',
    'removeSupportStaffV1',
    'listSupportStaffV1',
    'suggestSupportStaffStudentsV1',
    'listSupportStaffLogV1',
    'supportStaffRosterDeleted',
    'expireActivityWallShares',
    'finalizeIdleQuizAttempts',
    'finalizeExpiredQuizAttempts',
    'queueVideoClassTurnIns',
    'queueQuizTurnIns',
    'queueGuidedLearningTurnIns',
    'queueVideoRunTurnIns',
    'sweepVideoClassTurnIns',
    // Google / Spotify OAuth
    'exchangeGoogleAuthCode',
    'refreshGoogleAccessToken',
    'revokeGoogleRefreshToken',
    // Google Tasks sync for team action items
    'syncGoogleTasksOnNoteWrite',
    'syncGoogleTasksOnDocWrite',
    'setGoogleTasksSyncV1',
    'getGoogleTasksSyncStatusV1',
    'pullGoogleTasksStatusV1',
    'exchangeSpotifyAuthCode',
    'refreshSpotifyAccessToken',
    'revokeSpotifyAuth',
    // Classroom add-on
    'classroomAddonLoginV1',
    'createClassroomAttachment',
    'verifyClassroomTeacherV1',
    'assignToClassroomV1',
    'linkClassroomCourse',
    'unlinkClassroomCourse',
    'pushClassroomGradesForAssignment',
    'pushClassroomFinalGradesForAssignment',
    // Schoology LTI
    'ltiJwks',
    'ltiLogin',
    'ltiLaunch',
    'ltiExchange',
    'ltiSignDeepLinkResponseV1',
    'ltiPushGradesForAssignmentV1',
    'ltiResolveNamesForAssignmentV1',
    'linkLtiCourseV1',
    'ltiSuggestClassLinkMatchV1',
    'ltiLinkSectionByUrlV1',
    'ltiFindSchoologySectionsV1',
    'ltiUnlinkSectionV1',
    'ltiToolColumnCategoriesV1',
    'ltiCreateToolColumnCategoriesV1',
    'ltiPushToolColumnV1',
    'ltiDeleteToolColumnsV1',
    // Claude connector
    'mcpServer',
    'mcpOAuth',
    'mcpAuthorizeV1',
    'revokeMcpGrantV1',
    'claudePictureSweep',
  ] as const;

  it('exports exactly the expected identifier set', () => {
    expect(Object.keys(barrel).sort()).toEqual([...EXPECTED_EXPORTS].sort());
  });

  it('re-exports the new detachPlcSyncLinkage function', () => {
    // Wave-4 acceptance: the clean-detach callable is wired into the barrel
    // so `firebase deploy --only functions` ships it.
    expect(barrel).toHaveProperty('detachPlcSyncLinkage');
    expect(barrel.detachPlcSyncLinkage).toBeDefined();
  });

  it('re-exports the new gcPlcOrphans scheduled function', () => {
    // Wave-4 acceptance: the nightly GC sweep is wired into the barrel so
    // `firebase deploy --only functions` ships its schedule.
    expect(barrel).toHaveProperty('gcPlcOrphans');
    expect(barrel.gcPlcOrphans).toBeDefined();
  });

  it('re-exports the new plcWeeklyDigest scheduled function', () => {
    // Wave-4 acceptance: the opt-in weekly digest is wired into the barrel so
    // `firebase deploy --only functions` ships its schedule.
    expect(barrel).toHaveProperty('plcWeeklyDigest');
    expect(barrel.plcWeeklyDigest).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// generateVideoActivity — accessLevel enforcement (regression test)
// ---------------------------------------------------------------------------
// Bug: before the fix, generateVideoActivity only checked `enabled: false`
// from the `global_permissions/gemini-functions` doc. It did NOT check the
// `accessLevel` field, so a non-admin teacher could bypass an admin-only or
// beta restriction by calling generateVideoActivity instead of generateWithAI.
//
// Fix: read globalPerm outside the usage-counter transaction and throw
// `permission-denied` when accessLevel === 'admin' (and the caller is not an
// admin) or when accessLevel === 'beta' and the caller is not in betaUsers.
// ---------------------------------------------------------------------------
describe('generateVideoActivity — accessLevel enforcement', () => {
  // Minimal valid YouTube URL and type counts so input validation passes
  // before we reach the permission check under test.
  const VALID_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const VALID_DATA = { url: VALID_URL, questionCount: 3 };
  const NON_ADMIN_AUTH = {
    uid: 'uid-teacher-1',
    token: { email: 'teacher@school.org', email_verified: true },
  };
  // Same email as an admins/{email} doc, but unverified — simulates an
  // attacker self-reporting a real admin's address at email/password sign-up.
  const UNVERIFIED_ADMIN_AUTH = {
    uid: 'uid-attacker-1',
    token: { email: 'admin@school.org', email_verified: false },
  };

  const handler = generateVideoActivity as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    __resetGenerateWithAICaches();
    // Default: gemini-functions doc does not exist → no restrictions.
    geminiConfigDocGet.mockResolvedValue({
      exists: false,
      data: () => undefined as Record<string, unknown> | undefined,
    });
  });

  it('counts an admin call in ai_usage without a limit check', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    await handler(VALID_DATA, {
      auth: {
        uid: 'uid-admin-1',
        token: { email: 'admin@school.org', email_verified: true },
      },
    }).catch(() => undefined);
    const today = new Date().toISOString().split('T')[0];
    const written = transactionSet.mock.calls.map(
      (c) => (c[0] as { path: string }).path
    );
    expect(written).toContain(
      `ai_usage/uid-admin-1_video-activity-ai_${today}`
    );
  });

  it('throws permission-denied for non-admin when accessLevel is "admin"', async () => {
    // Arrange: global permission restricts Gemini to admins only.
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    // Act / Assert: non-admin teacher must be rejected.
    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'Gemini functions are currently restricted to administrators.'
    );
    // The permission gate must short-circuit before the AI call.
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied when the caller is below the minTier on gemini-functions', async () => {
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'public',
        minTier: 'internal',
      }),
    });
    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'You do not have access to Gemini functions.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied for non-beta user when accessLevel is "beta"', async () => {
    // Arrange: global permission restricts Gemini to beta users.
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'beta',
        betaUsers: ['beta@school.org'],
      }),
    });

    // teacher@school.org is NOT in betaUsers → must be rejected.
    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'You do not have access to Gemini beta functions.'
    );
    // The permission gate must short-circuit before the AI call.
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('does not throw for a beta user when accessLevel is "beta"', async () => {
    // Arrange: caller is in betaUsers — should pass the accessLevel gate.
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'beta',
        betaUsers: ['teacher@school.org'],
      }),
    });

    // The mocked Gemini call rejects afterwards; what matters is that the gate let it through.
    const err = await handler(VALID_DATA, { auth: NON_ADMIN_AUTH }).then(
      () => null,
      (e: unknown) => e as Error
    );

    expect(err?.name).not.toBe('permission-denied');
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it('does not throw accessLevel errors for an admin regardless of accessLevel setting', async () => {
    // Arrange: caller is an admin; even with accessLevel === 'admin' the
    // admin check short-circuits and skips the permission gate entirely.
    mockFirestoreState.admins.add('teacher@school.org');
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    await handler(VALID_DATA, { auth: NON_ADMIN_AUTH }).catch(() => undefined);

    // Regression guard: an admin caller reaches the real `ai.models
    // .generateContent(...)` call in `generateVideoActivity` (aiGeneration.ts)
    // with no gates in between. Without mocking `@google/genai`, this test
    // makes a REAL network call to the Generative Language API — normally
    // rejected fast with an invalid-key error, but under CPU/network
    // contention that round-trip can exceed the test timeout, producing
    // flaky failures. Asserting on the mock's call arguments proves the
    // handler took the code path that used to hit the network, without ever
    // actually reaching it.
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const [call] = generateContentMock.mock.calls[0] as unknown as [
      { contents: { role: string; parts: unknown[] }[] },
    ];
    expect(call.contents[0].parts[1]).toEqual({
      fileData: { fileUri: VALID_URL, mimeType: 'video/mp4' },
    });
  });

  // SECURITY: before the fix, this handler looked up `admins/{email}` with
  // the caller's self-reported, unverified email instead of the shared
  // `resolveCallerIsAdmin` gate that `generateWithAI` already uses — letting
  // an attacker who signs up with a spoofed, unverified admin email bypass
  // the accessLevel: 'admin' restriction entirely.
  it('SECURITY: does not grant admin bypass for an unverified self-reported admin email', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    await expect(
      handler(VALID_DATA, { auth: UNVERIFIED_ADMIN_AUTH })
    ).rejects.toThrow(
      'Gemini functions are currently restricted to administrators.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// generateWithAI — specificFeatureId accessLevel enforcement (regression test)
// ---------------------------------------------------------------------------
// Bug: the `if (specificFeatureId)` branch (global_permissions/{featureId})
// only checked the per-feature daily usage limit — it never checked
// `enabled`, `accessLevel`, or `betaUsers`, so a disabled, admin-only, or
// beta-restricted feature was reachable by calling `generateWithAI` directly,
// bypassing the client-side `canAccessFeature` gate.
//
// Fix: mirror the existing global `gemini-functions` enforcement (enabled →
// admin → beta/betaUsers) inside the `specPermDoc.exists` branch.
//
// Unlike `generateVideoActivity`/`transcribeVideoWithGemini` (whose
// accessLevel checks run BEFORE their own transaction), `generateWithAI`
// does its usage-counter reads and its permission checks inside one
// `db.runTransaction` call. The shared `mockFirestore`/`runTransactionMock`
// used elsewhere in this file don't give `ai_usage` a `.doc()` method or
// route `transaction.get(ref)` by the ref passed in (several other tests
// rely on that current behavior), so this block installs its own minimal
// `admin.firestore()` stand-in per test rather than reusing those mocks.
// ---------------------------------------------------------------------------
describe('generateWithAI — specificFeatureId accessLevel enforcement', () => {
  const NON_ADMIN_AUTH = {
    uid: 'uid-teacher-1',
    token: { email: 'teacher@school.org', email_verified: true },
  };
  // Same email as a betaUsers entry, but unverified — simulates an attacker
  // self-reporting a real beta tester's address at email/password sign-up.
  const UNVERIFIED_BETA_AUTH = {
    uid: 'uid-attacker-1',
    token: { email: 'beta@school.org', email_verified: false },
  };
  const MINI_APP_DATA = {
    type: 'mini-app',
    source: 'mini-app',
    prompt: 'Build a flashcard app.',
  };

  const handler = generateWithAI as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<unknown>;

  interface PermDoc {
    enabled: boolean;
    accessLevel: 'admin' | 'beta' | 'public';
    betaUsers?: string[];
    minTier?: string;
    buildings?: string[];
  }

  // Covers exactly what generateWithAI's usage-tracking transaction touches:
  // the ai_usage counters (always "doesn't exist yet", so no limit is ever
  // hit) and whichever `global_permissions` docs it reads — `gemini-functions`
  // (the global gate) plus the request's own `specificFeatureId`. Also backs
  // `resolveCallerIsAdmin`'s `admins/{email}` lookup (outside the
  // transaction) — every caller in this describe block is a non-admin.
  function makeDb(
    globalPermissions: Record<string, PermDoc | undefined>,
    selectedBuildings?: string[]
  ) {
    const notFound = { exists: false, data: () => undefined };
    return {
      doc: (path: string) => ({
        get: () =>
          Promise.resolve(
            selectedBuildings && path.endsWith('/userProfile/profile')
              ? { exists: true, data: () => ({ selectedBuildings }) }
              : notFound
          ),
      }),
      collection: (name: string) => {
        if (name === 'ai_usage') {
          return { doc: () => ({ get: () => Promise.resolve(notFound) }) };
        }
        if (name === 'admins') {
          return { doc: () => ({ get: () => Promise.resolve(notFound) }) };
        }
        if (name === 'global_permissions') {
          return {
            doc: (id: string) => ({
              get: () => {
                const perm = globalPermissions[id];
                return Promise.resolve(
                  perm ? { exists: true, data: () => perm } : notFound
                );
              },
            }),
          };
        }
        throw new Error(`makeDb: unexpected collection "${name}"`);
      },
      runTransaction: (
        callback: (tx: {
          get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
          set: () => void;
        }) => unknown
      ) =>
        Promise.resolve(
          callback({ get: (ref) => ref.get(), set: () => undefined })
        ),
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    __resetGenerateWithAICaches();
  });

  it('throws permission-denied when mini-app-ai is disabled', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'mini-app-ai': { enabled: false, accessLevel: 'public' },
      }) as unknown as admin.firestore.Firestore
    );

    await expect(
      handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH })
    ).rejects.toThrow('mini-app-ai is currently disabled by an administrator.');
  });

  it('throws permission-denied for a non-admin when mini-app-ai is admin-only', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'mini-app-ai': { enabled: true, accessLevel: 'admin' },
      }) as unknown as admin.firestore.Firestore
    );

    await expect(
      handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH })
    ).rejects.toThrow('mini-app-ai is currently restricted to administrators.');
  });

  it('throws permission-denied for a non-beta user when mini-app-ai is beta-restricted', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'mini-app-ai': {
          enabled: true,
          accessLevel: 'beta',
          betaUsers: ['beta@school.org'],
        },
      }) as unknown as admin.firestore.Firestore
    );

    await expect(
      handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH })
    ).rejects.toThrow(
      'You do not have access to the mini-app-ai beta feature.'
    );
  });

  it('does not throw permission-denied for a beta user included in mini-app-ai betaUsers', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'mini-app-ai': {
          enabled: true,
          accessLevel: 'beta',
          betaUsers: ['teacher@school.org'],
        },
      }) as unknown as admin.firestore.Firestore
    );

    // Clears the accessLevel gate, then fails downstream (the real Gemini
    // call is mocked to reject) — this only confirms it wasn't rejected by
    // the accessLevel gate itself, mirroring the `generateVideoActivity`
    // "does not throw for a beta user" regression test above.
    const err = await handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH }).then(
      () => null,
      (e: unknown) => e as Error
    );
    expect(err).toBeInstanceOf(Error);
    expect(err?.name).not.toBe('permission-denied');
  });

  it('throws permission-denied when mini-app-ai is limited to buildings the teacher has not picked', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb(
        {
          'mini-app-ai': {
            enabled: true,
            accessLevel: 'public',
            buildings: ['high'],
          },
        },
        ['middle']
      ) as unknown as admin.firestore.Firestore
    );
    await expect(
      handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH })
    ).rejects.toThrow('You do not have access to mini-app-ai.');
  });

  it('lets a teacher through when one of their buildings matches, including a legacy id', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb(
        {
          'mini-app-ai': {
            enabled: true,
            accessLevel: 'public',
            buildings: ['orono-high-school'],
          },
        },
        ['high']
      ) as unknown as admin.firestore.Firestore
    );
    const err = await handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH }).then(
      () => null,
      (e: unknown) => e as Error
    );
    expect(err?.message).not.toMatch(/access|restricted|disabled/);
  });

  it('throws permission-denied when the teacher is below the minTier on gemini-functions', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'gemini-functions': {
          enabled: true,
          accessLevel: 'public',
          minTier: 'internal',
        },
      }) as unknown as admin.firestore.Firestore
    );
    await expect(
      handler(MINI_APP_DATA, { auth: NON_ADMIN_AUTH })
    ).rejects.toThrow('You do not have access to Gemini functions.');
  });

  it('lets an internal-domain teacher through a minTier internal doc', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'gemini-functions': {
          enabled: true,
          accessLevel: 'public',
          minTier: 'internal',
        },
        'mini-app-ai': {
          enabled: true,
          accessLevel: 'public',
          minTier: 'internal',
        },
      }) as unknown as admin.firestore.Firestore
    );
    const err = await handler(MINI_APP_DATA, {
      auth: {
        uid: 'uid-teacher-2',
        token: { email: 'teacher@orono.k12.mn.us', email_verified: true },
      },
    }).then(
      () => null,
      (e: unknown) => e as Error
    );
    expect(err?.message).not.toMatch(/access|restricted|disabled/);
  });

  it('SECURITY: does not grant beta access for an unverified self-reported beta email', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({
        'mini-app-ai': {
          enabled: true,
          accessLevel: 'beta',
          betaUsers: ['beta@school.org'],
        },
      }) as unknown as admin.firestore.Firestore
    );

    await expect(
      handler(MINI_APP_DATA, { auth: UNVERIFIED_BETA_AUTH })
    ).rejects.toThrow(
      'You do not have access to the mini-app-ai beta feature.'
    );
  });

  it('lets a non-admin use Edit with AI', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({}) as unknown as admin.firestore.Firestore
    );

    const err = await handler(
      { ...MINI_APP_DATA, source: 'mini-app', html: '<html>v1</html>' },
      { auth: NON_ADMIN_AUTH }
    ).then(
      () => null,
      (e: unknown) => e as Error
    );
    expect(err).toBeInstanceOf(Error);
    expect(err?.name).not.toBe('permission-denied');
  });

  it('does not check accessLevel when no doc exists for a public-by-default feature', async () => {
    vi.mocked(admin.firestore).mockReturnValueOnce(
      makeDb({}) as unknown as admin.firestore.Firestore
    );

    const err = await handler(
      { ...MINI_APP_DATA, source: 'mini-app' },
      { auth: NON_ADMIN_AUTH }
    ).then(
      () => null,
      (e: unknown) => e as Error
    );
    expect(err).toBeInstanceOf(Error);
    expect(err?.name).not.toBe('permission-denied');
  });
});

// ---------------------------------------------------------------------------
// transcribeVideoWithGemini — gated behind
// `global_permissions/video-activity-audio-transcription`. Mirrors the
// `generateVideoActivity — accessLevel enforcement` block above, but targets
// the audio-transcription permission doc (via `audioTranscriptionPermDocGet`)
// instead of `gemini-functions`.
// ---------------------------------------------------------------------------
describe('transcribeVideoWithGemini', () => {
  // Minimal valid YouTube URL + typeCounts so input validation passes once
  // the caller clears every permission gate. Note: unlike
  // `generateVideoActivity`, this handler reads `typeCounts` directly with
  // no legacy `questionCount` fallback, so `typeCounts` must be populated.
  const VALID_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const VALID_DATA = { url: VALID_URL, typeCounts: { MC: 3 } };
  const NON_ADMIN_AUTH = {
    uid: 'uid-teacher-1',
    token: { email: 'teacher@school.org', email_verified: true },
  };
  const ADMIN_AUTH = {
    uid: 'uid-admin-1',
    token: { email: 'admin@school.org', email_verified: true },
  };
  // Same email as an admins/{email} doc, but unverified — simulates an
  // attacker self-reporting a real admin's address at email/password sign-up.
  const UNVERIFIED_ADMIN_AUTH = {
    uid: 'uid-attacker-1',
    token: { email: 'admin@school.org', email_verified: false },
  };

  const handler = transcribeVideoWithGemini as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    __resetGenerateWithAICaches();
    // Default: permission doc does not exist → feature not enabled.
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: false,
      data: () => undefined as Record<string, unknown> | undefined,
    });
    geminiConfigDocGet.mockResolvedValue({
      exists: false,
      data: () => undefined as Record<string, unknown> | undefined,
    });
  });

  it('throws unauthenticated when there is no auth context', async () => {
    await expect(handler(VALID_DATA, {})).rejects.toThrow(
      'The function must be called while authenticated.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws invalid-argument when the authenticated user has no email', async () => {
    await expect(
      handler(VALID_DATA, {
        auth: { uid: 'uid-no-email', token: {} },
      })
    ).rejects.toThrow('User must have an email associated with their account.');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied when the permission doc does not exist', async () => {
    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'Gemini audio transcription is not enabled. An administrator must enable it in Feature Permissions.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('refuses everyone, admins included, while gemini-functions is switched off', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ enabled: true, accessLevel: 'public' }),
    });
    geminiConfigDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ enabled: false }),
    });
    await expect(handler(VALID_DATA, { auth: ADMIN_AUTH })).rejects.toThrow(
      'Gemini functions are currently disabled by an administrator.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied when the caller is below the minTier', async () => {
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'public',
        minTier: 'internal',
      }),
    });
    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'You do not have access to Gemini audio transcription.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('counts an admin transcription in ai_usage without a limit check', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({ enabled: true, accessLevel: 'admin' }),
    });
    await handler(VALID_DATA, { auth: ADMIN_AUTH }).catch(() => undefined);
    const today = new Date().toISOString().split('T')[0];
    const written = transactionSet.mock.calls.map(
      (c) => (c[0] as { path: string }).path
    );
    expect(written).toContain(
      `ai_usage/uid-admin-1_video-activity-audio-transcription_${today}`
    );
  });

  it('throws permission-denied when the feature is disabled', async () => {
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: false,
        accessLevel: 'public',
      }),
    });

    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'Gemini audio transcription is currently disabled.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied for a non-admin when accessLevel is "admin"', async () => {
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'Gemini audio transcription is restricted to administrators.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied for a non-beta user when accessLevel is "beta"', async () => {
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'beta',
        betaUsers: ['beta@school.org'],
      }),
    });

    await expect(handler(VALID_DATA, { auth: NON_ADMIN_AUTH })).rejects.toThrow(
      'You do not have access to Gemini audio transcription.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('reaches the AI call for an admin caller with a valid URL and the feature enabled', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    // Admins skip the rate-limit transaction entirely, so this reaches the
    // real `ai.models.generateContent(...)` call (mocked, network-free).
    // `generateContentMock`'s default rejection means the handler still
    // throws an unrelated `internal` error afterward — swallow it so the
    // assertion targets what actually reached the AI call (the call
    // arguments), not the incidental shape of that downstream failure.
    await handler(VALID_DATA, { auth: ADMIN_AUTH }).catch(() => undefined);

    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const [call] = generateContentMock.mock.calls[0] as unknown as [
      {
        model: string;
        contents: { role: string; parts: unknown[] }[];
      },
    ];
    expect(call.model).toBe('gemini-3.5-flash-lite');
    expect(call.contents[0].parts[1]).toEqual({
      fileData: {
        fileUri: VALID_URL,
        mimeType: 'video/mp4',
      },
    });
  });

  it('throws invalid-argument for an unparseable video URL', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    await expect(
      handler(
        { url: 'https://example.com/not-a-video', typeCounts: { MC: 3 } },
        { auth: ADMIN_AUTH }
      )
    ).rejects.toThrow('Could not extract a video ID from the provided URL.');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  // SECURITY: before the fix, this handler looked up `admins/{email}` with
  // the caller's self-reported, unverified email instead of the shared
  // `resolveCallerIsAdmin` gate — letting an attacker who signs up with a
  // spoofed, unverified admin email bypass accessLevel: 'admin'.
  it('SECURITY: does not grant admin bypass for an unverified self-reported admin email', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    audioTranscriptionPermDocGet.mockResolvedValue({
      exists: true,
      data: () => ({
        enabled: true,
        accessLevel: 'admin',
        betaUsers: [],
      }),
    });

    await expect(
      handler(VALID_DATA, { auth: UNVERIFIED_ADMIN_AUTH })
    ).rejects.toThrow(
      'Gemini audio transcription is restricted to administrators.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// generateGuidedLearning — admin-only authoring tool with no `ai_usage` rate
// limit (see the docblock above the export in aiGeneration.ts). Every caller
// that reaches the AI call is necessarily an admin.
// ---------------------------------------------------------------------------
describe('generateGuidedLearning', () => {
  const NON_ADMIN_AUTH = {
    uid: 'uid-teacher-1',
    token: { email: 'teacher@school.org', email_verified: true },
  };
  const ADMIN_AUTH = {
    uid: 'uid-admin-1',
    token: { email: 'admin@school.org', email_verified: true },
  };
  // Same email as an admins/{email} doc, but unverified — simulates an
  // attacker self-reporting a real admin's address at email/password sign-up.
  const UNVERIFIED_ADMIN_AUTH = {
    uid: 'uid-attacker-1',
    token: { email: 'admin@school.org', email_verified: false },
  };
  const VALID_IMAGE = {
    base64: 'AAAAAAAAAAAAAAAAAAAAAAAA',
    mimeType: 'image/png',
  };

  const handler = generateGuidedLearning as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    __resetGenerateWithAICaches();
    geminiConfigDocGet.mockResolvedValue({
      exists: false,
      data: () => undefined as Record<string, unknown> | undefined,
    });
  });

  it('throws unauthenticated when there is no auth context', async () => {
    await expect(handler({ images: [VALID_IMAGE] }, {})).rejects.toThrow(
      'Must be authenticated to use this feature.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws invalid-argument when the authenticated user has no email', async () => {
    await expect(
      handler(
        { images: [VALID_IMAGE] },
        { auth: { uid: 'uid-no-email', token: {} } }
      )
    ).rejects.toThrow('Authenticated user must have an email address.');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws permission-denied for a non-admin caller', async () => {
    await expect(
      handler({ images: [VALID_IMAGE] }, { auth: NON_ADMIN_AUTH })
    ).rejects.toThrow('Admin access required to use AI generation.');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  // SECURITY: this handler is the only gate on an admin-only authoring tool
  // with no rate limit at all. Before the fix it looked up `admins/{email}`
  // with the caller's self-reported, unverified email instead of the shared
  // `resolveCallerIsAdmin` gate — letting an attacker who signs up with a
  // spoofed, unverified admin email get full, unmetered access.
  it('SECURITY: throws permission-denied for an unverified self-reported admin email', async () => {
    mockFirestoreState.admins.add('admin@school.org');

    await expect(
      handler({ images: [VALID_IMAGE] }, { auth: UNVERIFIED_ADMIN_AUTH })
    ).rejects.toThrow('Admin access required to use AI generation.');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws invalid-argument when no images are provided', async () => {
    mockFirestoreState.admins.add('admin@school.org');

    await expect(handler({ images: [] }, { auth: ADMIN_AUTH })).rejects.toThrow(
      'At least one image is required.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('throws invalid-argument for more than 10 images', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    const images = Array.from({ length: 11 }, () => VALID_IMAGE);

    await expect(handler({ images }, { auth: ADMIN_AUTH })).rejects.toThrow(
      'Too many images — please limit to 10 per request.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('reaches the AI call for an admin caller with a valid single image', async () => {
    mockFirestoreState.admins.add('admin@school.org');

    // `generateContentMock`'s default rejection means the handler still
    // throws an unrelated `internal` error afterward — swallow it so the
    // assertion targets what actually reached the AI call (the call
    // arguments), not the incidental shape of that downstream failure.
    await handler({ images: [VALID_IMAGE] }, { auth: ADMIN_AUTH }).catch(
      () => undefined
    );

    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const [call] = generateContentMock.mock.calls[0] as unknown as [
      {
        model: string;
        contents: { role: string; parts: unknown[] }[];
      },
    ];
    expect(call.model).toBe('gemini-3.7-flash');
    expect(call.contents[0].parts[2]).toEqual({
      inlineData: {
        mimeType: VALID_IMAGE.mimeType,
        data: VALID_IMAGE.base64,
      },
    });
  });

  it('counts an admin call in ai_usage without a limit check', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    await handler({ images: [VALID_IMAGE] }, { auth: ADMIN_AUTH }).catch(
      () => undefined
    );
    const today = new Date().toISOString().split('T')[0];
    const written = transactionSet.mock.calls.map(
      (c) => (c[0] as { path: string }).path
    );
    expect(written).toContain(`ai_usage/uid-admin-1_${today}`);
    expect(written).toContain(
      `ai_usage/uid-admin-1_guided-learning-ai_${today}`
    );
  });

  it('lets a teacher through once the Guided Learning AI switch is public', async () => {
    const key = 'global_permissions/guided-learning-ai';
    mockFirestoreState.docs.set(key, {
      enabled: true,
      accessLevel: 'public',
      betaUsers: [],
    });
    try {
      await handler({ images: [VALID_IMAGE] }, { auth: NON_ADMIN_AUTH }).catch(
        () => undefined
      );
      expect(generateContentMock).toHaveBeenCalledTimes(1);
    } finally {
      mockFirestoreState.docs.delete(key);
    }
  });

  it('keeps a teacher out while the switch is saved at admin level', async () => {
    const key = 'global_permissions/guided-learning-ai';
    mockFirestoreState.docs.set(key, {
      enabled: true,
      accessLevel: 'admin',
      betaUsers: [],
    });
    try {
      await expect(
        handler({ images: [VALID_IMAGE] }, { auth: NON_ADMIN_AUTH })
      ).rejects.toThrow('guided-learning-ai is currently restricted');
      expect(generateContentMock).not.toHaveBeenCalled();
    } finally {
      mockFirestoreState.docs.delete(key);
    }
  });
});

// ---------------------------------------------------------------------------
// draftGuidedLearningStepTextV1 — admin-only recorder drafting, same gate as generateGuidedLearning.
// ---------------------------------------------------------------------------
describe('draftGuidedLearningStepTextV1', () => {
  const ADMIN_AUTH = {
    uid: 'uid-admin-1',
    token: { email: 'admin@school.org', email_verified: true },
  };
  const STEP = {
    imageBase64: 'AAAA',
    mimeType: 'image/png',
    anchorLabel: 'Widget button in the dock',
    accessibleName: 'Clock',
    action: 'click',
  };
  const handler = draftGuidedLearningStepTextV1 as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<{ steps: { label: string; text: string }[] }>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    __resetGenerateWithAICaches();
    geminiConfigDocGet.mockResolvedValue({
      exists: false,
      data: () => undefined as Record<string, unknown> | undefined,
    });
  });

  it('refuses callers who are not verified admins', async () => {
    await expect(handler({ steps: [STEP] }, {})).rejects.toThrow(
      'Must be authenticated to use this feature.'
    );
    mockFirestoreState.admins.add('admin@school.org');
    await expect(
      handler(
        { steps: [STEP] },
        {
          auth: {
            uid: 'uid-attacker',
            token: { email: 'admin@school.org', email_verified: false },
          },
        }
      )
    ).rejects.toThrow('Admin access required to use AI generation.');
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('counts an admin call in ai_usage', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    await handler({ steps: [STEP] }, { auth: ADMIN_AUTH }).catch(
      () => undefined
    );
    const today = new Date().toISOString().split('T')[0];
    const written = transactionSet.mock.calls.map(
      (c) => (c[0] as { path: string }).path
    );
    expect(written).toContain(
      `ai_usage/uid-admin-1_guided-learning-ai_${today}`
    );
  });

  it('clamps what the model returns to the writing rules, one entry per step', async () => {
    mockFirestoreState.admins.add('admin@school.org');
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        steps: [
          {
            label: 'The big clock widget button.',
            text: `Click Clock to add it${' now'.repeat(30)}!`,
          },
        ],
      }),
    } as never);
    const result = await handler(
      { steps: [STEP, { ...STEP, action: 'observe' }] },
      { auth: ADMIN_AUTH }
    );
    expect(result.steps).toHaveLength(2);
    expect(result.steps[0].label).toBe('The big clock widget');
    expect(result.steps[0].text.split(' ')).toHaveLength(25);
    expect(result.steps[0].text.endsWith('.')).toBe(true);
    expect(result.steps[1]).toEqual({ label: '', text: '' });
    const [call] = generateContentMock.mock.calls[0] as unknown as [
      { model: string; contents: { parts: unknown[] }[] },
    ];
    expect(call.model).toBe('gemini-3.7-flash');
    expect(call.contents[0].parts[2]).toEqual({
      inlineData: { mimeType: 'image/png', data: 'AAAA' },
    });
  });
});

// ---------------------------------------------------------------------------
// Per-widget AI switches enforced by enforceAiFeatureAccess.
// ---------------------------------------------------------------------------
describe('per-widget AI switches', () => {
  const TEACHER = {
    uid: 'uid-teacher-1',
    token: { email: 'teacher@school.org', email_verified: true },
  };
  const VIDEO_DATA = {
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    questionCount: 3,
  };
  const STEP = {
    imageBase64: 'AAAA',
    mimeType: 'image/png',
    anchorLabel: 'Widget button in the dock',
    accessibleName: 'Clock',
    action: 'click',
  };
  const video = generateVideoActivity as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<unknown>;
  const stepText = draftGuidedLearningStepTextV1 as unknown as (
    data: unknown,
    context: unknown
  ) => Promise<unknown>;
  const saved = (id: string, doc: Record<string, unknown>) =>
    mockFirestoreState.docs.set(`global_permissions/${id}`, doc);

  beforeEach(() => {
    vi.clearAllMocks();
    mockFirestoreState.admins = new Set<string>();
    __resetGenerateWithAICaches();
    geminiConfigDocGet.mockResolvedValue({
      exists: false,
      data: () => undefined as Record<string, unknown> | undefined,
    });
  });

  afterEach(() => {
    mockFirestoreState.docs.delete('global_permissions/video-activity-ai');
    mockFirestoreState.docs.delete('global_permissions/guided-learning-ai');
  });

  it('denies Video Activity AI to a teacher while its switch is admin-only', async () => {
    saved('video-activity-ai', {
      enabled: true,
      accessLevel: 'admin',
      betaUsers: [],
    });
    await expect(video(VIDEO_DATA, { auth: TEACHER })).rejects.toThrow(
      'video-activity-ai is currently restricted to administrators.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('denies Video Activity AI to everyone while its switch is off', async () => {
    saved('video-activity-ai', {
      enabled: false,
      accessLevel: 'public',
      betaUsers: [],
    });
    await expect(video(VIDEO_DATA, { auth: TEACHER })).rejects.toThrow(
      'video-activity-ai is currently disabled by an administrator.'
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('stops a teacher at the widget daily limit', async () => {
    saved('video-activity-ai', {
      enabled: true,
      accessLevel: 'public',
      betaUsers: [],
      config: { dailyLimit: 5, dailyLimitEnabled: true },
    });
    const usedFive = Promise.resolve({
      exists: true,
      data: () => ({ count: 5 }),
    });
    transactionGet
      .mockReturnValueOnce(usedFive as never)
      .mockReturnValueOnce(usedFive as never);
    await expect(video(VIDEO_DATA, { auth: TEACHER })).rejects.toThrow(
      'Daily limit for video-activity-ai reached (5 per day).'
    );
    expect(transactionSet).not.toHaveBeenCalled();
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('lets a teacher draft step text once the Guided Learning AI switch is public', async () => {
    saved('guided-learning-ai', {
      enabled: true,
      accessLevel: 'public',
      betaUsers: [],
    });
    await stepText({ steps: [STEP] }, { auth: TEACHER }).catch(() => undefined);
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a malformed request before charging the quota', async () => {
    saved('guided-learning-ai', {
      enabled: true,
      accessLevel: 'public',
      betaUsers: [],
    });
    await expect(
      stepText({ steps: 'not-a-list' }, { auth: TEACHER })
    ).rejects.toThrow();
    expect(transactionSet).not.toHaveBeenCalled();
  });
});
