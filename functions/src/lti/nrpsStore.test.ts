/* eslint-disable @typescript-eslint/require-await -- the structural Admin-SDK
   mock methods are async to match the real surface but don't await anything. */

import { describe, it, expect, beforeEach } from 'vitest';
import { FieldValue } from 'firebase-admin/firestore';
import type * as admin from '../firebaseAdmin';
import {
  persistLtiLaunchContext,
  dropLinkedSectionPeriod,
  LTI_SESSION_MEMBERSHIPS_COLLECTION,
  QUIZ_SESSIONS_COLLECTION,
  VIDEO_ACTIVITY_SESSIONS_COLLECTION,
  ltiQuizOwner,
} from './nrpsStore';

interface SessionRow {
  id: string;
  data: Record<string, unknown>;
}
interface Write {
  path: string;
  data: Record<string, unknown>;
}

let quizSessions: SessionRow[];
let vaSessions: Map<string, Record<string, unknown>>;
let contextDocs: Map<string, Record<string, unknown>>;
let seenDocs: Map<string, Record<string, unknown>>;
let courseLinkDocs: Map<string, Record<string, unknown>>;
let responsePeriods: Map<string, string[]>;
let responseRows: Map<
  string,
  { id: string; classId?: string; classPeriod?: string }[]
>;
let writes: Write[];
let archiveDocs: Map<string, Record<string, unknown>>;
let codeOwners: Map<string, string>;
let updates: Write[];

function docRef(path: string) {
  return {
    path,
    get: async () => {
      if (path.startsWith(`${LTI_SESSION_MEMBERSHIPS_COLLECTION}/`)) {
        return {
          exists: contextDocs.has(path),
          data: () => contextDocs.get(path),
        };
      }
      if (path.startsWith(`${VIDEO_ACTIVITY_SESSIONS_COLLECTION}/`)) {
        const id = path.split('/')[1];
        return {
          id,
          exists: vaSessions.has(id),
          data: () => vaSessions.get(id),
        };
      }
      if (path.includes('/lti_seen_sections/')) {
        return {
          exists: seenDocs.has(path),
          data: () => seenDocs.get(path),
        };
      }
      if (path.startsWith('lti_course_links/')) {
        const id = path.split('/')[1];
        return {
          exists: courseLinkDocs.has(id),
          data: () => courseLinkDocs.get(id),
        };
      }
      if (path.startsWith(`${QUIZ_SESSIONS_COLLECTION}/`)) {
        const id = path.split('/')[1];
        const row = quizSessions.find((s) => s.id === id);
        return { id, exists: !!row, data: () => row?.data };
      }
      if (path.startsWith('quiz_join_codes/')) {
        const owner = codeOwners.get(path.split('/')[1]);
        return { exists: !!owner, data: () => ({ teacherUid: owner }) };
      }
      throw new Error(`unexpected get on ${path}`);
    },
    collection: (sub: string) => ({
      doc: (id: string) => docRef(`${path}/${sub}/${id}`),
      get: async () => {
        const prefix = `${path}/${sub}/`;
        const docs = [...contextDocs.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .map(([k, v]) => ({ id: k.slice(prefix.length), data: () => v }));
        return { empty: docs.length === 0, docs };
      },
      where: (field: string, _op: string, value: string) => {
        const sid = path.split('/')[1];
        const rows = [
          ...(responsePeriods.get(sid) ?? []).map((classPeriod, i) => ({
            id: `legacy-${i}`,
            classPeriod,
          })),
          ...(responseRows.get(sid) ?? []),
        ].filter((r) => (r as Record<string, unknown>)[field] === value);
        const docs = rows.map((r) => ({
          ref: { path: `${path}/${sub}/${r.id}` },
          data: () => r,
        }));
        return {
          get: async () => ({ empty: docs.length === 0, docs }),
          limit: () => ({ get: async () => ({ empty: docs.length === 0 }) }),
        };
      },
    }),
  };
}

function storedDoc(path: string): Record<string, unknown> | undefined {
  const [collection, a, b, id] = path.split('/');
  if (collection === QUIZ_SESSIONS_COLLECTION)
    return quizSessions.find((s) => s.id === a)?.data;
  if (collection === VIDEO_ACTIVITY_SESSIONS_COLLECTION)
    return vaSessions.get(a);
  if (b === 'quiz_assignments') return archiveDocs.get(id);
  return undefined;
}

function applySentinels({ path, data }: Write) {
  const stored = storedDoc(path);
  for (const [key, value] of Object.entries(data)) {
    if (!(value instanceof FieldValue)) {
      if (key === 'classPeriodByClassId') {
        data[key] = {
          ...(stored?.[key] as object | undefined),
          ...(value as object),
        };
      }
      if (stored) stored[key] = data[key];
      continue;
    }
    const { elements = [] } = value as unknown as { elements?: unknown[] };
    const current = Array.isArray(stored?.[key]) ? (stored[key] as []) : [];
    const next: unknown[] =
      elements.length > 0 && value.isEqual(FieldValue.arrayRemove(...elements))
        ? current.filter((v) => !elements.includes(v))
        : [...new Set<unknown>([...current, ...elements])];
    data[key] = next;
    if (stored) stored[key] = next;
  }
}

function makeDb() {
  return {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: string) => ({
        get: async () => ({
          docs: quizSessions
            .filter((s) => s.data[field] === value)
            .map((s) => ({ id: s.id, data: () => s.data })),
        }),
      }),
      doc: (id: string) => docRef(`${name}/${id}`),
    }),
    batch: () => {
      const ops: Write[] = [];
      const ups: Write[] = [];
      return {
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          ops.push({ path: ref.path, data: { ...data } });
        },
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          ups.push({ path: ref.path, data });
        },
        commit: async () => {
          for (const op of ops) applySentinels(op);
          writes.push(...ops);
          updates.push(...ups);
          for (const u of ups) {
            const [, sid, , rid] = u.path.split('/');
            const row = responseRows.get(sid)?.find((r) => r.id === rid);
            if (row) Object.assign(row, u.data);
          }
        },
      };
    },
  };
}

const db = (): admin.firestore.Firestore =>
  makeDb() as unknown as admin.firestore.Firestore;

const QUIZ_ARGS = {
  kind: 'quiz' as const,
  quizCode: 'abc123', // normalizeQuizCode → 'ABC123'
  teacherUid: 'teacher-1',
  contextId: 'ctx-1',
  contextTitle: 'Math 7',
  resourceLinkId: 'rl-1',
  membershipUrl: 'https://lms/contexts/ctx-1/memberships',
  deploymentId: 'dep-1',
};

function writeAt(prefix: string): Write | undefined {
  return writes.find((w) => w.path.startsWith(prefix));
}

beforeEach(() => {
  codeOwners = new Map();
  quizSessions = [];
  vaSessions = new Map();
  contextDocs = new Map();
  seenDocs = new Map();
  courseLinkDocs = new Map();
  responsePeriods = new Map();
  responseRows = new Map();
  writes = [];
  updates = [];
  archiveDocs = new Map();
});

describe('persistLtiLaunchContext — quiz', () => {
  it('files membership + denormalizes the session + mirrors periodNames to the archive doc', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
        },
      },
    ];
    const sessionId = await persistLtiLaunchContext(db(), QUIZ_ARGS);
    expect(sessionId).toBe('sess-1');

    const ctx = writeAt(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/sess-1/contexts/`
    );
    expect(ctx?.path).toBe(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/sess-1/contexts/ctx-1`
    );
    expect(Object.keys(ctx?.data ?? {}).sort()).toEqual([
      'contextMembershipsUrl',
      'contextTitle',
      'deploymentId',
      'teacherUid',
      'updatedAt',
    ]);
    expect(ctx?.data.contextMembershipsUrl).toBe(QUIZ_ARGS.membershipUrl);

    const sess = writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`);
    expect(sess?.data).toMatchObject({
      classIds: ['schoology:ctx-1'],
      periodNames: ['Math 7'],
      classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
      ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
      ltiNrps: true,
    });

    const archive = writeAt('users/teacher-1/quiz_assignments/sess-1');
    expect(archive?.data).toEqual({
      periodNames: ['Math 7'],
      classIds: ['schoology:ctx-1'],
      classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
    });

    const seen = writeAt('users/teacher-1/lti_seen_sections/');
    expect(seen?.path).toBe('users/teacher-1/lti_seen_sections/ctx-1');
    expect(seen?.data).toMatchObject({
      contextId: 'ctx-1',
      contextTitle: 'Math 7',
      sessionId: 'sess-1',
      kind: 'quiz',
    });
  });

  it('is idempotent — a repeat launch from the same context writes nothing', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['schoology:ctx-1'],
          periodNames: ['Math 7'],
          classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
          ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
          ltiNrps: true,
        },
      },
    ];
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/sess-1/contexts/ctx-1`,
      {
        contextMembershipsUrl: QUIZ_ARGS.membershipUrl,
        contextTitle: 'Math 7',
        teacherUid: 'teacher-1',
      }
    );
    seenDocs.set('users/teacher-1/lti_seen_sections/ctx-1', {
      contextId: 'ctx-1',
      contextTitle: 'Math 7',
      sessionId: 'sess-1',
      kind: 'quiz',
    });
    await persistLtiLaunchContext(db(), QUIZ_ARGS);
    expect(writes).toHaveLength(0);
  });

  it('unions a linked section into classIds so its students pass the rules class-gate', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['schoology:ctx-1'],
          classId: 'schoology:ctx-1',
        },
      },
    ];
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextId: 'ctx-2',
      contextTitle: null,
      membershipUrl: null,
    });
    const sess = writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`);
    expect(sess?.data.classIds).toEqual(['schoology:ctx-1', 'schoology:ctx-2']);
    expect(sess?.data.classId).toBeUndefined();
  });

  it.each([
    [undefined, ['CL-CLASS-A', 'schoology:ctx-1']],
    [[], ['schoology:ctx-1']],
  ])(
    'keeps the class of a session with only classId (classIds %j)',
    async (classIds, expected) => {
      quizSessions = [
        {
          id: 'sess-1',
          data: {
            code: 'ABC123',
            status: 'active',
            startedAt: 100,
            teacherUid: 'teacher-1',
            classId: 'CL-CLASS-A',
            ...(classIds ? { classIds } : {}),
          },
        },
      ];
      await persistLtiLaunchContext(db(), QUIZ_ARGS);
      expect(
        writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.classIds
      ).toEqual(expected);
    }
  );

  it.each([
    [undefined, 'CL-CLASS-A', 'CL-CLASS-A'],
    ['wayzata', 'CL-CLASS-A', 'wayzata:CL-CLASS-A'],
    ['wayzata', 'wayzata:CL-CLASS-A', 'wayzata:CL-CLASS-A'],
  ])(
    'writes the class list when a launch is bridged to the only class (district %s, classId %s)',
    async (orgId, classId, expected) => {
      quizSessions = [
        {
          id: 'sess-1',
          data: {
            code: 'ABC123',
            status: 'active',
            startedAt: 100,
            teacherUid: 'teacher-1',
            classId,
            ...(orgId ? { orgId } : {}),
          },
        },
      ];
      await persistLtiLaunchContext(db(), {
        ...QUIZ_ARGS,
        bridgedClassId: 'CL-CLASS-A',
      });
      expect(
        writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.classIds
      ).toEqual([expected]);
      expect(
        writeAt('users/teacher-1/quiz_assignments/sess-1')?.data.classIds
      ).toEqual([expected]);
    }
  );

  it('skips the classIds union when the launch was bridged to a ClassLink class already on the session', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['CL-CLASS-A'],
        },
      },
    ];
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      bridgedClassId: 'CL-CLASS-A',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.classIds
    ).toBeUndefined();
  });

  it('still unions the section when the bridged class is NOT on the session', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['schoology:ctx-0'],
        },
      },
    ];
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      bridgedClassId: 'CL-CLASS-Z',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.classIds
    ).toEqual(['schoology:ctx-0', 'schoology:ctx-1']);
  });

  it('also unions the section into an in-app session targeted by ClassLink class ids', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['CL-CLASS-A', 'CL-CLASS-B'],
        },
      },
    ];
    await persistLtiLaunchContext(db(), QUIZ_ARGS);
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.classIds
    ).toEqual(['CL-CLASS-A', 'CL-CLASS-B', 'schoology:ctx-1']);
  });

  it('unions a second section into periodNames + classPeriodByClassId + archive', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          periodNames: ['Math 7'],
          classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
          ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
          ltiNrps: true,
        },
      },
    ];
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextId: 'ctx-2',
      contextTitle: 'Math 8',
      membershipUrl: 'https://lms/contexts/ctx-2/memberships',
    });
    const sess = writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`);
    expect(sess?.data.periodNames).toEqual(['Math 7', 'Math 8']);
    expect(sess?.data.classPeriodByClassId).toEqual({
      'schoology:ctx-1': 'Math 7',
      'schoology:ctx-2': 'Math 8',
    });
    expect(sess?.data.ltiAttachment).toBeUndefined();
    expect(writeAt('users/teacher-1/quiz_assignments/sess-1')?.data).toEqual({
      periodNames: ['Math 7', 'Math 8'],
      classIds: ['schoology:ctx-2'],
      classPeriodByClassId: {
        'schoology:ctx-1': 'Math 7',
        'schoology:ctx-2': 'Math 8',
      },
    });
  });

  it('denormalizes section + attachment + archive even when NRPS is OFF (no membership)', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
        },
      },
    ];
    const { membershipUrl: _omit, ...noNrps } = QUIZ_ARGS;
    void _omit;
    await persistLtiLaunchContext(db(), noNrps);

    expect(writeAt(`${LTI_SESSION_MEMBERSHIPS_COLLECTION}/`)).toBeUndefined();
    const sess = writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`);
    expect(sess?.data).toMatchObject({
      periodNames: ['Math 7'],
      classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
      ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
    });
    expect(sess?.data.ltiNrps).toBeUndefined();
    expect(writeAt('users/teacher-1/quiz_assignments/sess-1')?.data).toEqual({
      periodNames: ['Math 7'],
      classIds: ['schoology:ctx-1'],
      classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
    });
    expect(writeAt('users/teacher-1/lti_seen_sections/')).toBeUndefined();
  });

  it('preserves a previously-captured section title when a relaunch omits it', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          periodNames: ['Math 7'],
          classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
          ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
          ltiNrps: true,
        },
      },
    ];
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/sess-1/contexts/ctx-1`,
      {
        contextMembershipsUrl: QUIZ_ARGS.membershipUrl,
        contextTitle: 'Math 7',
        teacherUid: 'teacher-1',
      }
    );
    seenDocs.set('users/teacher-1/lti_seen_sections/ctx-1', {
      contextId: 'ctx-1',
      contextTitle: 'Math 7',
      sessionId: 'sess-1',
      kind: 'quiz',
    });
    await persistLtiLaunchContext(db(), { ...QUIZ_ARGS, contextTitle: null });
    expect(writeAt('users/teacher-1/lti_seen_sections/')).toBeUndefined();
  });

  it('does not clobber the context membership doc title when a relaunch omits it', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['schoology:ctx-1'],
          periodNames: ['Math 7'],
          classPeriodByClassId: { 'schoology:ctx-1': 'Math 7' },
          ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
          ltiNrps: true,
        },
      },
    ];
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/sess-1/contexts/ctx-1`,
      {
        contextMembershipsUrl: QUIZ_ARGS.membershipUrl,
        contextTitle: 'Math 7',
        teacherUid: 'teacher-1',
      }
    );
    seenDocs.set('users/teacher-1/lti_seen_sections/ctx-1', {
      contextId: 'ctx-1',
      contextTitle: 'Math 7',
      sessionId: 'sess-1',
      kind: 'quiz',
    });
    await persistLtiLaunchContext(db(), { ...QUIZ_ARGS, contextTitle: null });
    expect(
      writeAt(`${LTI_SESSION_MEMBERSHIPS_COLLECTION}/sess-1/contexts/`)
    ).toBeUndefined();
    expect(writes).toHaveLength(0);
  });

  it("ignores another teacher's later session squatting the same code", async () => {
    quizSessions = [
      {
        id: 'mine',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
        },
      },
      {
        id: 'squat',
        data: {
          code: 'ABC123',
          status: 'waiting',
          startedAt: 9e15,
          teacherUid: 'attacker',
        },
      },
    ];
    expect(await persistLtiLaunchContext(db(), QUIZ_ARGS)).toBe('mine');
    expect(writes.some((w) => w.path.includes('squat'))).toBe(false);
    expect(writeAt('users/attacker')).toBeUndefined();
  });

  const OLDER = { ...QUIZ_ARGS, teacherUid: null };
  const row = (id: string, teacherUid: string, status = 'active') => ({
    id,
    data: { code: 'ABC123', status, startedAt: 1, teacherUid },
  });
  const fileSection = (sessionId: string) =>
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/${sessionId}/contexts/ctx-1`,
      {
        contextMembershipsUrl: QUIZ_ARGS.membershipUrl,
        contextTitle: 'Math 7',
        teacherUid: 'teacher-1',
      }
    );

  it("files an older link under the code's sole teacher", async () => {
    quizSessions = [row('sess-1', 'teacher-1')];
    expect(await persistLtiLaunchContext(db(), OLDER)).toBe('sess-1');
  });

  it('files nothing for an older link once another teacher reuses the code', async () => {
    quizSessions = [row('sess-1', 'teacher-1'), row('squat', 'attacker')];
    expect(await persistLtiLaunchContext(db(), OLDER)).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it('keeps an older link on the session its section was filed under', async () => {
    quizSessions = [row('sess-1', 'teacher-1'), row('squat', 'attacker')];
    fileSection('sess-1');
    expect(await persistLtiLaunchContext(db(), OLDER)).toBe('sess-1');
    expect(writes.some((w) => w.path.includes('squat'))).toBe(false);
  });

  it("keeps an older link on the code's owner when another teacher reuses it", async () => {
    quizSessions = [row('sess-1', 'teacher-1'), row('squat', 'attacker')];
    codeOwners.set('ABC123', 'teacher-1');
    expect(await persistLtiLaunchContext(db(), OLDER)).toBe('sess-1');
    expect(writes.some((w) => w.path.includes('squat'))).toBe(false);
  });

  it("files nothing when the section was filed under a teacher who doesn't own the code", async () => {
    quizSessions = [row('sess-1', 'teacher-1'), row('later', 'teacher-2')];
    codeOwners.set('ABC123', 'teacher-2');
    fileSection('sess-1');
    expect(await persistLtiLaunchContext(db(), OLDER)).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it('files nothing when the section was filed under two teachers', async () => {
    quizSessions = [row('sess-1', 'teacher-1'), row('squat', 'attacker')];
    fileSection('sess-1');
    fileSection('squat');
    expect(await persistLtiLaunchContext(db(), OLDER)).toBeNull();
  });

  it('picks the most-recent joinable session and ignores ended ones', async () => {
    const t = 'teacher-1';
    quizSessions = [
      {
        id: 'old',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: t,
        },
      },
      {
        id: 'new',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 500,
          teacherUid: t,
        },
      },
      {
        id: 'ended',
        data: {
          code: 'ABC123',
          status: 'ended',
          startedAt: 999,
          teacherUid: t,
        },
      },
    ];
    expect(await persistLtiLaunchContext(db(), QUIZ_ARGS)).toBe('new');
  });

  it('is a no-op when no joinable session matches', async () => {
    quizSessions = [
      { id: 'ended', data: { code: 'ABC123', status: 'ended', startedAt: 1 } },
    ];
    expect(await persistLtiLaunchContext(db(), QUIZ_ARGS)).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it('returns null for an empty/garbage code without touching Firestore', async () => {
    const sessionId = await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      quizCode: '   ',
    });
    expect(sessionId).toBeNull();
    expect(writes).toHaveLength(0);
  });
});

describe('ltiQuizOwner', () => {
  it('names the signer, else the sole teacher, else nobody', async () => {
    quizSessions = [
      { id: 'a', data: { code: 'ABC123', teacherUid: 'teacher-1' } },
    ];
    expect(await ltiQuizOwner(db(), 'abc123', 'signer', 'ctx-1')).toBe(
      'signer'
    );
    expect(await ltiQuizOwner(db(), 'abc123', null, 'ctx-1')).toBe('teacher-1');
    expect(await ltiQuizOwner(db(), 'abc123', null, null)).toBe('teacher-1');
    quizSessions.push({
      id: 'b',
      data: { code: 'ABC123', teacherUid: 'attacker' },
    });
    expect(await ltiQuizOwner(db(), 'abc123', null, 'ctx-1')).toBeNull();
  });
});

describe('persistLtiLaunchContext — video activity', () => {
  const VA_ARGS = {
    kind: 'va' as const,
    sessionId: 'va-1',
    contextId: 'ctx-9',
    contextTitle: 'Science 6',
    resourceLinkId: 'rl-9',
    membershipUrl: 'https://lms/contexts/ctx-9/memberships',
    deploymentId: 'dep-1',
  };

  it('files nothing when a different teacher recreated the signed session id', async () => {
    vaSessions.set('va-1', { teacherUid: 'attacker', status: 'active' });
    expect(
      await persistLtiLaunchContext(db(), { ...VA_ARGS, teacherUid: 't1' })
    ).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it('stamps legacy contexts that have no owner on an unsigned launch', async () => {
    vaSessions.set('va-1', { teacherUid: 't1', status: 'active' });
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/va-1/contexts/ctx-9`,
      { contextMembershipsUrl: VA_ARGS.membershipUrl }
    );
    expect(await persistLtiLaunchContext(db(), VA_ARGS)).toBe('va-1');
    expect(
      writeAt(`${LTI_SESSION_MEMBERSHIPS_COLLECTION}/va-1/contexts/`)?.data
    ).toMatchObject({ teacherUid: 't1' });
  });

  it('refuses an unsigned link when orphaned contexts belong to another owner', async () => {
    vaSessions.set('va-1', { teacherUid: 'attacker', status: 'active' });
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/va-1/contexts/ctx-old`,
      { contextMembershipsUrl: 'https://lms/old', teacherUid: 't1' }
    );
    expect(await persistLtiLaunchContext(db(), VA_ARGS)).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it('refuses an unsigned link over a context the backfill marked orphaned', async () => {
    vaSessions.set('va-1', { teacherUid: 'attacker', status: 'active' });
    contextDocs.set(
      `${LTI_SESSION_MEMBERSHIPS_COLLECTION}/va-1/contexts/ctx-old`,
      { contextMembershipsUrl: 'https://lms/old', teacherUid: '' }
    );
    expect(await persistLtiLaunchContext(db(), VA_ARGS)).toBeNull();
    expect(writes).toHaveLength(0);
  });

  it('files under the VA session id and denormalizes it (no archive mirror)', async () => {
    vaSessions.set('va-1', { teacherUid: 't1', status: 'active' });
    expect(await persistLtiLaunchContext(db(), VA_ARGS)).toBe('va-1');

    expect(
      writeAt(`${LTI_SESSION_MEMBERSHIPS_COLLECTION}/va-1/contexts/`)?.path
    ).toBe(`${LTI_SESSION_MEMBERSHIPS_COLLECTION}/va-1/contexts/ctx-9`);
    expect(
      writeAt(`${VIDEO_ACTIVITY_SESSIONS_COLLECTION}/va-1`)?.data
    ).toMatchObject({
      classIds: ['schoology:ctx-9'],
      periodNames: ['Science 6'],
      classPeriodByClassId: { 'schoology:ctx-9': 'Science 6' },
      ltiAttachment: { resourceLinkId: 'rl-9', contextId: 'ctx-9' },
      ltiNrps: true,
    });
    expect(writeAt('users/t1/quiz_assignments/')).toBeUndefined();
    const seen = writeAt('users/t1/lti_seen_sections/');
    expect(seen?.path).toBe('users/t1/lti_seen_sections/ctx-9');
    expect(seen?.data).toMatchObject({
      contextId: 'ctx-9',
      sessionId: 'va-1',
      kind: 'va',
    });
  });

  it('is a no-op when the VA session id is missing or unknown', async () => {
    expect(
      await persistLtiLaunchContext(db(), { ...VA_ARGS, sessionId: '' })
    ).toBeNull();
    expect(await persistLtiLaunchContext(db(), VA_ARGS)).toBeNull();
    expect(writes).toHaveLength(0);
  });
});

describe('linked-section period dedupe', () => {
  const pairedSession = (extra: Record<string, unknown> = {}) => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
          classIds: ['CL-1'],
          rosterIds: ['r-1'],
          periodNames: ['Period 1'],
          ...extra,
        },
      },
    ];
    archiveDocs.set('sess-1', {
      periodNames: quizSessions[0].data.periodNames,
    });
  };
  const linkCtx1 = () =>
    courseLinkDocs.set('ctx-1', { classlinkClassId: 'CL-1', rosterId: 'r-1' });

  it('does not append the section title when the section is linked to a class on the session', async () => {
    pairedSession();
    linkCtx1();
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextTitle: 'Math: Sec 1',
    });
    const sess = writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`);
    expect(sess?.data.periodNames).toBeUndefined();
    expect(sess?.data.classPeriodByClassId).toEqual({
      'schoology:ctx-1': 'Math: Sec 1',
    });
    expect(writeAt('users/teacher-1/quiz_assignments/sess-1')?.data).toEqual({
      classIds: ['CL-1', 'schoology:ctx-1'],
      classPeriodByClassId: { 'schoology:ctx-1': 'Math: Sec 1' },
    });
  });

  it('files a linked section under the paired class period when the class has one', async () => {
    pairedSession({ classPeriodByClassId: { 'CL-1': 'Period 1' } });
    linkCtx1();
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextTitle: 'Math: Sec 1',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.classPeriodByClassId
    ).toEqual({ 'CL-1': 'Period 1', 'schoology:ctx-1': 'Period 1' });
  });

  it('removes an already-present section title (self-heal) and mirrors the archive', async () => {
    pairedSession({ periodNames: ['Period 1', 'Math: Sec 1'] });
    linkCtx1();
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextTitle: 'Math: Sec 1',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.periodNames
    ).toEqual(['Period 1']);
    expect(writeAt('users/teacher-1/quiz_assignments/sess-1')?.data).toEqual({
      periodNames: ['Period 1'],
      classIds: ['CL-1', 'schoology:ctx-1'],
      classPeriodByClassId: { 'schoology:ctx-1': 'Math: Sec 1' },
    });
  });

  it('keeps the section title when a response already carries it as classPeriod', async () => {
    pairedSession({ periodNames: ['Period 1', 'Math: Sec 1'] });
    linkCtx1();
    responsePeriods.set('sess-1', ['Math: Sec 1']);
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextTitle: 'Math: Sec 1',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.periodNames
    ).toBeUndefined();
  });

  it('still appends the title for a linked section whose class is NOT on the session', async () => {
    pairedSession();
    courseLinkDocs.set('ctx-1', {
      classlinkClassId: 'CL-other',
      rosterId: 'r-other',
    });
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextTitle: 'Math: Sec 1',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.periodNames
    ).toEqual(['Period 1', 'Math: Sec 1']);
  });

  it('pairs by rosterId when the session only carries rosterIds', async () => {
    pairedSession({ classIds: [] });
    courseLinkDocs.set('ctx-1', {
      classlinkClassId: 'CL-other',
      rosterId: 'r-1',
    });
    await persistLtiLaunchContext(db(), {
      ...QUIZ_ARGS,
      contextTitle: 'Math: Sec 1',
    });
    expect(
      writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data.periodNames
    ).toBeUndefined();
  });

  describe('dropLinkedSectionPeriod (link time)', () => {
    it('drops the title from the session and the quiz archive doc', async () => {
      pairedSession({ periodNames: ['Period 1', 'Math: Sec 1'] });
      const changed = await dropLinkedSectionPeriod(db(), {
        kind: 'quiz',
        sessionId: 'sess-1',
        contextId: 'ctx-1',
        contextTitle: 'Math: Sec 1',
        classlinkClassId: 'CL-1',
        rosterId: 'r-1',
      });
      expect(changed).toBe(true);
      expect(writeAt(`${QUIZ_SESSIONS_COLLECTION}/sess-1`)?.data).toEqual({
        periodNames: ['Period 1'],
      });
      expect(writeAt('users/teacher-1/quiz_assignments/sess-1')?.data).toEqual({
        periodNames: ['Period 1'],
      });
    });

    it('is a no-op when the paired class is not on the session or the title is absent', async () => {
      pairedSession({ periodNames: ['Period 1', 'Math: Sec 1'] });
      expect(
        await dropLinkedSectionPeriod(db(), {
          kind: 'quiz',
          sessionId: 'sess-1',
          contextId: 'ctx-1',
          contextTitle: 'Math: Sec 1',
          classlinkClassId: 'CL-other',
          rosterId: 'r-other',
        })
      ).toBe(false);
      expect(
        await dropLinkedSectionPeriod(db(), {
          kind: 'quiz',
          sessionId: 'sess-1',
          contextId: 'ctx-1',
          contextTitle: 'Not here',
          classlinkClassId: 'CL-1',
          rosterId: 'r-1',
        })
      ).toBe(false);
      expect(writes).toHaveLength(0);
    });

    it('moves students who launched before the link into the paired class period', async () => {
      pairedSession({
        periodNames: ['Period 1', 'Math: Sec 1'],
        classPeriodByClassId: {
          'CL-1': 'Period 1',
          'schoology:ctx-1': 'Math: Sec 1',
        },
      });
      responseRows.set('sess-1', [
        { id: 'a', classId: 'schoology:ctx-1', classPeriod: 'Math: Sec 1' },
        { id: 'b', classId: 'schoology:ctx-1', classPeriod: 'Math: Sec 1' },
        { id: 'c', classId: 'CL-1', classPeriod: 'Period 1' },
      ]);
      const changed = await dropLinkedSectionPeriod(db(), {
        kind: 'quiz',
        sessionId: 'sess-1',
        contextId: 'ctx-1',
        contextTitle: 'Math: Sec 1',
        classlinkClassId: 'CL-1',
        rosterId: 'r-1',
      });
      expect(changed).toBe(true);
      expect(updates.map((u) => u.path).sort()).toEqual([
        `${QUIZ_SESSIONS_COLLECTION}/sess-1/responses/a`,
        `${QUIZ_SESSIONS_COLLECTION}/sess-1/responses/b`,
      ]);
      expect(updates.every((u) => u.data.classPeriod === 'Period 1')).toBe(
        true
      );
      const sessWrites = writes.filter(
        (w) => w.path === `${QUIZ_SESSIONS_COLLECTION}/sess-1`
      );
      expect(sessWrites.map((w) => w.data)).toEqual([
        {
          classPeriodByClassId: {
            'CL-1': 'Period 1',
            'schoology:ctx-1': 'Period 1',
          },
        },
        { periodNames: ['Period 1'] },
      ]);
    });

    it('keeps the section title while a PIN student still uses it', async () => {
      pairedSession({
        periodNames: ['Period 1', 'Math: Sec 1'],
        classPeriodByClassId: {
          'CL-1': 'Period 1',
          'schoology:ctx-1': 'Math: Sec 1',
        },
      });
      responseRows.set('sess-1', [
        { id: 'a', classId: 'schoology:ctx-1', classPeriod: 'Math: Sec 1' },
        { id: 'pin', classPeriod: 'Math: Sec 1' },
      ]);
      await dropLinkedSectionPeriod(db(), {
        kind: 'quiz',
        sessionId: 'sess-1',
        contextId: 'ctx-1',
        contextTitle: 'Math: Sec 1',
        classlinkClassId: 'CL-1',
        rosterId: 'r-1',
      });
      expect(updates.map((u) => u.path)).toEqual([
        `${QUIZ_SESSIONS_COLLECTION}/sess-1/responses/a`,
      ]);
      expect(writes.some((w) => w.data.periodNames !== undefined)).toBe(false);
    });
  });
});

describe('persistLtiLaunchContext — two sections at the same moment', () => {
  it('keeps both sections on the class and period lists', async () => {
    quizSessions = [
      {
        id: 'sess-1',
        data: {
          code: 'ABC123',
          status: 'active',
          startedAt: 100,
          teacherUid: 'teacher-1',
        },
      },
    ];
    const snapshotAtRead = makeDb();
    const stale = structuredClone(quizSessions[0].data);
    const frozen = {
      ...snapshotAtRead,
      collection: (name: string) =>
        name === QUIZ_SESSIONS_COLLECTION
          ? {
              ...snapshotAtRead.collection(name),
              where: () => ({
                get: async () => ({
                  docs: [{ id: 'sess-1', data: () => structuredClone(stale) }],
                }),
              }),
            }
          : snapshotAtRead.collection(name),
    } as unknown as admin.firestore.Firestore;
    await persistLtiLaunchContext(frozen, QUIZ_ARGS);
    await persistLtiLaunchContext(frozen, {
      ...QUIZ_ARGS,
      contextId: 'ctx-2',
      contextTitle: 'Math 8',
    });
    expect(quizSessions[0].data.classIds).toEqual([
      'schoology:ctx-1',
      'schoology:ctx-2',
    ]);
    expect(quizSessions[0].data.periodNames).toEqual(['Math 7', 'Math 8']);
  });
});
