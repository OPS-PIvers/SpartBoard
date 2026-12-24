import { describe, it, expect, vi, beforeEach } from 'vitest';

type TriggerHandler = (event: unknown) => Promise<void>;

const triggerHolder = vi.hoisted(() => ({
  handler: null as TriggerHandler | null,
}));

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_path: string, handler: TriggerHandler) => {
    triggerHolder.handler = handler;
    return handler;
  },
}));

const loggerMock = vi.hoisted(() => ({
  warn: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));

vi.mock('firebase-functions/logger', () => loggerMock);

const adminMock = vi.hoisted(() => ({
  updateFailures: new Map<string, Error>(),
  updateSpy:
    vi.fn<(call: { path: string; patch: Record<string, unknown> }) => void>(),
  domainDocs: [] as { id: string; data: Record<string, unknown> }[],
  createdPaths: new Set<string>(),
  createFailure: null as Error | null,
}));

vi.mock('./firebaseAdmin', () => {
  const firestoreFn = vi.fn(() => ({
    doc: vi.fn((path: string) => ({
      create: () => {
        if (adminMock.createFailure)
          return Promise.reject(adminMock.createFailure);
        if (adminMock.createdPaths.has(path)) {
          return Promise.reject(
            Object.assign(new Error('exists'), { code: 6 })
          );
        }
        adminMock.createdPaths.add(path);
        return Promise.resolve();
      },
      update: (patch: Record<string, unknown>) => {
        adminMock.updateSpy({ path, patch });
        const failure = adminMock.updateFailures.get(path);
        if (failure) return Promise.reject(failure);
        return Promise.resolve();
      },
    })),
    collection: vi.fn(() => ({
      get: () =>
        Promise.resolve({
          docs: adminMock.domainDocs.map((d) => ({
            id: d.id,
            data: () => d.data,
          })),
        }),
    })),
  }));

  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    firestore: Object.assign(firestoreFn, {
      FieldValue: {
        increment: (n: number) => ({ __op: 'increment', value: n }),
        serverTimestamp: () => ({ __op: 'serverTimestamp' }),
      },
    }),
  };
});

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    increment: (n: number) => ({ __op: 'increment', value: n }),
    serverTimestamp: () => ({ __op: 'serverTimestamp' }),
  },
  Timestamp: { fromMillis: (ms: number) => ({ ms }) },
}));

import {
  planMemberCounterDeltas,
  emailDomain,
  resolveDomainDocId,
  type CounterMemberFields,
} from './organizationMemberCounters';

const EMAIL = 'paul.ivers@orono.k12.mn.us';

const member = (
  overrides: Partial<CounterMemberFields> = {}
): CounterMemberFields => ({
  email: EMAIL,
  buildingIds: [],
  status: 'active',
  ...overrides,
});

describe('emailDomain', () => {
  it('returns lowercase domain with no leading @', () => {
    expect(emailDomain('Paul.Ivers@Orono.K12.MN.US')).toBe('orono.k12.mn.us');
  });

  it('returns empty string for non-string / missing / malformed input', () => {
    expect(emailDomain(undefined)).toBe('');
    expect(emailDomain(null)).toBe('');
    expect(emailDomain('')).toBe('');
    expect(emailDomain('no-at-sign')).toBe('');
    expect(emailDomain(42)).toBe('');
  });

  it('takes the portion after the last @ (defensive against multi-@ inputs)', () => {
    expect(emailDomain('a@b@example.com')).toBe('example.com');
  });

  it('trims incidental whitespace around the domain', () => {
    expect(emailDomain('teacher@ orono.k12.mn.us')).toBe('orono.k12.mn.us');
    expect(emailDomain('teacher@orono.k12.mn.us ')).toBe('orono.k12.mn.us');
  });
});

describe('planMemberCounterDeltas', () => {
  it('create (before=null, after=member): +1 org, +1 per building, +1 on domain', () => {
    const deltas = planMemberCounterDeltas(
      null,
      member({ buildingIds: ['orono-high', 'orono-middle'] })
    );

    expect(deltas.orgDelta).toBe(1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': 1,
      'orono-middle': 1,
    });
    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({
      'orono.k12.mn.us': 1,
    });
  });

  it('delete (before=member, after=null): -1 org, -1 per building, -1 on domain', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high'] }),
      null
    );

    expect(deltas.orgDelta).toBe(-1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': -1,
    });
    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({
      'orono.k12.mn.us': -1,
    });
  });

  it('no-op update (email + buildingIds unchanged): no deltas', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high'] }),
      member({ buildingIds: ['orono-high'] })
    );

    expect(deltas.orgDelta).toBe(0);
    expect(deltas.buildingDeltas.size).toBe(0);
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });

  it('add one building to an existing member: +1 on new building only', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high'] }),
      member({ buildingIds: ['orono-high', 'community-ed'] })
    );

    expect(deltas.orgDelta).toBe(0);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'community-ed': 1,
    });
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });

  it('reassign building (A → B): -1 on A, +1 on B', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high'] }),
      member({ buildingIds: ['orono-middle'] })
    );

    expect(deltas.orgDelta).toBe(0);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': -1,
      'orono-middle': 1,
    });
  });

  it('remove all buildings: -1 per previously-assigned building', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high', 'orono-middle'] }),
      member({ buildingIds: [] })
    );

    expect(deltas.orgDelta).toBe(0);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': -1,
      'orono-middle': -1,
    });
  });

  it('assign buildings to a previously-unassigned member (the reported bug)', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: [] }),
      member({ buildingIds: ['community-ed'] })
    );

    expect(deltas.orgDelta).toBe(0);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'community-ed': 1,
    });
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });

  it('email domain change moves one count between domain buckets', () => {
    const deltas = planMemberCounterDeltas(
      member({ email: 'user@old.example.com' }),
      member({ email: 'user@new.example.com' })
    );

    expect(deltas.orgDelta).toBe(0);
    expect(deltas.buildingDeltas.size).toBe(0);
    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({
      'old.example.com': -1,
      'new.example.com': 1,
    });
  });

  it('missing buildingIds array on either side is treated as empty', () => {
    const deltas = planMemberCounterDeltas(
      { email: EMAIL, status: 'active' },
      { email: EMAIL, buildingIds: ['orono-high'], status: 'active' }
    );

    expect(deltas.orgDelta).toBe(0);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': 1,
    });
  });

  it('empty-string building ids are ignored', () => {
    const deltas = planMemberCounterDeltas(
      null,
      member({ buildingIds: ['', 'orono-high', ''] })
    );

    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': 1,
    });
  });

  it('duplicate building ids in one array increment per occurrence (matches recount script)', () => {
    const deltas = planMemberCounterDeltas(
      null,
      member({ buildingIds: ['orono-high', 'orono-high'] })
    );

    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': 2,
    });
  });

  it('missing email on either side is skipped (no domain delta)', () => {
    const deltas = planMemberCounterDeltas(
      { buildingIds: [], status: 'active' },
      { buildingIds: ['orono-high'], status: 'active' }
    );

    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({});
  });

  it('create with no email and no buildings: org counter still +1', () => {
    const deltas = planMemberCounterDeltas(null, { status: 'active' });

    expect(deltas.orgDelta).toBe(1);
    expect(deltas.buildingDeltas.size).toBe(0);
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });
});

describe('planMemberCounterDeltas member status', () => {
  const hs = { buildingIds: ['orono-high'] };

  it('activate (invited -> active): +1 org, building and domain', () => {
    const deltas = planMemberCounterDeltas(
      member({ ...hs, status: 'invited' }),
      member({ ...hs, status: 'active' })
    );
    expect(deltas.orgDelta).toBe(1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': 1,
    });
    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({
      'orono.k12.mn.us': 1,
    });
  });

  it('deactivate (active -> inactive): -1 org, building and domain', () => {
    const deltas = planMemberCounterDeltas(
      member({ ...hs, status: 'active' }),
      member({ ...hs, status: 'inactive' })
    );
    expect(deltas.orgDelta).toBe(-1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': -1,
    });
    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({
      'orono.k12.mn.us': -1,
    });
  });

  it('delete an active member: -1 everywhere', () => {
    const deltas = planMemberCounterDeltas(
      member({ ...hs, status: 'active' }),
      null
    );
    expect(deltas.orgDelta).toBe(-1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': -1,
    });
  });

  it('delete an inactive member: no deltas', () => {
    const deltas = planMemberCounterDeltas(
      member({ ...hs, status: 'inactive' }),
      null
    );
    expect(deltas.orgDelta).toBe(0);
    expect(deltas.buildingDeltas.size).toBe(0);
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });

  it('re-add as invited after delete: no deltas until activated', () => {
    const readded = planMemberCounterDeltas(
      null,
      member({ ...hs, status: 'invited' })
    );
    expect(readded.orgDelta).toBe(0);
    expect(readded.buildingDeltas.size).toBe(0);
    expect(readded.emailDomainDeltas.size).toBe(0);

    const activated = planMemberCounterDeltas(
      member({ ...hs, status: 'invited' }),
      member({ ...hs, status: 'active' })
    );
    expect(activated.orgDelta).toBe(1);
  });

  it('re-add as active after delete: +1 everywhere', () => {
    const deltas = planMemberCounterDeltas(
      null,
      member({ ...hs, status: 'active' })
    );
    expect(deltas.orgDelta).toBe(1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-high': 1,
    });
  });

  it('activate and move building in one write (invited high -> active middle)', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high'], status: 'invited' }),
      member({ buildingIds: ['orono-middle'], status: 'active' })
    );
    expect(deltas.orgDelta).toBe(1);
    expect(Object.fromEntries(deltas.buildingDeltas)).toEqual({
      'orono-middle': 1,
    });
    expect(deltas.buildingDeltas.has('orono-high')).toBe(false);
    expect(Object.fromEntries(deltas.emailDomainDeltas)).toEqual({
      'orono.k12.mn.us': 1,
    });
  });

  it('building change on an invited member moves no totals', () => {
    const deltas = planMemberCounterDeltas(
      member({ buildingIds: ['orono-high'], status: 'invited' }),
      member({ buildingIds: ['orono-middle'], status: 'invited' })
    );
    expect(deltas.orgDelta).toBe(0);
    expect(deltas.buildingDeltas.size).toBe(0);
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });

  it('a member doc with no status is not counted', () => {
    const deltas = planMemberCounterDeltas(null, { email: EMAIL });
    expect(deltas.orgDelta).toBe(0);
    expect(deltas.emailDomainDeltas.size).toBe(0);
  });
});

describe('resolveDomainDocId', () => {
  const DOMAIN_DOCS = [
    { id: 'primary', domain: '@orono.k12.mn.us' },
    { id: 'students', domain: 'hs.orono.k12.mn.us' },
    { id: 'broken', domain: null },
  ];

  it('matches stored domain with a leading @', () => {
    expect(resolveDomainDocId('orono.k12.mn.us', DOMAIN_DOCS)).toBe('primary');
  });

  it('matches stored domain without a leading @', () => {
    expect(resolveDomainDocId('hs.orono.k12.mn.us', DOMAIN_DOCS)).toBe(
      'students'
    );
  });

  it('returns null when no doc matches', () => {
    expect(resolveDomainDocId('unknown.example.com', DOMAIN_DOCS)).toBeNull();
  });

  it('returns null for empty bucket string', () => {
    expect(resolveDomainDocId('', DOMAIN_DOCS)).toBeNull();
  });

  it('ignores domain docs with non-string `domain` fields', () => {
    expect(
      resolveDomainDocId('anything', [{ id: 'x', domain: null }])
    ).toBeNull();
  });

  it('case-insensitive against stored value', () => {
    expect(
      resolveDomainDocId('orono.k12.mn.us', [
        { id: 'primary', domain: '@ORONO.K12.MN.US' },
      ])
    ).toBe('primary');
  });
});

const makeWriteEvent = (opts: {
  orgId: string;
  emailLower: string;
  id?: string;
  before: CounterMemberFields | null;
  after: CounterMemberFields | null;
}) => ({
  id: opts.id,
  params: { orgId: opts.orgId, emailLower: opts.emailLower },
  data: {
    before: {
      exists: opts.before !== null,
      data: () => opts.before ?? undefined,
    },
    after: {
      exists: opts.after !== null,
      data: () => opts.after ?? undefined,
    },
  },
});

const invokeTrigger = async (event: unknown): Promise<void> => {
  await import('./organizationMemberCounters');
  if (!triggerHolder.handler) {
    throw new Error('trigger handler not registered');
  }
  await triggerHolder.handler(event);
};

describe('organizationMemberCounters trigger (all-or-nothing semantics)', () => {
  beforeEach(() => {
    adminMock.updateFailures.clear();
    adminMock.updateSpy.mockClear();
    adminMock.createdPaths.clear();
    adminMock.domainDocs = [];
    loggerMock.warn.mockClear();
    loggerMock.info.mockClear();
    loggerMock.error.mockClear();
  });

  it('on org-doc increment failure, skips per-building and per-domain writes, returns without throwing, logs structured action_required error', async () => {
    const orgId = 'orono';
    const emailLower = 'newteacher@orono.k12.mn.us';
    const orgPath = `organizations/${orgId}`;
    adminMock.updateFailures.set(
      orgPath,
      Object.assign(new Error('PERMISSION_DENIED: rules tightened'), {
        code: 'permission-denied',
      })
    );
    adminMock.domainDocs = [
      { id: 'primary', data: { domain: '@orono.k12.mn.us' } },
    ];

    await expect(
      invokeTrigger(
        makeWriteEvent({
          orgId,
          emailLower,
          before: null,
          after: {
            email: emailLower,
            buildingIds: ['orono-high'],
            status: 'active',
          },
        })
      )
    ).resolves.toBeUndefined();

    const updateCalls = adminMock.updateSpy.mock.calls.map((c) => c[0]);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].path).toBe(orgPath);
    expect(updateCalls.some((c) => c.path.includes('/buildings/'))).toBe(false);
    expect(updateCalls.some((c) => c.path.includes('/domains/'))).toBe(false);

    expect(loggerMock.error).toHaveBeenCalledTimes(1);
    const [message, payload] = loggerMock.error.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(message).toContain(
      'action_required:run scripts/recount-org-members.js'
    );
    expect(payload).toMatchObject({
      orgId,
      memberDocPath: `organizations/${orgId}/members/${emailLower}`,
      orgDelta: 1,
      pendingBuildingDeltas: { 'orono-high': 1 },
      pendingDomainDeltas: { 'orono.k12.mn.us': 1 },
      action_required: 'run scripts/recount-org-members.js',
    });
    expect(payload.errorCode).toBe('permission-denied');
    expect(payload.error).toContain('PERMISSION_DENIED');
  });

  it('on successful org increment, proceeds with per-building and per-domain writes', async () => {
    const orgId = 'orono';
    const emailLower = 'happy.path@orono.k12.mn.us';
    adminMock.domainDocs = [
      { id: 'primary', data: { domain: '@orono.k12.mn.us' } },
    ];

    await invokeTrigger(
      makeWriteEvent({
        orgId,
        emailLower,
        before: null,
        after: {
          email: emailLower,
          buildingIds: ['orono-high'],
          status: 'active',
        },
      })
    );

    const paths = adminMock.updateSpy.mock.calls.map((c) => c[0].path);
    expect(paths).toContain(`organizations/${orgId}`);
    expect(paths).toContain(`organizations/${orgId}/buildings/orono-high`);
    expect(paths).toContain(`organizations/${orgId}/domains/primary`);
    expect(loggerMock.error).not.toHaveBeenCalled();
  });
});

describe('organizationMemberCounters duplicate delivery', () => {
  beforeEach(() => {
    adminMock.updateSpy.mockClear();
    adminMock.updateFailures.clear();
    adminMock.createdPaths.clear();
  });

  it('applies a redelivered event id only once', async () => {
    const event = makeWriteEvent({
      orgId: 'o1',
      emailLower: 'a@x.org',
      id: 'evt-1',
      before: null,
      after: { email: 'a@x.org', buildingIds: [], status: 'active' },
    });
    await invokeTrigger(event);
    const first = adminMock.updateSpy.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    await invokeTrigger(event);
    expect(adminMock.updateSpy.mock.calls.length).toBe(first);
  });

  it('applies distinct event ids separately', async () => {
    const mk = (id: string) =>
      makeWriteEvent({
        orgId: 'o1',
        emailLower: 'a@x.org',
        id,
        before: null,
        after: { email: 'a@x.org', buildingIds: [], status: 'active' },
      });
    await invokeTrigger(mk('evt-1'));
    const first = adminMock.updateSpy.mock.calls.length;
    await invokeTrigger(mk('evt-2'));
    expect(adminMock.updateSpy.mock.calls.length).toBe(first * 2);
  });

  it('writes no counters when an invited member is created', async () => {
    await invokeTrigger(
      makeWriteEvent({
        orgId: 'o1',
        emailLower: 'b@x.org',
        id: 'evt-invited',
        before: null,
        after: { email: 'b@x.org', buildingIds: ['hs'], status: 'invited' },
      })
    );
    expect(adminMock.updateSpy).not.toHaveBeenCalled();
  });

  it('still counts when the ledger write fails for another reason', async () => {
    adminMock.createFailure = new Error('unavailable');
    try {
      await invokeTrigger(
        makeWriteEvent({
          orgId: 'o1',
          emailLower: 'a@x.org',
          id: 'evt-9',
          before: null,
          after: { email: 'a@x.org', buildingIds: [], status: 'active' },
        })
      );
    } finally {
      adminMock.createFailure = null;
    }
    expect(adminMock.updateSpy.mock.calls.length).toBeGreaterThan(0);
  });
});
