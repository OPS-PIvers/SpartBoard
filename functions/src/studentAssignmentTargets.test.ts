import { handleQuizClassChange } from './quizOwnTimesSession';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: {
      delete: () => ({ __delete: true }),
      arrayRemove: (...values: unknown[]) => ({ __arrayRemove: values }),
    },
    FieldPath: class {
      segments: string[];
      constructor(...segments: string[]) {
        this.segments = segments;
      }
    },
  }),
}));

vi.mock('firebase-functions/v2/https', () => ({
  onCall: vi.fn((_opts: unknown, handler: unknown) => handler),
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

const axiosGet = vi.hoisted(() =>
  vi.fn<(url: string) => Promise<unknown>>(() =>
    Promise.reject(new Error('no axios handler'))
  )
);
vi.mock('axios', () => ({
  default: { get: axiosGet, isAxiosError: () => false },
}));

vi.mock('./secrets', () => ({
  CLASSLINK_CLIENT_ID: { value: () => 'id' },
  CLASSLINK_CLIENT_SECRET: { value: () => 'secret' },
  CLASSLINK_TENANT_URL: { value: () => 'https://tenant.example' },
  STUDENT_PSEUDONYM_HMAC_SECRET: { value: () => 'unit-test-hmac-secret' },
}));

import {
  CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
  CLASSLINK_TIMEOUT_MS,
  CLASSLINK_TOTAL_BUDGET_MS,
  computeStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from './classlinkShared';
import {
  ASSIGNMENT_COLLECTION_BY_KIND,
  MAX_TARGET_REFS,
  MAX_TAUGHT_CLASSES,
  SESSION_COLLECTION_BY_KIND,
  computeSessionCloseAt,
  studentWindowsMarker,
  handleSetAssignmentTargets,
  isTestClassAuthority,
  loadClassLinkMembership,
  targetRefsFromAssignment,
  parseSetAssignmentTargetsInput,
  refKey,
  resolveTargets,
  sanitizeOverride,
  uidForRef,
  type SetAssignmentTargetsInput,
  type TargetAuthorizationContext,
} from './studentAssignmentTargets';
import { setAssignmentTargetsV1 } from './setAssignmentTargets';
import * as admin from './firebaseAdmin';

const HMAC = 'unit-test-hmac-secret';
const TEACHER_UID = 'teacher-1';
const OTHER_TEACHER_UID = 'teacher-2';
const ASSIGNMENT_ID = 'assignment-1';
const CLASS_A = 'class-a';
const SOURCED_A = 'sid-a';
const SOURCED_B = 'sid-b';
const SOURCED_FOREIGN = 'sid-foreign';
const TEST_EMAIL = 'Kid@school.edu';

interface StubState {
  docs: Map<string, Record<string, unknown>>;
  writes: {
    path: string;
    op: 'set' | 'delete' | 'update';
    data?: Record<string, unknown>;
  }[];
  queryPages?: number;
}

interface StubQuery {
  select: () => StubQuery;
  limit: (n: number) => StubQuery;
  startAfter: (snap: { ref: { __path: string } }) => StubQuery;
  get: () => Promise<{ docs: unknown[] }>;
}

function applyMerge(
  state: StubState,
  path: string,
  data: Record<string, unknown>
) {
  state.docs.set(path, mergeInto(state.docs.get(path) ?? {}, data));
}

function mergeInto(
  base: Record<string, unknown>,
  data: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...base };
  for (const [key, value] of Object.entries(data)) {
    if ((value as { __delete?: boolean })?.__delete === true) delete next[key];
    else if (isPlainObject(value))
      next[key] = mergeInto(isPlainObject(next[key]) ? next[key] : {}, value);
    else next[key] = value;
  }
  return next;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && value.constructor === Object
  );
}

function makeDb(state: StubState) {
  const docRef = (path: string) => ({
    __path: path,
    id: path.split('/').pop() ?? '',
    parent: {
      parent: {
        id: path.split('/').slice(-3, -2)[0] ?? '',
      },
    },
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
    get: () => Promise.resolve(snapFor(path)),
    set: (data: Record<string, unknown>) => {
      state.writes.push({ path, op: 'set', data });
      applyMerge(state, path, data);
      return Promise.resolve();
    },
  });
  const childDocs = (path: string) =>
    [...state.docs.entries()].filter(
      ([p]) =>
        p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/')
    );
  const collectionRef = (path: string) => ({
    __path: path,
    doc: (id: string) => docRef(`${path}/${id}`),
    where: (field: string, op: '==' | 'in', value: unknown) => {
      const matches = () =>
        childDocs(path)
          .filter(([, data]) =>
            op === 'in'
              ? (value as unknown[]).includes(data[field])
              : data[field] === value
          )
          .map(([p]) => p)
          .sort();
      const query = (max: number, after?: string): StubQuery => ({
        select: () => query(max, after),
        limit: (n: number) => query(n, after),
        startAfter: (snap: { ref: { __path: string } }) =>
          query(max, snap.ref.__path),
        get: () => {
          state.queryPages = (state.queryPages ?? 0) + 1;
          return Promise.resolve({
            docs: matches()
              .filter((p) => after === undefined || p > after)
              .slice(0, max)
              .map((p) => snapFor(p)),
          });
        },
      });
      return query(Number.POSITIVE_INFINITY);
    },
    limit: () => ({
      get: () =>
        Promise.resolve({
          docs: [...state.docs.entries()]
            .filter(([p]) => p.startsWith(`${path}/`))
            .map(([p, data]) => ({
              id: p.split('/').pop() ?? '',
              get: (field: string) => data[field],
            })),
        }),
    }),
  });

  const snapFor = (path: string) => {
    const data = state.docs.get(path);
    return {
      exists: data !== undefined,
      id: path.split('/').pop() ?? '',
      ref: docRef(path),
      get: (field: string) => data?.[field],
      data: () => data,
      createTime: {
        toMillis: () => [...state.docs.keys()].indexOf(path),
      },
    };
  };

  return {
    collection: (name: string) => collectionRef(name),
    doc: (path: string) => docRef(path),
    getAll: (...refs: { __path: string }[]) =>
      Promise.resolve(refs.map((r) => snapFor(r.__path))),
    runTransaction: async (
      fn: (tx: {
        get: (
          ref: { __path: string } | { get: () => Promise<unknown> }
        ) => Promise<unknown>;
        set: (
          ref: { __path: string },
          data: Record<string, unknown>,
          options?: {
            merge?: boolean;
            mergeFields?: (string | { segments: string[] })[];
          }
        ) => void;
        delete: (ref: { __path: string }) => void;
        update: (
          ref: { __path: string },
          data: Record<string, unknown>
        ) => void;
      }) => Promise<unknown>
    ) => {
      let wrote = false;
      return fn({
        get: (ref) => {
          if (wrote) throw new Error('Transaction read after a write');
          return '__path' in ref
            ? Promise.resolve(snapFor(ref.__path))
            : ref.get();
        },
        update: (ref, data) => {
          wrote = true;
          state.writes.push({ path: ref.__path, op: 'update', data });
          applyMerge(state, ref.__path, data);
        },
        set: (ref, data, options) => {
          wrote = true;
          state.writes.push({ path: ref.__path, op: 'set', data });
          if (options?.mergeFields) {
            const next = { ...(state.docs.get(ref.__path) ?? {}) };
            for (const f of options.mergeFields) {
              const segs = typeof f === 'string' ? [f] : f.segments;
              let src: unknown = data;
              for (const seg of segs)
                src = (src as Record<string, unknown>)[seg];
              let dst = next;
              for (const seg of segs.slice(0, -1)) {
                dst[seg] = { ...(dst[seg] ?? {}) };
                dst = dst[seg] as Record<string, unknown>;
              }
              const last = segs[segs.length - 1];
              const removed = (src as { __arrayRemove?: unknown[] })
                ?.__arrayRemove;
              if ((src as { __delete?: boolean })?.__delete === true)
                delete dst[last];
              else if (removed)
                dst[last] = (Array.isArray(dst[last]) ? dst[last] : []).filter(
                  (v: unknown) => !removed.includes(v)
                );
              else dst[last] = src;
            }
            state.docs.set(ref.__path, next);
          } else applyMerge(state, ref.__path, data);
        },
        delete: (ref) => {
          wrote = true;
          state.writes.push({ path: ref.__path, op: 'delete' });
          state.docs.delete(ref.__path);
        },
      });
    },
    batch: () => {
      const ops: (() => void)[] = [];
      return {
        set: (ref: { __path: string }, data: Record<string, unknown>) => {
          ops.push(() => {
            state.writes.push({ path: ref.__path, op: 'set', data });
            applyMerge(state, ref.__path, data);
          });
        },
        delete: (ref: { __path: string }) => {
          ops.push(() => {
            state.writes.push({ path: ref.__path, op: 'delete' });
            state.docs.delete(ref.__path);
          });
        },
        commit: () => {
          ops.forEach((op) => op());
          return Promise.resolve();
        },
      };
    },
  };
}

let state: StubState;

const ctx = (): TargetAuthorizationContext => ({
  classIdBySourcedId: new Map([
    [SOURCED_A, CLASS_A],
    [SOURCED_B, CLASS_A],
  ]),
  classIdByTestEmail: new Map([[TEST_EMAIL.toLowerCase(), 'testclass']]),
  testClassAuthorized: true,
});

const baseInput = (
  overrides: Partial<SetAssignmentTargetsInput> = {}
): SetAssignmentTargetsInput => ({
  assignmentId: ASSIGNMENT_ID,
  kind: 'quiz',
  sessionId: ASSIGNMENT_ID,
  add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
  remove: [],
  overridesBySourcedId: {},
  window: { openAt: null, closeAt: null, dueAt: null },
  ...overrides,
});

const run = (input: SetAssignmentTargetsInput, uid = TEACHER_UID) =>
  handleSetAssignmentTargets(makeDb(state) as never, uid, HMAC, input, () =>
    Promise.resolve(ctx())
  );

const racedDb = (concurrentWrite: () => void) => {
  const db = makeDb(state);
  return {
    ...db,
    runTransaction: (fn: Parameters<typeof db.runTransaction>[0]) => {
      concurrentWrite();
      return db.runTransaction(fn);
    },
  };
};

const pointerPath = (uid: string) =>
  `student_assignments/${uid}/items/${ASSIGNMENT_ID}`;

const assignmentPath = () =>
  `users/${TEACHER_UID}/quiz_assignments/${ASSIGNMENT_ID}`;

const pointerFor = (sourcedId = SOURCED_A) =>
  state.docs.get(
    pointerPath(computeStudentUid(sourcedId, HMAC, DEFAULT_CLASSLINK_ORG_ID))
  ) as Record<string, unknown>;

beforeEach(() => {
  state = { docs: new Map(), writes: [] };
  state.docs.set(`users/${TEACHER_UID}/quiz_assignments/${ASSIGNMENT_ID}`, {
    id: ASSIGNMENT_ID,
  });
  state.docs.set(`quiz_sessions/${ASSIGNMENT_ID}`, {
    teacherUid: TEACHER_UID,
    status: 'active',
  });
});

describe('uidForRef', () => {
  it('derives a ClassLink uid from the bare sourcedId', () => {
    expect(uidForRef({ kind: 'classlink', sourcedId: SOURCED_A }, HMAC)).toBe(
      computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('derives a test-class uid from the `test:{emailLower}` namespace', () => {
    expect(uidForRef({ kind: 'test', email: 'kid@school.edu' }, HMAC)).toBe(
      computeStudentUid('test:kid@school.edu', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('never collides a test uid with a same-string ClassLink uid', () => {
    expect(uidForRef({ kind: 'test', email: 'x@y.z' }, HMAC)).not.toBe(
      uidForRef({ kind: 'classlink', sourcedId: 'x@y.z' }, HMAC)
    );
  });
});

describe('resolveTargets', () => {
  it('resolves refs enrolled in a class the teacher owns', () => {
    const { resolved, skipped } = resolveTargets(
      [{ kind: 'classlink', sourcedId: SOURCED_A }],
      ctx(),
      HMAC
    );
    expect(skipped).toHaveLength(0);
    expect(resolved[0].classId).toBe(CLASS_A);
  });

  it('skips (never resolves) a valid-shape sourcedId from another teacher class', () => {
    const { resolved, skipped } = resolveTargets(
      [{ kind: 'classlink', sourcedId: SOURCED_FOREIGN }],
      ctx(),
      HMAC
    );
    expect(resolved).toHaveLength(0);
    expect(skipped[0].reason).toBe('not-in-teacher-classes');
  });

  it('skips a test-class email outside the caller org test class', () => {
    const { resolved, skipped } = resolveTargets(
      [{ kind: 'test', email: 'stranger@other.edu' }],
      ctx(),
      HMAC
    );
    expect(resolved).toHaveLength(0);
    expect(skipped[0].reason).toBe('not-in-teacher-classes');
  });

  it('skips every test ref when the caller is not a test-class authority', () => {
    const { resolved, skipped } = resolveTargets(
      [{ kind: 'test', email: TEST_EMAIL.toLowerCase() }],
      { ...ctx(), testClassAuthorized: false },
      HMAC
    );
    expect(resolved).toHaveLength(0);
    expect(skipped[0].reason).toBe('test-class-not-authorized');
  });

  it('still resolves ClassLink refs for a non-test-class-authority caller', () => {
    const { resolved } = resolveTargets(
      [{ kind: 'classlink', sourcedId: SOURCED_A }],
      { ...ctx(), testClassAuthorized: false },
      HMAC
    );
    expect(resolved).toHaveLength(1);
  });

  it('files a picked student under the run class they are in, not their first class', () => {
    const { resolved, skipped } = resolveTargets(
      [{ kind: 'classlink', sourcedId: SOURCED_A }],
      {
        ...ctx(),
        classIdsByRefKey: new Map([
          [`classlink:${SOURCED_A}`, [CLASS_A, 'class-later']],
        ]),
      },
      HMAC,
      new Set(['class-later'])
    );
    expect(skipped).toHaveLength(0);
    expect(resolved[0].classId).toBe('class-later');
  });

  it('skips a picked student who is in none of the run classes', () => {
    const { resolved, skipped } = resolveTargets(
      [{ kind: 'classlink', sourcedId: SOURCED_A }],
      ctx(),
      HMAC,
      new Set(['class-other'])
    );
    expect(resolved).toHaveLength(0);
    expect(skipped[0].reason).toBe('not-in-assigned-class');
  });

  it('keeps any teacher class when the run names no class', () => {
    const { resolved } = resolveTargets(
      [{ kind: 'classlink', sourcedId: SOURCED_A }],
      ctx(),
      HMAC,
      new Set()
    );
    expect(resolved[0].classId).toBe(CLASS_A);
  });

  it('reports duplicates instead of writing twice', () => {
    const { resolved, skipped } = resolveTargets(
      [
        { kind: 'classlink', sourcedId: SOURCED_A },
        { kind: 'classlink', sourcedId: SOURCED_A },
      ],
      ctx(),
      HMAC
    );
    expect(resolved).toHaveLength(1);
    expect(skipped[0].reason).toBe('duplicate');
  });
});

describe('handleSetAssignmentTargets', () => {
  it('rejects when the caller does not own the assignment', async () => {
    await expect(run(baseInput(), OTHER_TEACHER_UID)).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('rejects when the session belongs to another teacher', async () => {
    state.docs.set(
      `users/${OTHER_TEACHER_UID}/quiz_assignments/${ASSIGNMENT_ID}`,
      {
        id: ASSIGNMENT_ID,
      }
    );
    await expect(run(baseInput(), OTHER_TEACHER_UID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('writes one pointer doc per authorized student', async () => {
    const result = await run(baseInput());
    expect(result).toMatchObject({ written: 1, removed: 0 });
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    expect(state.docs.get(pointerPath(uid))).toMatchObject({
      kind: 'quiz',
      sessionId: ASSIGNMENT_ID,
      teacherUid: TEACHER_UID,
      classId: CLASS_A,
    });
  });

  it('writes NO pointer for a cross-class sourcedId and reports it as skipped', async () => {
    const result = await run(
      baseInput({ add: [{ kind: 'classlink', sourcedId: SOURCED_FOREIGN }] })
    );
    expect(result.written).toBe(0);
    expect(result.skipped).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: SOURCED_FOREIGN },
        reason: 'not-in-teacher-classes',
      },
    ]);
    expect(
      state.docs.get(
        pointerPath(
          computeStudentUid(SOURCED_FOREIGN, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
      )
    ).toBeUndefined();
  });

  it('writes the session individualTargeting flag BEFORE any pointer doc', async () => {
    await run(baseInput());
    const flagIndex = state.writes.findIndex(
      (w) => w.path === `quiz_sessions/${ASSIGNMENT_ID}`
    );
    const pointerIndex = state.writes.findIndex((w) =>
      w.path.startsWith('student_assignments/')
    );
    expect(flagIndex).toBeGreaterThanOrEqual(0);
    expect(state.writes[flagIndex].data).toMatchObject({
      individualTargeting: true,
    });
    expect(flagIndex).toBeLessThan(pointerIndex);
  });

  it('clears individualTargeting AFTER the deletes on an explicit class-mode call', async () => {
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    await run(baseInput());
    state.writes = [];
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        targetMode: 'class',
      })
    );
    const deleteIndex = state.writes.findIndex(
      (w) => w.op === 'delete' && w.path === pointerPath(uid)
    );
    const flagIndex = state.writes.findIndex(
      (w) => w.path === `quiz_sessions/${ASSIGNMENT_ID}`
    );
    expect(deleteIndex).toBeGreaterThanOrEqual(0);
    expect(flagIndex).toBeGreaterThan(deleteIndex);
    expect(state.writes[flagIndex].data).toMatchObject({
      individualTargeting: false,
    });
  });

  it('never re-exposes the assignment when students remain after a remove', async () => {
    await run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
      })
    );
    state.writes = [];
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(
      state.writes.some(
        (w) =>
          w.path === `quiz_sessions/${ASSIGNMENT_ID}` &&
          (w.data ?? {}).individualTargeting === false
      )
    ).toBe(false);
  });

  it('clears individualTargeting when the last student is removed via deltas', async () => {
    await run(baseInput());
    state.writes = [];
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    const flagWrite = state.writes.find(
      (w) => w.path === `quiz_sessions/${ASSIGNMENT_ID}`
    );
    expect(flagWrite?.data).toMatchObject({ individualTargeting: false });
  });

  it('keeps individualTargeting on an intentionally empty students-mode assignment', async () => {
    await run(baseInput({ add: [], targetMode: 'students' }));
    const flagWrites = state.writes.filter(
      (w) => w.path === `quiz_sessions/${ASSIGNMENT_ID}`
    );
    expect(flagWrites).toHaveLength(1);
    expect(flagWrites[0].data).toMatchObject({ individualTargeting: true });
  });

  it('persists the resolved target set and mode onto the assignment doc', async () => {
    await run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_FOREIGN },
        ],
      })
    );
    expect(state.docs.get(assignmentPath())).toMatchObject({
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      targetMode: 'students',
    });
  });

  it('carries prior targets forward and drops removed ones on the assignment doc', async () => {
    await run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
      })
    );
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(state.docs.get(assignmentPath())).toMatchObject({
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_B }],
    });
  });

  it('records targetMode class when the set empties without explicit students mode', async () => {
    await run(baseInput());
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(state.docs.get(assignmentPath())).toMatchObject({
      targetStudents: [],
      targetMode: 'class',
    });
  });

  it('is idempotent — a re-run keeps createdAt and the same doc set', async () => {
    await run(baseInput());
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const first = state.docs.get(pointerPath(uid)) as { createdAt: number };
    await run(baseInput());
    const second = state.docs.get(pointerPath(uid)) as { createdAt: number };
    expect(second.createdAt).toBe(first.createdAt);
    expect(
      [...state.docs.keys()].filter((k) => k.startsWith('student_assignments/'))
    ).toHaveLength(1);
  });

  it('lets add win over remove for the same student (no double-write in one batch)', async () => {
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const result = await run(
      baseInput({ remove: [{ kind: 'classlink', sourcedId: SOURCED_A }] })
    );
    expect(result).toMatchObject({ written: 1, removed: 0 });
    expect(state.docs.get(pointerPath(uid))).toBeDefined();
    expect(
      state.writes.filter((w) => w.path === pointerPath(uid))
    ).toHaveLength(1);
  });

  it('stores only the targeted student own override on their pointer doc', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
          [`classlink:${SOURCED_FOREIGN}`]: { timeMultiplier: 1.5 },
        },
      })
    );
    const doc = pointerFor();
    expect(doc).toMatchObject({ override: { timeMultiplier: 2 } });
    expect(JSON.stringify(doc)).not.toContain('1.5');
  });

  it('preserves a stored override when the payload omits that key', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    await run(baseInput({ overridesBySourcedId: {} }));
    expect(pointerFor()).toMatchObject({ override: { timeMultiplier: 2 } });
  });

  it('drops supports from the pointer when a new override has none', async () => {
    const supports = [
      { kind: 'text' as const, title: 'Word bank', text: 'cell' },
    ];
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true, supports },
        },
      })
    );
    expect(pointerFor().override).toEqual({ readAloud: true, supports });
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true },
        },
      })
    );
    expect(pointerFor().override).toEqual({ readAloud: true });
  });

  it('leaves supports out of the assignment-doc mirror', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: {
            readAloud: true,
            supports: [{ kind: 'text', title: 'Word bank', text: 'cell' }],
          },
        },
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const mirror = (
      state.docs.get(assignmentPath()) as {
        overridesByStudentUid: Record<string, unknown>;
      }
    ).overridesByStudentUid[uid];
    expect(mirror).toEqual({ readAloud: true });
  });

  it('clears a stored override on an explicit null for that key', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    await run(
      baseInput({ overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null } })
    );
    expect('override' in pointerFor()).toBe(false);
  });

  it('never erases a stored override on a garbled payload', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    const { input } = parseSetAssignmentTargetsInput({
      assignmentId: ASSIGNMENT_ID,
      sessionId: ASSIGNMENT_ID,
      kind: 'quiz',
      add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      overridesBySourcedId: { [`classlink:${SOURCED_A}`]: { someTypo: 1 } },
    });
    await handleSetAssignmentTargets(
      makeDb(state) as never,
      TEACHER_UID,
      HMAC,
      input,
      () => Promise.resolve(ctx())
    );
    expect(pointerFor()).toMatchObject({ override: { timeMultiplier: 2 } });
  });

  it('replaces a stored override when the key carries a new value', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 1.5 },
        },
      })
    );
    expect(pointerFor()).toMatchObject({ override: { timeMultiplier: 1.5 } });
  });

  it('mirrors the override onto the assignment doc keyed by pseudonym uid', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { questionIds: ['q1', 'q2'] },
        },
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    expect(state.docs.get(assignmentPath())).toMatchObject({
      overridesByStudentUid: { [uid]: { questionIds: ['q1', 'q2'] } },
    });
  });

  it('keeps the mirror out of the session doc and off the pointer docs', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    for (const write of state.writes) {
      if (write.path === assignmentPath()) continue;
      expect(write.data ?? {}).not.toHaveProperty('overridesByStudentUid');
    }
  });

  it('preserves a mirrored override when the payload omits that key', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    await run(baseInput({ overridesBySourcedId: {} }));
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    expect(state.docs.get(assignmentPath())).toMatchObject({
      overridesByStudentUid: { [uid]: { timeMultiplier: 2 } },
    });
  });

  it('replaces the mirrored override whole, dropping removed nested keys', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: {
            readAloud: true,
            questionIds: ['q1'],
            timeMultiplier: 2,
          },
        },
      })
    );
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 1.5 },
        },
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const stored = state.docs.get(assignmentPath()) as {
      overridesByStudentUid: Record<string, unknown>;
    };
    expect(stored.overridesByStudentUid[uid]).toEqual({ timeMultiplier: 1.5 });
  });

  it('clears the mirrored entry on an explicit null for that key', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    await run(
      baseInput({ overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null } })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const stored = state.docs.get(assignmentPath()) as Record<string, unknown>;
    expect(
      uid in ((stored.overridesByStudentUid ?? {}) as Record<string, unknown>)
    ).toBe(false);
  });

  it('drops the mirrored entry when the student is untargeted', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const stored = state.docs.get(assignmentPath()) as Record<string, unknown>;
    expect(
      uid in ((stored.overridesByStudentUid ?? {}) as Record<string, unknown>)
    ).toBe(false);
  });

  it('leaves the mirror absent when no override key is supplied', async () => {
    await run(baseInput());
    expect(state.docs.get(assignmentPath())).not.toHaveProperty(
      'overridesByStudentUid'
    );
  });

  it('preserves stored window fields whose keys the payload omits', async () => {
    await run(baseInput({ window: { openAt: 100, closeAt: 200, dueAt: 300 } }));
    await run(baseInput({ window: { closeAt: 250 } }));
    const doc = pointerFor();
    expect(doc.openAt).toBe(100);
    expect(doc.closeAt).toBe(250);
    expect(doc.dueAt).toBe(300);
  });

  it('clears a stored window field on an explicit null', async () => {
    await run(baseInput({ window: { openAt: 100, closeAt: 200, dueAt: 300 } }));
    await run(baseInput({ window: { closeAt: null } }));
    const doc = pointerFor();
    expect('closeAt' in doc).toBe(false);
    expect(doc.openAt).toBe(100);
  });

  it('carries the assignment window onto the pointer doc', async () => {
    await run(
      baseInput({ window: { openAt: 100, closeAt: 200, dueAt: null } })
    );
    const doc = state.docs.get(
      pointerPath(computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID))
    ) as Record<string, unknown>;
    expect(doc.openAt).toBe(100);
    expect(doc.closeAt).toBe(200);
    expect('dueAt' in doc).toBe(false);
  });

  it('merges targetStudents against a concurrent write instead of clobbering it', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [],
    });
    await handleSetAssignmentTargets(
      racedDb(() => {
        state.docs.set(assignmentPath(), {
          id: ASSIGNMENT_ID,
          targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_B }],
        });
      }) as never,
      TEACHER_UID,
      HMAC,
      baseInput(),
      () => Promise.resolve(ctx())
    );
    expect(state.docs.get(assignmentPath())?.targetStudents).toEqual([
      { kind: 'classlink', sourcedId: SOURCED_B },
      { kind: 'classlink', sourcedId: SOURCED_A },
    ]);
  });

  it('never re-exposes the assignment when a concurrent add lands during a remove', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_A }],
    });
    state.docs.set(`quiz_sessions/${ASSIGNMENT_ID}`, {
      teacherUid: TEACHER_UID,
      individualTargeting: true,
    });
    await handleSetAssignmentTargets(
      racedDb(() => {
        state.docs.set(assignmentPath(), {
          id: ASSIGNMENT_ID,
          targetStudents: [
            { kind: 'classlink', sourcedId: SOURCED_A },
            { kind: 'classlink', sourcedId: SOURCED_B },
          ],
        });
      }) as never,
      TEACHER_UID,
      HMAC,
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      }),
      () => Promise.resolve(ctx())
    );
    expect(
      state.docs.get(`quiz_sessions/${ASSIGNMENT_ID}`)?.individualTargeting
    ).toBe(true);
  });

  it('refuses an add that would push the stored target set past the cap', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: Array.from({ length: MAX_TARGET_REFS }, (_, i) => ({
        kind: 'classlink',
        sourcedId: `bulk-${i}`,
      })),
    });
    const result = await run(baseInput());
    expect(result.written).toBe(0);
    expect(result.skipped).toContainEqual({
      ref: { kind: 'classlink', sourcedId: SOURCED_A },
      reason: 'over-limit',
    });
    expect(
      state.docs.get(
        pointerPath(
          computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
      )
    ).toBeUndefined();
    expect(state.docs.get(assignmentPath())?.targetStudents).toHaveLength(
      MAX_TARGET_REFS
    );
  });

  it('still re-writes a ref already carried on a full target set', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [
        { kind: 'classlink', sourcedId: SOURCED_A },
        ...Array.from({ length: MAX_TARGET_REFS - 1 }, (_, i) => ({
          kind: 'classlink',
          sourcedId: `bulk-${i}`,
        })),
      ],
    });
    const result = await run(baseInput());
    expect(result.written).toBe(1);
    expect(pointerFor()).toBeDefined();
  });

  it('omits an untouched field from the pointer write rather than rewriting it', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    state.writes.length = 0;
    await run(baseInput({ window: { closeAt: 400 } }));
    const write = state.writes.find(
      (w) =>
        w.path ===
        pointerPath(
          computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
    );
    expect(write?.data && 'override' in write.data).toBe(false);
    expect(pointerFor()).toMatchObject({ override: { timeMultiplier: 2 } });
  });

  it('removes a pointer doc for a removed ref', async () => {
    await run(baseInput());
    const result = await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(result.removed).toBe(1);
    expect(
      state.docs.get(
        pointerPath(
          computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
      )
    ).toBeUndefined();
  });
});

describe('handleSetAssignmentTargets — assignment id bound to the session', () => {
  it('refuses a foreign assignment id paired with the caller own session', async () => {
    state.docs.set(`users/${TEACHER_UID}/quiz_assignments/victim-session`, {
      id: 'victim-session',
    });
    await expect(
      run(baseInput({ assignmentId: 'victim-session' }))
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(
      [...state.docs.keys()].filter((k) => k.endsWith('/items/victim-session'))
    ).toHaveLength(0);
  });

  it('accepts a mini-app assignment id stored on the session', async () => {
    state.docs.set(`users/${TEACHER_UID}/miniapp_assignments/arch-1`, {
      id: 'arch-1',
    });
    state.docs.set('mini_app_sessions/mini-s', {
      teacherUid: TEACHER_UID,
      assignmentId: 'arch-1',
    });
    const input = { kind: 'mini-app' as const, sessionId: 'mini-s' };
    await run(baseInput({ ...input, assignmentId: 'arch-1' }));
    expect(
      state.docs.get(
        `student_assignments/${computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)}/items/arch-1`
      )
    ).toMatchObject({ sessionId: 'mini-s', teacherUid: TEACHER_UID });
    state.docs.set(`users/${TEACHER_UID}/miniapp_assignments/other`, {
      id: 'other',
    });
    await expect(
      run(baseInput({ ...input, assignmentId: 'other' }))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  const victimPointerKeys = () =>
    [...state.docs.keys()].filter((k) => k.endsWith('/items/victim-w'));

  it('refuses a quiz session id that is another teacher writing session id', async () => {
    state.docs.set('writing_assignment_sessions/victim-w', {
      teacherUid: OTHER_TEACHER_UID,
    });
    state.docs.set(`users/${TEACHER_UID}/quiz_assignments/victim-w`, {
      id: 'victim-w',
    });
    state.docs.set('quiz_sessions/victim-w', { teacherUid: TEACHER_UID });
    await expect(
      run(
        baseInput({
          assignmentId: 'victim-w',
          sessionId: 'victim-w',
          window: { closeAt: 9_999_999_999_999 },
        })
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(victimPointerKeys()).toHaveLength(0);
  });

  it('refuses a forged mini-app assignment id naming another teacher session', async () => {
    state.docs.set('writing_assignment_sessions/victim-w', {
      teacherUid: OTHER_TEACHER_UID,
    });
    state.docs.set(`users/${TEACHER_UID}/miniapp_assignments/victim-w`, {
      id: 'victim-w',
    });
    state.docs.set('mini_app_sessions/mini-s', {
      teacherUid: TEACHER_UID,
      assignmentId: 'victim-w',
    });
    await expect(
      run(
        baseInput({
          kind: 'mini-app',
          sessionId: 'mini-s',
          assignmentId: 'victim-w',
        })
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(victimPointerKeys()).toHaveLength(0);
  });

  it('refuses a forged mini-app assignment id another teacher mini-app session carries', async () => {
    state.docs.set('mini_app_sessions/victim-mini', {
      teacherUid: OTHER_TEACHER_UID,
      assignmentId: 'victim-w',
    });
    state.docs.set(`users/${TEACHER_UID}/miniapp_assignments/victim-w`, {
      id: 'victim-w',
    });
    state.docs.set('mini_app_sessions/mini-s', {
      teacherUid: TEACHER_UID,
      assignmentId: 'victim-w',
    });
    await expect(
      run(
        baseInput({
          kind: 'mini-app',
          sessionId: 'mini-s',
          assignmentId: 'victim-w',
        })
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(victimPointerKeys()).toHaveLength(0);
  });
});

describe('handleSetAssignmentTargets — first claimant owns a mini-app key', () => {
  it('lets the owner target when a later foreign session copies its assignment id', async () => {
    state.docs.set(`users/${TEACHER_UID}/miniapp_assignments/owned-w`, {
      id: 'owned-w',
    });
    state.docs.set('mini_app_sessions/mini-s', {
      teacherUid: TEACHER_UID,
      assignmentId: 'owned-w',
    });
    state.docs.set('mini_app_sessions/copycat', {
      teacherUid: OTHER_TEACHER_UID,
      assignmentId: 'owned-w',
    });
    const result = await run(
      baseInput({
        kind: 'mini-app',
        sessionId: 'mini-s',
        assignmentId: 'owned-w',
      })
    );
    expect(result).toMatchObject({ written: 1 });
  });
});

describe('handleSetAssignmentTargets — a flood of copied keys locks no one out', () => {
  const flood = (i: number) => `flood-${String(i).padStart(4, '0')}`;
  const plantFlood = (count: number) => {
    for (let i = 0; i < count; i += 1)
      state.docs.set(`mini_app_sessions/${flood(i)}`, {
        teacherUid: OTHER_TEACHER_UID,
        assignmentId: 'owned-w',
      });
    state.docs.set(`users/${OTHER_TEACHER_UID}/miniapp_assignments/owned-w`, {
      id: 'owned-w',
    });
  };
  const miniInput = (sessionId: string, sourcedId = SOURCED_A) =>
    baseInput({
      kind: 'mini-app',
      sessionId,
      assignmentId: 'owned-w',
      add: [{ kind: 'classlink', sourcedId }],
    });

  beforeEach(() => {
    state.docs.set(`users/${TEACHER_UID}/miniapp_assignments/owned-w`, {
      id: 'owned-w',
    });
    state.docs.set('mini_app_sessions/mini-s', {
      teacherUid: TEACHER_UID,
      assignmentId: 'owned-w',
    });
  });

  it.each([1, 51, 1200])(
    'lets the owner target after %i planted copies and refuses the planter',
    async (count) => {
      plantFlood(count);
      await expect(run(miniInput('mini-s'))).resolves.toMatchObject({
        written: 1,
      });
      await expect(
        run(miniInput(flood(count - 1), SOURCED_B), OTHER_TEACHER_UID)
      ).rejects.toMatchObject({ code: 'permission-denied' });
    }
  );

  it('scans past the first page to refuse a planter whose session id is the key', async () => {
    plantFlood(1200);
    state.docs.set('mini_app_sessions/owned-w', {
      teacherUid: OTHER_TEACHER_UID,
      assignmentId: 'owned-w',
    });
    state.queryPages = 0;
    await expect(
      run(miniInput('owned-w', SOURCED_B), OTHER_TEACHER_UID)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(state.queryPages).toBeGreaterThan(1);
  });

  it('records the owner claim so later calls skip the flood scan', async () => {
    plantFlood(1200);
    await run(miniInput('mini-s'));
    expect(state.docs.get('assignment_key_claims/owned-w')).toMatchObject({
      teacherUid: TEACHER_UID,
    });
    state.queryPages = 0;
    await expect(run(miniInput('mini-s', SOURCED_B))).resolves.toMatchObject({
      written: 1,
    });
    expect(state.queryPages).toBe(0);
    await expect(
      run(miniInput(flood(0), SOURCED_B), OTHER_TEACHER_UID)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(state.queryPages).toBe(0);
  });

  it('writes no claim when the scan refuses the caller', async () => {
    plantFlood(1);
    await expect(
      run(miniInput(flood(0), SOURCED_B), OTHER_TEACHER_UID)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(state.docs.has('assignment_key_claims/owned-w')).toBe(false);
  });
});

describe('handleSetAssignmentTargets — pointers owned by another teacher', () => {
  const uidA = () =>
    computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
  const victimPointer = (extra: Record<string, unknown> = {}) => ({
    kind: 'quiz',
    sessionId: 'victim-session',
    teacherUid: OTHER_TEACHER_UID,
    classId: 'victim-class',
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  });

  it('keeps the other teacher pointer when a same-id assignment asks to remove the student', async () => {
    state.docs.set(pointerPath(uidA()), victimPointer());
    const before = { ...state.docs.get(pointerPath(uidA())) };
    const result = await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(result.removed).toBe(0);
    expect(state.docs.get(pointerPath(uidA()))).toEqual(before);
    expect(
      state.writes.filter((w) => w.path === pointerPath(uidA()))
    ).toHaveLength(0);
  });

  it('does not re-own or re-point the other teacher pointer on add, and reports the skip', async () => {
    state.docs.set(pointerPath(uidA()), victimPointer());
    const before = { ...state.docs.get(pointerPath(uidA())) };
    const result = await run(baseInput());
    expect(result.written).toBe(0);
    expect(result.skipped).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: SOURCED_A },
        reason: 'not-in-teacher-classes',
      },
    ]);
    expect(state.docs.get(pointerPath(uidA()))).toEqual(before);
    expect(state.docs.get(assignmentPath())).toMatchObject({
      targetStudents: [],
    });
  });

  it('treats a same-teacher pointer of another kind as foreign', async () => {
    state.docs.set(
      pointerPath(uidA()),
      victimPointer({ kind: 'writing', teacherUid: TEACHER_UID })
    );
    const before = { ...state.docs.get(pointerPath(uidA())) };
    const result = await run(baseInput());
    expect(result.written).toBe(0);
    expect(state.docs.get(pointerPath(uidA()))).toEqual(before);
  });

  it('does not overwrite the other teacher pointer with a skip marker', async () => {
    state.docs.set(pointerPath(uidA()), victimPointer());
    const before = { ...state.docs.get(pointerPath(uidA())) };
    const result = await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(result.skippedExclusions).toHaveLength(1);
    expect(state.docs.get(pointerPath(uidA()))).toEqual(before);
  });

  it('still adds the caller own students beside a foreign-held one', async () => {
    state.docs.set(pointerPath(uidA()), victimPointer());
    const result = await run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
      })
    );
    expect(result.written).toBe(1);
    expect(pointerFor(SOURCED_B)).toMatchObject({ teacherUid: TEACHER_UID });
    expect(pointerFor(SOURCED_A)).toMatchObject({
      teacherUid: OTHER_TEACHER_UID,
    });
  });

  const takenMidCall = (extra: Record<string, unknown> = {}) => {
    let fired = false;
    return racedDb(() => {
      if (fired) return;
      fired = true;
      state.docs.set(pointerPath(uidA()), victimPointer(extra));
    });
  };

  it('does not overwrite a pointer another teacher creates between the read and the write', async () => {
    const result = await handleSetAssignmentTargets(
      takenMidCall() as never,
      TEACHER_UID,
      HMAC,
      baseInput(),
      () => Promise.resolve(ctx())
    );
    expect(result.written).toBe(0);
    expect(result.skipped).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: SOURCED_A },
        reason: 'not-in-teacher-classes',
      },
    ]);
    expect(pointerFor()).toMatchObject({ teacherUid: OTHER_TEACHER_UID });
    expect(state.docs.get(assignmentPath())).toMatchObject({
      targetStudents: [],
    });
  });

  it('does not delete a pointer that changed owner after it was read', async () => {
    await run(baseInput());
    const result = await handleSetAssignmentTargets(
      takenMidCall() as never,
      TEACHER_UID,
      HMAC,
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      }),
      () => Promise.resolve(ctx())
    );
    expect(result.removed).toBe(0);
    expect(pointerFor()).toMatchObject({ teacherUid: OTHER_TEACHER_UID });
  });

  it('does not recreate a pointer in a refresh when it was deleted after the read', async () => {
    await run(baseInput());
    let fired = false;
    const db = racedDb(() => {
      if (fired) return;
      fired = true;
      state.docs.delete(pointerPath(uidA()));
    });
    await handleSetAssignmentTargets(
      db as never,
      TEACHER_UID,
      HMAC,
      baseInput({ add: [], window: { dueAt: 5 } }),
      () => Promise.resolve(ctx())
    );
    expect(state.docs.has(pointerPath(uidA()))).toBe(false);
  });

  it('removes and re-adds the caller own pointers as before', async () => {
    await run(baseInput());
    expect(pointerFor()).toMatchObject({ teacherUid: TEACHER_UID });
    const result = await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    expect(result.removed).toBe(1);
    expect(state.docs.has(pointerPath(uidA()))).toBe(false);
    await run(baseInput());
    expect(pointerFor()).toMatchObject({
      teacherUid: TEACHER_UID,
      sessionId: ASSIGNMENT_ID,
    });
  });

  it('lets the caller re-point their own pointer to a new session', async () => {
    state.docs.set(
      pointerPath(uidA()),
      victimPointer({ teacherUid: TEACHER_UID, sessionId: 'old-session' })
    );
    const result = await run(baseInput());
    expect(result.written).toBe(1);
    expect(pointerFor()).toMatchObject({ sessionId: ASSIGNMENT_ID });
  });
});

describe('handleSetAssignmentTargets — already-targeted refresh', () => {
  const seedTwo = () =>
    run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
        window: { openAt: 100, closeAt: 200, dueAt: null },
      })
    );

  it('updates an existing pointer when only the override changes', async () => {
    await seedTwo();
    const created = pointerFor().createdAt;
    const result = await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    expect(result.updated).toBe(1);
    expect(pointerFor()).toMatchObject({
      override: { timeMultiplier: 2 },
      openAt: 100,
      createdAt: created,
    });
  });

  it('leaves unrelated targeted students untouched on an override edit', async () => {
    await seedTwo();
    state.writes.length = 0;
    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
        },
      })
    );
    expect('override' in pointerFor(SOURCED_B)).toBe(false);
    expect(
      state.writes.filter(
        (w) =>
          w.path ===
          pointerPath(
            computeStudentUid(SOURCED_B, HMAC, DEFAULT_CLASSLINK_ORG_ID)
          )
      )
    ).toHaveLength(0);
  });

  it('refreshes every current target when only the window changes', async () => {
    await seedTwo();
    const result = await run(baseInput({ add: [], window: { closeAt: 999 } }));
    expect(result.updated).toBe(2);
    expect(pointerFor().closeAt).toBe(999);
    expect(pointerFor(SOURCED_B).closeAt).toBe(999);
    expect(pointerFor().openAt).toBe(100);
  });

  it('is idempotent — a repeated edit rewrites the same values', async () => {
    await seedTwo();
    const edit = () =>
      run(
        baseInput({
          add: [],
          window: {},
          overridesBySourcedId: {
            [`classlink:${SOURCED_A}`]: { timeMultiplier: 2 },
          },
        })
      );
    await edit();
    const first = { ...pointerFor() };
    await edit();
    expect(pointerFor()).toMatchObject({
      override: { timeMultiplier: 2 },
      createdAt: first.createdAt,
    });
  });

  it('never creates a pointer for a listed ref that has none', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_B }],
    });
    const result = await run(
      baseInput({
        add: [],
        window: { closeAt: 999 },
      })
    );
    expect(result.updated).toBe(0);
    expect(
      state.docs.get(
        pointerPath(
          computeStudentUid(SOURCED_B, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
      )
    ).toBeUndefined();
  });

  it('mirrors an existing student override edit onto the assignment doc', async () => {
    await seedTwo();
    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { questionIds: ['q1'] },
        },
      })
    );
    expect(state.docs.get(assignmentPath())).toMatchObject({
      overridesByStudentUid: {
        [computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)]: {
          questionIds: ['q1'],
        },
      },
    });
  });

  it('never mirrors a uid for a forged stored ref the caller does not teach', async () => {
    const foreignKey = `classlink:${SOURCED_FOREIGN}`;
    const foreignUid = computeStudentUid(
      SOURCED_FOREIGN,
      HMAC,
      DEFAULT_CLASSLINK_ORG_ID
    );
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_FOREIGN }],
    });
    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: {
          [foreignKey]: { closeAt: 9_999, language: 'es', readAloud: true },
        },
      })
    );
    const doc = state.docs.get(assignmentPath()) ?? {};
    const keysOf = (v: unknown) =>
      typeof v === 'object' && v !== null ? Object.keys(v) : [];
    expect(keysOf(doc.overridesByStudentUid)).not.toContain(foreignUid);
    expect(keysOf(doc.servedLanguageByStudentUid)).not.toContain(foreignUid);
    expect(
      state.docs.get(`quiz_sessions/${ASSIGNMENT_ID}`)?.closeAt
    ).toBeUndefined();
  });

  it('lets an unbacked stored ref clear a mirror entry it already has', async () => {
    const key = `classlink:${SOURCED_B}`;
    const uidB = computeStudentUid(SOURCED_B, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_B }],
      overridesByStudentUid: { [uidB]: { closeAt: 9_999 } },
    });
    state.docs.set(`quiz_sessions/${ASSIGNMENT_ID}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
      closeAt: 9_999,
    });
    const result = await run(
      baseInput({ add: [], window: {}, overridesBySourcedId: { [key]: null } })
    );
    const mirror = state.docs.get(assignmentPath())?.overridesByStudentUid;
    expect(
      typeof mirror === 'object' && mirror !== null ? Object.keys(mirror) : []
    ).not.toContain(uidB);
    expect(
      state.docs.get(`quiz_sessions/${ASSIGNMENT_ID}`)?.closeAt
    ).toBeUndefined();
    expect(result.skipped).toEqual([]);
  });

  it('reports an unbacked stored ref override as skipped', async () => {
    const key = `classlink:${SOURCED_FOREIGN}`;
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_FOREIGN }],
    });
    for (const override of [{ timeMultiplier: 2 as const }, null]) {
      const result = await run(
        baseInput({
          add: [],
          window: {},
          overridesBySourcedId: { [key]: override },
        })
      );
      expect(result.skipped).toEqual([
        {
          ref: { kind: 'classlink', sourcedId: SOURCED_FOREIGN },
          reason: 'not-in-teacher-classes',
        },
      ]);
    }
  });

  it('never mirrors a uid for a stored ref backed by another teacher pointer', async () => {
    const foreignKey = `classlink:${SOURCED_FOREIGN}`;
    const foreignUid = computeStudentUid(
      SOURCED_FOREIGN,
      HMAC,
      DEFAULT_CLASSLINK_ORG_ID
    );
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      targetStudents: [{ kind: 'classlink', sourcedId: SOURCED_FOREIGN }],
    });
    state.docs.set(pointerPath(foreignUid), {
      kind: 'quiz',
      sessionId: ASSIGNMENT_ID,
      teacherUid: OTHER_TEACHER_UID,
    });
    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [foreignKey]: { language: 'es' } },
      })
    );
    const doc = state.docs.get(assignmentPath()) ?? {};
    const keysOf = (v: unknown) =>
      typeof v === 'object' && v !== null ? Object.keys(v) : [];
    expect(keysOf(doc.overridesByStudentUid)).not.toContain(foreignUid);
    expect(keysOf(doc.servedLanguageByStudentUid)).not.toContain(foreignUid);
  });
});

describe('handleSetAssignmentTargets — per-student effective window', () => {
  it('folds a per-student shift onto the pointer top-level window', async () => {
    await run(
      baseInput({
        window: { openAt: 100, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { openAt: 50, closeAt: 500 },
        },
      })
    );
    expect(pointerFor()).toMatchObject({ openAt: 50, closeAt: 500 });
  });

  it('falls back to the assignment window for a student with no shift', async () => {
    await run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
        window: { openAt: 100, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    expect(pointerFor().closeAt).toBe(500);
    expect(pointerFor(SOURCED_B).closeAt).toBe(200);
  });

  it('reverts to the assignment window when the shift is cleared', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      openAt: 100,
      closeAt: 200,
    });
    await run(
      baseInput({
        window: { openAt: 100, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    expect(pointerFor().closeAt).toBe(500);
    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    expect(pointerFor().closeAt).toBe(200);
  });

  it('keeps a stored shift when a later call only moves the assignment window', async () => {
    await run(
      baseInput({
        window: { openAt: 100, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    await run(baseInput({ add: [], window: { closeAt: 300 } }));
    expect(pointerFor().closeAt).toBe(500);
  });
});

describe('computeSessionCloseAt', () => {
  it('leaves an unbounded assignment unbounded', () => {
    expect(computeSessionCloseAt(null, [500, 900])).toBeNull();
  });

  it('widens to the furthest per-student extension', () => {
    expect(computeSessionCloseAt(200, [undefined, 500, 300])).toBe(500);
  });

  it('ignores per-student closes earlier than the assignment close', () => {
    expect(computeSessionCloseAt(200, [100, 150])).toBe(200);
  });

  it('ignores non-finite values', () => {
    expect(computeSessionCloseAt(200, [NaN, Infinity])).toBe(200);
  });
});

describe('handleSetAssignmentTargets — session close bound', () => {
  const sessionCloseAt = () =>
    state.docs.get(`quiz_sessions/${ASSIGNMENT_ID}`)?.closeAt;

  it('widens the session close to cover a per-student extension', async () => {
    await run(
      baseInput({
        window: { openAt: null, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    expect(sessionCloseAt()).toBe(500);
  });

  it('keeps the session close at the assignment close with no extension', async () => {
    await run(
      baseInput({ window: { openAt: null, closeAt: 200, dueAt: null } })
    );
    expect(sessionCloseAt()).toBe(200);
  });

  it('narrows back when the extension is cleared', async () => {
    state.docs.set(assignmentPath(), {
      id: ASSIGNMENT_ID,
      closeAt: 200,
    });
    await run(
      baseInput({
        window: { openAt: null, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    expect(sessionCloseAt()).toBe(200);
  });

  it('never bounds a session whose assignment has no close', async () => {
    await run(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    expect(sessionCloseAt()).toBeUndefined();
  });

  it('self-heals a stale session bound when the assignment itself is unbounded', async () => {
    await run(
      baseInput({
        window: { openAt: null, closeAt: 500, dueAt: null },
      })
    );
    expect(sessionCloseAt()).toBe(500);

    await run(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    expect(sessionCloseAt()).toBeUndefined();
  });

  it('widens the bound before the pointer docs land', async () => {
    await run(
      baseInput({
        window: { openAt: null, closeAt: 200, dueAt: null },
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { closeAt: 500 },
        },
      })
    );
    const boundIndex = state.writes.findIndex(
      (w) =>
        w.path === `quiz_sessions/${ASSIGNMENT_ID}` && w.data?.closeAt === 500
    );
    const pointerIndex = state.writes.findIndex((w) =>
      w.path.startsWith('student_assignments/')
    );
    expect(boundIndex).toBeGreaterThanOrEqual(0);
    expect(boundIndex).toBeLessThan(pointerIndex);
  });
});

describe('handleSetAssignmentTargets — class close beside the widened bound', () => {
  const session = () => state.docs.get(`quiz_sessions/${ASSIGNMENT_ID}`);
  const runFlagged = (input: SetAssignmentTargetsInput) =>
    handleSetAssignmentTargets(
      makeDb(state) as never,
      TEACHER_UID,
      HMAC,
      input,
      () => Promise.resolve(ctx()),
      []
    );
  const extended = baseInput({
    window: { openAt: null, closeAt: 200, dueAt: null },
    overridesBySourcedId: { [`classlink:${SOURCED_A}`]: { closeAt: 500 } },
  });

  it('keeps the class close when one student closes later', async () => {
    await runFlagged(extended);
    expect(session()?.closeAt).toBe(500);
    expect(session()?.studentWindows).toEqual({
      classCloseAt: 200,
      closeAt: 500,
    });
  });

  it('matches the class close once the extension is cleared', async () => {
    state.docs.set(assignmentPath(), { id: ASSIGNMENT_ID, closeAt: 200 });
    await runFlagged(extended);
    await runFlagged(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    expect(session()?.studentWindows).toEqual({
      classCloseAt: 200,
      closeAt: 200,
    });
  });

  it('marks an unbounded class as unbounded', async () => {
    await runFlagged(
      baseInput({
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: { closeAt: 500 } },
      })
    );
    expect(session()?.studentWindows).toEqual({
      classCloseAt: null,
      closeAt: null,
    });
  });
});

describe('studentWindowsMarker', () => {
  it('never puts the class close after the session close', () => {
    expect(studentWindowsMarker(200, 500)).toEqual({
      classCloseAt: 200,
      closeAt: 500,
    });
    expect(studentWindowsMarker(800, 500)).toEqual({
      classCloseAt: 500,
      closeAt: 500,
    });
    expect(studentWindowsMarker(null, 300)).toEqual({
      classCloseAt: 300,
      closeAt: 300,
    });
  });
});

describe('handleSetAssignmentTargets — excludedTargets', () => {
  it('marks an excluded student pointer instead of targeting them', async () => {
    const result = await run(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_B }],
      })
    );
    expect(result.written).toBe(1);
    const excludedPointer = state.docs.get(
      pointerPath(computeStudentUid(SOURCED_B, HMAC, DEFAULT_CLASSLINK_ORG_ID))
    ) as Record<string, unknown>;
    expect(excludedPointer.excluded).toBe(true);
    expect(excludedPointer.override).toBeUndefined();
  });

  it('keeps the class channel on for everyone else when a student is skipped', async () => {
    await run(
      baseInput({
        targetMode: 'class',
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    const session = state.docs.get(`quiz_sessions/${ASSIGNMENT_ID}`) as Record<
      string,
      unknown
    >;
    expect(session.individualTargeting).toBe(false);
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(assignment.targetMode).toBe('class');
  });

  it('marks an already-targeted student pointer on re-assign', async () => {
    await run(
      baseInput({ add: [{ kind: 'classlink', sourcedId: SOURCED_A }] })
    );
    expect(
      state.docs.get(
        pointerPath(
          computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
      )
    ).toBeDefined();
    await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    const pointer = state.docs.get(
      pointerPath(computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID))
    ) as Record<string, unknown>;
    expect(pointer.excluded).toBe(true);
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(assignment.targetStudents).toEqual([]);
    expect(assignment.excludedTargets).toEqual([
      { kind: 'classlink', sourcedId: SOURCED_A },
    ]);
  });

  it('clears the marker when the student is re-added', async () => {
    await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    await run(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        excludedTargets: [],
      })
    );
    const pointer = state.docs.get(
      pointerPath(computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID))
    ) as Record<string, unknown>;
    expect(pointer.excluded).toBeUndefined();
  });

  it('keeps the mirror and pointer override when a student is skipped', async () => {
    await run(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'es', readAloud: true },
        },
      })
    );
    await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const pointer = state.docs.get(pointerPath(uid)) as Record<string, unknown>;
    expect(pointer.excluded).toBe(true);
    expect(pointer.override).toEqual({ language: 'es', readAloud: true });
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(
      (assignment.overridesByStudentUid as Record<string, unknown>)[uid]
    ).toEqual({ language: 'es', readAloud: true });
  });

  it('clears the mirror and pointer override when a skip sends an explicit null', async () => {
    await run(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'es', readAloud: true },
        },
      })
    );
    await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    const pointer = state.docs.get(pointerPath(uid)) as Record<string, unknown>;
    expect(pointer.excluded).toBe(true);
    expect(pointer.override).toBeUndefined();
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(
      (assignment.overridesByStudentUid as Record<string, unknown>)[uid]
    ).toBeUndefined();
    expect(
      (assignment.servedLanguageByStudentUid as Record<string, unknown>)[uid]
    ).toBe('es');
  });

  it('keeps a language remnant in the mirror when a student is de-targeted', async () => {
    await run(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'es', timeMultiplier: 2 },
        },
      })
    );
    await run(
      baseInput({
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    const uid = computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
    expect(state.docs.get(pointerPath(uid))).toBeUndefined();
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(
      (assignment.servedLanguageByStudentUid as Record<string, unknown>)[uid]
    ).toBe('es');
  });

  it('keeps served languages of other students across calls', async () => {
    await run(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'es' },
        },
      })
    );
    await run(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_B }],
        overridesBySourcedId: {
          [`classlink:${SOURCED_B}`]: { language: 'fr' },
        },
      })
    );
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(assignment.servedLanguageByStudentUid).toEqual({
      [computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)]: 'es',
      [computeStudentUid(SOURCED_B, HMAC, DEFAULT_CLASSLINK_ORG_ID)]: 'fr',
    });
  });

  it('leaves the assignment doc untouched when the field is absent', async () => {
    const result = await run(baseInput());
    expect(result.written).toBe(1);
    expect(
      (state.docs.get(assignmentPath()) as Record<string, unknown>)
        .excludedTargets
    ).toBeUndefined();
  });

  it('persists only exclusions that resolved, and reports the rest', async () => {
    const result = await run(
      baseInput({
        add: [],
        excludedTargets: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: 'NOT-MY-STUDENT' },
        ],
      })
    );
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(assignment.excludedTargets).toEqual([
      { kind: 'classlink', sourcedId: SOURCED_A },
    ]);
    expect(result.skippedExclusions).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: 'NOT-MY-STUDENT' },
        reason: 'not-in-teacher-classes',
      },
    ]);
  });

  it('carries a prior exclusion forward when a later call skips someone else', async () => {
    await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      })
    );
    await run(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_B }],
      })
    );
    const assignment = state.docs.get(assignmentPath()) as Record<
      string,
      unknown
    >;
    expect(assignment.excludedTargets).toEqual([
      { kind: 'classlink', sourcedId: SOURCED_A },
      { kind: 'classlink', sourcedId: SOURCED_B },
    ]);
  });

  it('parses excludedTargets off the raw payload', () => {
    const { input } = parseSetAssignmentTargetsInput({
      assignmentId: ASSIGNMENT_ID,
      kind: 'quiz',
      sessionId: ASSIGNMENT_ID,
      excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
    });
    expect(input.excludedTargets).toEqual([
      { kind: 'classlink', sourcedId: SOURCED_A },
    ]);
  });

  it('leaves excludedTargets undefined when the caller omits it', () => {
    const { input } = parseSetAssignmentTargetsInput({
      assignmentId: ASSIGNMENT_ID,
      kind: 'quiz',
      sessionId: ASSIGNMENT_ID,
    });
    expect(input.excludedTargets).toBeUndefined();
  });
});

describe('handleSetAssignmentTargets — mixed class and student targets', () => {
  const CLASS_B = 'class-b';
  const SOURCED_C = 'sid-c';
  const sessionPath = `quiz_sessions/${ASSIGNMENT_ID}`;
  const mixedCtx = (): TargetAuthorizationContext => ({
    ...ctx(),
    classIdBySourcedId: new Map([
      [SOURCED_A, CLASS_A],
      [SOURCED_B, CLASS_A],
      [SOURCED_C, CLASS_B],
    ]),
  });
  const runMixed = (input: SetAssignmentTargetsInput) =>
    handleSetAssignmentTargets(
      makeDb(state) as never,
      TEACHER_UID,
      HMAC,
      input,
      () => Promise.resolve(mixedCtx())
    );
  const session = () => state.docs.get(sessionPath) as Record<string, unknown>;
  const assignment = () =>
    state.docs.get(assignmentPath()) as Record<string, unknown>;

  beforeEach(() => {
    state.docs.set(sessionPath, {
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [CLASS_A, CLASS_B],
      classId: CLASS_A,
    });
  });

  it('narrows the partial class while the whole class stays on the class channel', async () => {
    const result = await runMixed(
      baseInput({
        targetMode: 'class',
        add: [{ kind: 'classlink', sourcedId: SOURCED_C }],
        studentTargetClassIds: [CLASS_B],
      })
    );
    expect(result.written).toBe(1);
    expect(session().individualTargeting).toBe(false);
    expect(session().studentTargetClassIds).toEqual([CLASS_B]);
    expect(pointerFor(SOURCED_C).classId).toBe(CLASS_B);
    expect(assignment().targetMode).toBe('class');
    expect(assignment().studentTargetClassIds).toEqual([CLASS_B]);
    expect(assignment().targetStudents).toEqual([
      { kind: 'classlink', sourcedId: SOURCED_C },
    ]);
  });

  it('narrows a class the session stores with its district', async () => {
    state.docs.set(sessionPath, {
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [`lakeview:${CLASS_A}`, `lakeview:${CLASS_B}`],
      classId: `lakeview:${CLASS_A}`,
    });
    const result = await runMixed(
      baseInput({
        targetMode: 'class',
        add: [{ kind: 'classlink', sourcedId: SOURCED_C }],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        studentTargetClassIds: [CLASS_B, `lakeview:${CLASS_B}`],
      })
    );
    expect(result.skipped).toEqual([]);
    expect(session().studentTargetClassIds).toEqual([`lakeview:${CLASS_B}`]);
    expect(assignment().studentTargetClassIds).toEqual([`lakeview:${CLASS_B}`]);
    expect(pointerFor(SOURCED_C).classId).toBe(`lakeview:${CLASS_B}`);
    expect(pointerFor(SOURCED_A).classId).toBe(`lakeview:${CLASS_A}`);
  });

  it('skips a picked student whose class the run does not target, with no pointer', async () => {
    state.docs.set(sessionPath, {
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [CLASS_B],
      classId: CLASS_B,
    });
    const result = await runMixed(
      baseInput({
        targetMode: 'class',
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_C },
        ],
        studentTargetClassIds: [CLASS_B],
      })
    );
    expect(result.written).toBe(1);
    expect(result.skipped).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: SOURCED_A },
        reason: 'not-in-assigned-class',
      },
    ]);
    expect(pointerFor(SOURCED_A)).toBeUndefined();
    expect(pointerFor(SOURCED_C).classId).toBe(CLASS_B);
  });

  it('keeps Flashcards and Schoology runs on any teacher class, which admit pointer holders', async () => {
    for (const [kind, classIds] of [
      ['flashcards', [CLASS_B]],
      ['quiz', ['schoology:ctx-1']],
    ] as const) {
      state.docs.set(`${SESSION_COLLECTION_BY_KIND[kind]}/${ASSIGNMENT_ID}`, {
        teacherUid: TEACHER_UID,
        status: 'active',
        classIds,
        classId: classIds[0],
      });
      state.docs.set(
        `users/${TEACHER_UID}/${ASSIGNMENT_COLLECTION_BY_KIND[kind]}/${ASSIGNMENT_ID}`,
        { id: ASSIGNMENT_ID }
      );
      const result = await runMixed(
        baseInput({
          kind,
          sessionId: ASSIGNMENT_ID,
          targetMode: 'class',
          add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        })
      );
      expect({ kind, skipped: result.skipped }).toEqual({ kind, skipped: [] });
      state.docs.delete(
        pointerPath(
          computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID)
        )
      );
    }
  });

  it('writes the narrowing before any pointer lands', async () => {
    await runMixed(
      baseInput({
        targetMode: 'class',
        add: [{ kind: 'classlink', sourcedId: SOURCED_C }],
        studentTargetClassIds: [CLASS_B],
      })
    );
    const narrowAt = state.writes.findIndex(
      (w) => w.path === sessionPath && 'studentTargetClassIds' in (w.data ?? {})
    );
    const pointerAt = state.writes.findIndex((w) =>
      w.path.startsWith('student_assignments/')
    );
    expect(narrowAt).toBeGreaterThanOrEqual(0);
    expect(narrowAt).toBeLessThan(pointerAt);
  });

  it('refuses class ids the session does not target, before any write', async () => {
    await expect(
      runMixed(
        baseInput({
          targetMode: 'class',
          add: [{ kind: 'classlink', sourcedId: SOURCED_C }],
          studentTargetClassIds: [CLASS_B, 'class-elsewhere'],
        })
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(state.writes).toEqual([]);
    expect('studentTargetClassIds' in session()).toBe(false);
  });

  it('reveals a class going back to whole only after its pointers are deleted', async () => {
    await runMixed(
      baseInput({
        targetMode: 'class',
        add: [{ kind: 'classlink', sourcedId: SOURCED_C }],
        studentTargetClassIds: [CLASS_B],
      })
    );
    state.writes = [];
    await runMixed(
      baseInput({
        targetMode: 'class',
        add: [],
        remove: [{ kind: 'classlink', sourcedId: SOURCED_C }],
        window: {},
        studentTargetClassIds: [],
      })
    );
    expect(session().studentTargetClassIds).toBeUndefined();
    expect(assignment().studentTargetClassIds).toEqual([]);
    const deleteAt = state.writes.findIndex((w) => w.op === 'delete');
    const revealAt = state.writes.findIndex(
      (w) => w.path === sessionPath && 'studentTargetClassIds' in (w.data ?? {})
    );
    expect(deleteAt).toBeGreaterThanOrEqual(0);
    expect(revealAt).toBeGreaterThan(deleteAt);
  });

  it('keeps a stored narrowing when an old-shape call omits the field', async () => {
    await runMixed(
      baseInput({
        targetMode: 'class',
        add: [{ kind: 'classlink', sourcedId: SOURCED_C }],
        studentTargetClassIds: [CLASS_B],
      })
    );
    state.writes = [];
    await runMixed(
      baseInput({ targetMode: 'class', add: [], window: { dueAt: 5000 } })
    );
    expect(session().studentTargetClassIds).toEqual([CLASS_B]);
    expect(assignment().studentTargetClassIds).toEqual([CLASS_B]);
    expect(
      state.writes.some((w) => 'studentTargetClassIds' in (w.data ?? {}))
    ).toBe(false);
  });

  it('never writes the field for an old-shape class call', async () => {
    await runMixed(baseInput({ targetMode: 'class' }));
    expect('studentTargetClassIds' in session()).toBe(false);
    expect('studentTargetClassIds' in assignment()).toBe(false);
  });
});

describe('parseSetAssignmentTargetsInput — studentTargetClassIds', () => {
  const raw = (extra: Record<string, unknown>) => ({
    assignmentId: 'a',
    sessionId: 'a',
    kind: 'quiz',
    ...extra,
  });

  it('leaves the key out when the caller omits it', () => {
    expect(
      'studentTargetClassIds' in parseSetAssignmentTargetsInput(raw({})).input
    ).toBe(false);
  });

  it('dedupes and drops non-string ids', () => {
    expect(
      parseSetAssignmentTargetsInput(
        raw({
          targetMode: 'class',
          studentTargetClassIds: ['c1', 'c1', 7, '', 'c2'],
        })
      ).input.studentTargetClassIds
    ).toEqual(['c1', 'c2']);
  });

  it('accepts an empty list as a clear in any mode', () => {
    expect(
      parseSetAssignmentTargetsInput(raw({ studentTargetClassIds: [] })).input
        .studentTargetClassIds
    ).toEqual([]);
  });

  it('rejects a narrowing without targetMode class', () => {
    expect(() =>
      parseSetAssignmentTargetsInput(raw({ studentTargetClassIds: ['c1'] }))
    ).toThrow();
    expect(() =>
      parseSetAssignmentTargetsInput(
        raw({ targetMode: 'students', studentTargetClassIds: ['c1'] })
      )
    ).toThrow();
  });

  it('rejects a non-array value', () => {
    expect(() =>
      parseSetAssignmentTargetsInput(
        raw({ targetMode: 'class', studentTargetClassIds: 'c1' })
      )
    ).toThrow();
  });
});

describe('parseSetAssignmentTargetsInput', () => {
  it('rejects an unknown kind', () => {
    expect(() =>
      parseSetAssignmentTargetsInput({
        assignmentId: 'a',
        sessionId: 'a',
        kind: 'not-a-kind',
      })
    ).toThrow();
  });

  it('accepts every supported kind', () => {
    for (const kind of [
      'quiz',
      'video-activity',
      'guided-learning',
      'mini-app',
      'flashcards',
    ]) {
      expect(
        parseSetAssignmentTargetsInput({
          assignmentId: 'a',
          sessionId: 'a',
          kind,
        }).input.kind
      ).toBe(kind);
    }
  });

  it('reports malformed refs instead of dropping them silently', () => {
    const { input, skipped } = parseSetAssignmentTargetsInput({
      assignmentId: 'a',
      sessionId: 'a',
      kind: 'quiz',
      add: [{ kind: 'classlink' }, { kind: 'classlink', sourcedId: 'ok' }],
    });
    expect(input.add).toHaveLength(1);
    expect(skipped[0].reason).toBe('malformed-ref');
  });

  it('keeps an explicit null override key so it can clear, and drops bare keys', () => {
    const { input } = parseSetAssignmentTargetsInput({
      assignmentId: 'a',
      sessionId: 'a',
      kind: 'quiz',
      overridesBySourcedId: {
        'classlink:sid-a': null,
        'test:MiXeD@School.Edu': { timeMultiplier: 2 },
        'sid-bare': { timeMultiplier: 2 },
      },
    });
    expect(input.overridesBySourcedId).toEqual({
      'classlink:sid-a': null,
      'test:mixed@school.edu': { timeMultiplier: 2 },
    });
  });

  it('refuses an unparseable override value instead of reading it as a clear', () => {
    const { input, skipped } = parseSetAssignmentTargetsInput({
      assignmentId: 'a',
      sessionId: 'a',
      kind: 'quiz',
      overridesBySourcedId: {
        'classlink:sid-a': { someTypo: 1 },
        'classlink:sid-b': { timeMultiplier: 2 },
      },
    });
    expect(input.overridesBySourcedId).toEqual({
      'classlink:sid-b': { timeMultiplier: 2 },
    });
    expect(skipped).toContainEqual({
      ref: { kind: 'classlink', sourcedId: 'sid-a' },
      reason: 'malformed-override',
    });
  });

  it('distinguishes an absent window key from an explicit null', () => {
    const { input } = parseSetAssignmentTargetsInput({
      assignmentId: 'a',
      sessionId: 'a',
      kind: 'quiz',
      window: { closeAt: null, dueAt: 5 },
    });
    expect(input.window.openAt).toBeUndefined();
    expect(input.window.closeAt).toBeNull();
    expect(input.window.dueAt).toBe(5);
  });

  it('lowercases test-ref emails so uid derivation is case-stable', () => {
    const { input } = parseSetAssignmentTargetsInput({
      assignmentId: 'a',
      sessionId: 'a',
      kind: 'quiz',
      add: [{ kind: 'test', email: 'MiXeD@School.Edu' }],
    });
    expect(input.add[0]).toEqual({ kind: 'test', email: 'mixed@school.edu' });
  });
});

describe('isTestClassAuthority', () => {
  const EMAIL = 'teacher@orono.k12.mn.us';
  const ORG = 'orono';
  const check = () => isTestClassAuthority(makeDb(state) as never, EMAIL, ORG);

  it('denies a plain teacher who forged a testClassId onto their own roster', async () => {
    state.docs.set(`users/${TEACHER_UID}/rosters/forged`, {
      testClassId: 'mock-period-1',
    });
    state.docs.set(`organizations/${ORG}/members/${EMAIL}`, {
      roleId: 'teacher',
    });
    await expect(check()).resolves.toBe(false);
  });

  it('denies a caller with no member doc at all', async () => {
    await expect(check()).resolves.toBe(false);
  });

  it('allows a domain admin', async () => {
    state.docs.set(`organizations/${ORG}/members/${EMAIL}`, {
      roleId: 'domain_admin',
    });
    await expect(check()).resolves.toBe(true);
  });

  it('denies a building admin even though the sync mirrors an /admins doc', async () => {
    state.docs.set(`admins/${EMAIL}`, {});
    state.docs.set(`organizations/${ORG}/members/${EMAIL}`, {
      roleId: 'building_admin',
    });
    await expect(check()).resolves.toBe(false);
  });

  it('allows an active operator super admin and refuses a deactivated one', async () => {
    state.docs.set(`organizations/${ORG}/members/${EMAIL}`, {
      roleId: 'super_admin',
      status: 'active',
    });
    await expect(check()).resolves.toBe(true);
    state.docs.set(`organizations/${ORG}/members/${EMAIL}`, {
      roleId: 'super_admin',
      status: 'inactive',
    });
    await expect(check()).resolves.toBe(false);
  });

  it('refuses an address listed only in the retired legacy user_roles list', async () => {
    state.docs.set('admin_settings/user_roles', {
      superAdmins: ['Teacher@Orono.k12.mn.us'],
    });
    await expect(check()).resolves.toBe(false);
  });

  it('refuses a legacy-listed email whose operator member doc is deactivated', async () => {
    state.docs.set('admin_settings/user_roles', {
      superAdmins: ['Teacher@Orono.k12.mn.us'],
    });
    state.docs.set(`organizations/orono/members/${EMAIL}`, {
      roleId: 'teacher',
      status: 'inactive',
    });
    await expect(check()).resolves.toBe(false);
  });

  it('allows an operator-org member with roleId super_admin', async () => {
    state.docs.set(`organizations/orono/members/${EMAIL}`, {
      roleId: 'super_admin',
    });
    await expect(check()).resolves.toBe(true);
  });
});

describe('targetRefsFromAssignment', () => {
  it('reads a stored array past MAX_TARGET_REFS rather than truncating it', () => {
    const refs = targetRefsFromAssignment({
      targetStudents: Array.from({ length: MAX_TARGET_REFS + 50 }, (_, i) => ({
        kind: 'classlink',
        sourcedId: `sid-${i}`,
      })),
    });
    expect(refs).toHaveLength(MAX_TARGET_REFS + 50);
    expect(refs[MAX_TARGET_REFS + 49]).toEqual({
      kind: 'classlink',
      sourcedId: `sid-${MAX_TARGET_REFS + 49}`,
    });
  });
});

describe('refKey', () => {
  it('namespaces by kind so a test email cannot collide with a sourcedId', () => {
    expect(refKey({ kind: 'classlink', sourcedId: 'x@y.z' })).not.toBe(
      refKey({ kind: 'test', email: 'x@y.z' })
    );
  });

  it('preserves sourcedId case and lowercases test emails', () => {
    expect(refKey({ kind: 'classlink', sourcedId: 'SID-A' })).toBe(
      'classlink:SID-A'
    );
    expect(refKey({ kind: 'test', email: 'kid@school.edu' })).toBe(
      'test:kid@school.edu'
    );
  });
});

describe('sanitizeOverride', () => {
  it('keeps text, https link and Drive file supports, capped', () => {
    const out = sanitizeOverride({
      supports: [
        { kind: 'text', title: ' Word bank ', text: 'cell, nucleus' },
        { kind: 'link', title: 'Notes', url: 'https://example.org/a' },
        { kind: 'drive', title: 'Diagram', fileId: '1AbCdEfGhIjKlMnOp' },
        { kind: 'link', title: 'Bad', url: 'javascript:alert(1)' },
        { kind: 'link', title: 'Plain', url: 'http://example.org' },
        { kind: 'drive', title: 'Bad id', fileId: '../../x' },
        { kind: 'text', title: '', text: 'no title' },
        { kind: 'text', title: 'Long', text: 'x'.repeat(5000) },
        { kind: 'text', title: 'Fifth', text: 'ok' },
        { kind: 'text', title: 'Sixth', text: 'over the cap' },
      ],
    });
    expect(out?.supports?.map((s) => s.title)).toEqual([
      'Word bank',
      'Notes',
      'Diagram',
      'Long',
      'Fifth',
    ]);
    const long = out?.supports?.[3];
    expect(long?.kind === 'text' && long.text.length).toBe(1000);
  });

  it('keeps speech to text only when true', () => {
    expect(sanitizeOverride({ speechToText: true })).toEqual({
      speechToText: true,
    });
    expect(sanitizeOverride({ speechToText: 'yes' })).toBeNull();
  });

  it('keeps modified questions only when true', () => {
    expect(sanitizeOverride({ modifiedQuestions: true })).toEqual({
      modifiedQuestions: true,
    });
    expect(sanitizeOverride({ modifiedQuestions: 'yes' })).toBeNull();
  });

  it('drops supports that are not a list', () => {
    expect(sanitizeOverride({ supports: 'x' })).toBeNull();
  });

  it('drops unknown keys', () => {
    expect(sanitizeOverride({ timeMultiplier: 2, evil: 'x' })).toEqual({
      timeMultiplier: 2,
    });
  });

  it('rejects an unsupported time multiplier', () => {
    expect(sanitizeOverride({ timeMultiplier: 99 })).toBeNull();
  });

  it('keeps 2 or 3 Flashcards answer choices only', () => {
    expect(sanitizeOverride({ answerChoices: 3 })).toEqual({
      answerChoices: 3,
    });
    expect(sanitizeOverride({ answerChoices: 2 })).toEqual({
      answerChoices: 2,
    });
    expect(sanitizeOverride({ answerChoices: 1 })).toBeNull();
    expect(sanitizeOverride({ answerChoices: 4 })).toBeNull();
  });

  it('keeps the supported override surface', () => {
    expect(
      sanitizeOverride({
        timeMultiplier: 'unlimited',
        questionIds: ['q1', 'q2'],
        hiddenOptionIdsByQuestion: { q1: ['o1'] },
        tabWarningThreshold: 'off',
        readAloud: true,
        openAt: 1,
        closeAt: 2,
      })
    ).toEqual({
      timeMultiplier: 'unlimited',
      questionIds: ['q1', 'q2'],
      hiddenOptionIdsByQuestion: { q1: ['o1'] },
      tabWarningThreshold: 'off',
      readAloud: true,
      openAt: 1,
      closeAt: 2,
    });
  });

  it('keeps a tab-away limit, clamped to 5-300 seconds, or off', () => {
    expect(sanitizeOverride({ tabAwayLimit: 90 })).toEqual({
      tabAwayLimit: 90,
    });
    expect(sanitizeOverride({ tabAwayLimit: 1 })).toEqual({ tabAwayLimit: 5 });
    expect(sanitizeOverride({ tabAwayLimit: 9000 })).toEqual({
      tabAwayLimit: 300,
    });
    expect(sanitizeOverride({ tabAwayLimit: 'off' })).toEqual({
      tabAwayLimit: 'off',
    });
    expect(sanitizeOverride({ tabAwayLimit: 'forever' })).toBeNull();
  });

  it('drops a non-true readAloud value', () => {
    expect(sanitizeOverride({ readAloud: 'yes', timeMultiplier: 2 })).toEqual({
      timeMultiplier: 2,
    });
  });

  it('returns null for a payload with nothing recognizable', () => {
    expect(sanitizeOverride({ nope: true })).toBeNull();
  });
});

describe('sanitizeOverride blockCopyPaste', () => {
  it('keeps an explicit block or allow and drops anything else', () => {
    expect(sanitizeOverride({ blockCopyPaste: true })).toEqual({
      blockCopyPaste: true,
    });
    expect(sanitizeOverride({ blockCopyPaste: false })).toEqual({
      blockCopyPaste: false,
    });
    expect(sanitizeOverride({ blockCopyPaste: 'yes' })).toBeNull();
  });
});

describe('sanitizeOverride language', () => {
  it('keeps a well-formed BCP-47 tag and trims it', () => {
    expect(sanitizeOverride({ language: ' es ' })).toEqual({ language: 'es' });
    expect(sanitizeOverride({ language: 'hmn' })).toEqual({ language: 'hmn' });
    expect(sanitizeOverride({ language: 'es-US' })).toEqual({
      language: 'es-US',
    });
  });

  it('drops a malformed or non-string tag rather than writing it', () => {
    for (const bad of ['', 'not a tag!', 'e', 'toolongsubtag', 42, null, {}]) {
      expect(sanitizeOverride({ language: bad })).toBeNull();
    }
    const overlong = 'aa' + '-abcdefgh'.repeat(4);
    expect(overlong.length).toBeGreaterThan(35);
    expect(sanitizeOverride({ language: overlong })).toBeNull();
  });

  it('carries language alongside the other sanitized fields', () => {
    expect(
      sanitizeOverride({ language: 'so', timeMultiplier: 2, bogus: 1 })
    ).toEqual({ language: 'so', timeMultiplier: 2 });
  });
});

describe('handleSetAssignmentTargets - read-aloud locale scope', () => {
  const runWithHook = (
    input: SetAssignmentTargetsInput,
    hook: (sessionId: string, locales: string[]) => Promise<void>
  ) =>
    handleSetAssignmentTargets(
      makeDb(state) as never,
      TEACHER_UID,
      HMAC,
      input,
      () => Promise.resolve(ctx()),
      [],
      hook
    );

  it('passes the flagged student locale to the re-prepare', async () => {
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true, language: 'es' },
        },
      }),
      hook
    );
    expect(hook).toHaveBeenCalledWith(ASSIGNMENT_ID, ['es']);
  });

  it('omits a locale held only by a student without read-aloud', async () => {
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true },
          [`classlink:${SOURCED_B}`]: { language: 'es' },
        },
      }),
      hook
    );
    expect(hook).toHaveBeenCalledWith(ASSIGNMENT_ID, []);
  });

  it('includes every targeted locale when the session reads aloud for all', async () => {
    state.docs.set(`quiz_sessions/${ASSIGNMENT_ID}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
      readAloudAll: true,
    });
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true },
          [`classlink:${SOURCED_B}`]: { language: 'es' },
        },
      }),
      hook
    );
    expect(hook).toHaveBeenCalledWith(ASSIGNMENT_ID, ['es']);
  });

  it('omits a voiceless locale from the re-prepare scope', async () => {
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        add: [
          { kind: 'classlink', sourcedId: SOURCED_A },
          { kind: 'classlink', sourcedId: SOURCED_B },
        ],
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true, language: 'so' },
          [`classlink:${SOURCED_B}`]: { readAloud: true, language: 'es' },
        },
      }),
      hook
    );
    expect(hook).toHaveBeenCalledWith(ASSIGNMENT_ID, ['es']);
  });

  it('stays silent while the flagged student is skipped', async () => {
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true, language: 'es' },
        },
      }),
      hook
    );
    hook.mockClear();
    await runWithHook(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      }),
      hook
    );
    expect(hook).not.toHaveBeenCalled();
  });

  it('fires again when a skipped student is restored with their override', async () => {
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { readAloud: true, language: 'es' },
        },
      }),
      hook
    );
    await runWithHook(
      baseInput({
        add: [],
        excludedTargets: [{ kind: 'classlink', sourcedId: SOURCED_A }],
      }),
      hook
    );
    hook.mockClear();
    await runWithHook(
      baseInput({
        add: [{ kind: 'classlink', sourcedId: SOURCED_A }],
        excludedTargets: [],
      }),
      hook
    );
    expect(hook).toHaveBeenCalledWith(ASSIGNMENT_ID, ['es']);
    const pointer = state.docs.get(
      pointerPath(computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID))
    ) as Record<string, unknown>;
    expect(pointer.excluded).toBeUndefined();
    expect(pointer.override).toEqual({ readAloud: true, language: 'es' });
  });

  it('fires on a language-only change under readAloudAll', async () => {
    state.docs.set(`quiz_sessions/${ASSIGNMENT_ID}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
      readAloudAll: true,
    });
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'es' },
        },
      }),
      hook
    );
    expect(hook).toHaveBeenCalledWith(ASSIGNMENT_ID, ['es']);
  });

  it('does not fire on a voiceless language change under readAloudAll', async () => {
    state.docs.set(`quiz_sessions/${ASSIGNMENT_ID}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
      readAloudAll: true,
    });
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'so' },
        },
      }),
      hook
    );
    expect(hook).not.toHaveBeenCalled();
  });

  it('does not fire on a language-only change without readAloudAll', async () => {
    const hook = vi.fn(() => Promise.resolve());
    await runWithHook(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { language: 'es' },
        },
      }),
      hook
    );
    expect(hook).not.toHaveBeenCalled();
  });
});

describe('setAssignmentTargetsV1 onCall wrapper — caller identity verification', () => {
  type CallableHandler = (request: {
    auth?: { uid: string; token: Record<string, unknown> };
    data: unknown;
  }) => Promise<unknown>;

  const handler = setAssignmentTargetsV1 as unknown as CallableHandler;
  const EMAIL = 'teacher@orono.k12.mn.us';

  const payload = {
    assignmentId: ASSIGNMENT_ID,
    kind: 'quiz',
    sessionId: ASSIGNMENT_ID,
    add: [],
    remove: [],
    overridesBySourcedId: {},
    window: {},
  };

  beforeEach(() => {
    (admin.firestore as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      makeDb(state)
    );
  });

  it('SECURITY: rejects a self-reported teacher email that is not verified', async () => {
    await expect(
      handler({
        auth: {
          uid: TEACHER_UID,
          token: { email: EMAIL, email_verified: false },
        },
        data: payload,
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(state.writes).toHaveLength(0);
  });

  it('rejects a token with no email_verified claim at all', async () => {
    await expect(
      handler({
        auth: { uid: TEACHER_UID, token: { email: EMAIL } },
        data: payload,
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('allows a verified teacher email through past the identity gate', async () => {
    const res = await handler({
      auth: {
        uid: TEACHER_UID,
        token: { email: EMAIL, email_verified: true },
      },
      data: payload,
    });
    expect(res).toMatchObject({ written: 0 });
  });
});

type PagedConfig = { params?: { offset?: string; limit?: string } };

describe('loadClassLinkMembership', () => {
  const route = (users: unknown[]) =>
    axiosGet.mockImplementation((url: string) => {
      if (url.endsWith('/users')) return Promise.resolve({ data: { users } });
      if (url.endsWith('/classes')) {
        return Promise.resolve({ data: { classes: [{ sourcedId: CLASS_A }] } });
      }
      if (url.endsWith(`/classes/${CLASS_A}/students`)) {
        return Promise.resolve({ data: { users: [{ sourcedId: SOURCED_A }] } });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });

  beforeEach(() => {
    axiosGet.mockReset();
  });

  it("resolves a teacher's taught-class students", async () => {
    route([{ sourcedId: 'T1', role: 'teacher' }]);
    const out = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      [CLASS_A],
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(out.get(SOURCED_A)).toBe(CLASS_A);
  });

  it('reads every taught class when no candidate list is given, and still nothing for a student', async () => {
    route([{ sourcedId: 'T1', role: 'teacher' }]);
    const all = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      null,
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(all.get(SOURCED_A)).toBe(CLASS_A);
    route([{ sourcedId: 'S1', role: 'student' }]);
    expect(
      (
        await loadClassLinkMembership(
          'kid@orono.k12.mn.us',
          null,
          'id',
          'secret',
          'https://tenant.example'
        )
      ).size
    ).toBe(0);
  });

  it('records every taught class a student is in, keeping the first as the default', async () => {
    axiosGet.mockImplementation((url: string) => {
      if (url.endsWith('/users'))
        return Promise.resolve({
          data: { users: [{ sourcedId: 'T1', role: 'teacher' }] },
        });
      if (url.endsWith('/classes'))
        return Promise.resolve({
          data: { classes: [{ sourcedId: CLASS_A }, { sourcedId: 'class-b' }] },
        });
      return Promise.resolve({ data: { users: [{ sourcedId: SOURCED_A }] } });
    });
    const all = new Map<string, string[]>();
    const out = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      [CLASS_A, 'class-b'],
      'id',
      'secret',
      'https://tenant.example',
      undefined,
      all
    );
    expect(out.get(SOURCED_A)).toBe(CLASS_A);
    expect(all.get(`classlink:${SOURCED_A}`)).toEqual([CLASS_A, 'class-b']);
  });

  it('pages through a class bigger than one page of students', async () => {
    const page = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        sourcedId: `kid-${from + i}`,
      }));
    axiosGet.mockImplementation(
      (url: string, config?: { params?: { offset?: string } }) => {
        if (url.endsWith('/users'))
          return Promise.resolve({
            data: { users: [{ sourcedId: 'T1', role: 'teacher' }] },
          });
        if (url.endsWith('/classes'))
          return Promise.resolve({
            data: { classes: [{ sourcedId: CLASS_A }] },
          });
        const offset = Number(config?.params?.offset ?? 0);
        return Promise.resolve({
          data: { users: offset === 0 ? page(0, 200) : page(200, 50) },
        });
      }
    );
    const out = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      [CLASS_A],
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(out.size).toBe(250);
    expect(out.get('kid-249')).toBe(CLASS_A);
  });

  it('fails rather than return a class it cannot prove it read in full', async () => {
    axiosGet.mockImplementation((url: string) => {
      if (url.endsWith('/users'))
        return Promise.resolve({
          data: { users: [{ sourcedId: 'T1', role: 'teacher' }] },
        });
      if (url.endsWith('/classes'))
        return Promise.resolve({ data: { classes: [{ sourcedId: CLASS_A }] } });
      return Promise.resolve({
        data: {
          users: Array.from({ length: 200 }, (_, i) => ({
            sourcedId: `k${i}`,
          })),
        },
      });
    });
    await expect(
      loadClassLinkMembership(
        'teacher@orono.k12.mn.us',
        [CLASS_A],
        'id',
        'secret',
        'https://tenant.example'
      )
    ).rejects.toThrow('page cap');
  });

  const manyClasses = (count: number, onStudents?: () => void) => {
    axiosGet.mockImplementation((url: string, config?: PagedConfig) => {
      if (url.endsWith('/users'))
        return Promise.resolve({
          data: { users: [{ sourcedId: 'T1', role: 'teacher' }] },
        });
      if (url.endsWith('/classes')) {
        const offset = Number(config?.params?.offset ?? 0);
        const limit = Number(config?.params?.limit ?? count);
        return Promise.resolve({
          data: {
            classes: Array.from({ length: count }, (_, i) => ({
              sourcedId: `class-${i}`,
            })).slice(offset, offset + limit),
          },
        });
      }
      if (/\/students$/.test(url)) onStudents?.();
      const classId = /\/classes\/([^/]+)\/students$/.exec(url)?.[1] ?? '';
      return Promise.resolve({
        data: { users: [{ sourcedId: `kid-of-${classId}` }] },
      });
    });
  };

  it('reads every taught class past the old 40-class cap when no list is given', async () => {
    manyClasses(120);
    const out = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      null,
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(out.size).toBe(120);
    expect(out.get('kid-of-class-119')).toBe('class-119');
  });

  it('pages the teacher class list, so a class on page two is still authorized', async () => {
    manyClasses(250);
    const out = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      ['class-230'],
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(out.get('kid-of-class-230')).toBe('class-230');
    const classCalls = (axiosGet.mock.calls as unknown[][]).filter((c) =>
      String(c[0]).endsWith('/classes')
    );
    expect(classCalls).toHaveLength(2);
  });

  it('fails loudly when reading every class runs past the time budget', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      manyClasses(30, () => vi.setSystemTime(Date.now() + 100_000));
      await expect(
        loadClassLinkMembership(
          'teacher@orono.k12.mn.us',
          null,
          'id',
          'secret',
          'https://tenant.example'
        )
      ).rejects.toThrow('time budget');
    } finally {
      vi.useRealTimers();
    }
  });

  const slowClassLink = (classCount: number, lookupMs = 0) => {
    axiosGet.mockImplementation(async (url: string, config?: PagedConfig) => {
      const startedAt = Date.now();
      await Promise.resolve();
      const finish = <T>(data: T) => {
        const lookup = url.endsWith('/users') || url.endsWith('/classes');
        const took = lookup ? lookupMs : CLASSLINK_TIMEOUT_MS;
        vi.setSystemTime(Math.max(Date.now(), startedAt + took));
        return { data };
      };
      if (url.endsWith('/users'))
        return finish({ users: [{ sourcedId: 'T1', role: 'teacher' }] });
      if (url.endsWith('/classes')) {
        const offset = Number(config?.params?.offset ?? 0);
        const limit = Number(config?.params?.limit ?? classCount);
        return finish({
          classes: Array.from({ length: classCount }, (_, i) => ({
            sourcedId: `class-${i}`,
          })).slice(offset, offset + limit),
        });
      }
      return finish({
        users: Array.from({ length: 200 }, (_, i) => ({
          sourcedId: `kid-${url}-${String(config?.params?.offset)}-${i}`,
        })),
      });
    });
  };

  it('counts the teacher lookup and class list against the time budget', async () => {
    vi.useFakeTimers({ now: 0, toFake: ['Date'] });
    try {
      slowClassLink(250, 50_000);
      const read = loadClassLinkMembership(
        'teacher@orono.k12.mn.us',
        ['class-230'],
        'id',
        'secret',
        'https://tenant.example'
      );
      await expect(read).rejects.toThrow('time budget');
      const studentCalls = (axiosGet.mock.calls as unknown[][]).filter((c) =>
        /\/students$/.test(String(c[0]))
      );
      expect(studentCalls).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a paging read within one request of the budget, inside the function timeout', async () => {
    vi.useFakeTimers({ now: 0, toFake: ['Date'] });
    try {
      slowClassLink(1, CLASSLINK_TIMEOUT_MS);
      await expect(
        loadClassLinkMembership(
          'teacher@orono.k12.mn.us',
          null,
          'id',
          'secret',
          'https://tenant.example'
        )
      ).rejects.toThrow('time budget');
      expect(Date.now()).toBeLessThanOrEqual(
        CLASSLINK_TOTAL_BUDGET_MS + CLASSLINK_TIMEOUT_MS
      );
      expect(Date.now()).toBeLessThanOrEqual(
        CLASSLINK_FUNCTION_TIMEOUT_SECONDS * 1000
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails loudly, never with a partial set, past the taught-class ceiling', async () => {
    manyClasses(MAX_TAUGHT_CLASSES + 1);
    await expect(
      loadClassLinkMembership(
        'teacher@orono.k12.mn.us',
        null,
        'id',
        'secret',
        'https://tenant.example'
      )
    ).rejects.toThrow('too many classes');
  });

  it('puts a timeout on every ClassLink call', async () => {
    route([{ sourcedId: 'T1', role: 'teacher' }]);
    await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      [CLASS_A],
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(axiosGet).toHaveBeenCalledTimes(3);
    for (const call of axiosGet.mock.calls as unknown[][]) {
      expect((call[1] as { timeout?: number }).timeout).toBe(
        CLASSLINK_TIMEOUT_MS
      );
    }
  });

  it('SECURITY: a student-only OneRoster caller resolves to no classes', async () => {
    route([{ sourcedId: 'S1', roles: [{ role: 'student' }] }]);
    const out = await loadClassLinkMembership(
      'kid@orono.k12.mn.us',
      [CLASS_A],
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(out.size).toBe(0);
    expect(axiosGet).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no role at all', [{ sourcedId: 'X1' }]],
    [
      'only a primary roleType',
      [{ sourcedId: 'X1', roles: [{ roleType: 'primary' }] }],
    ],
    ['a guardian', [{ sourcedId: 'X1', role: 'guardian' }]],
    ['only a student', [{ sourcedId: 'X1', role: 'student' }]],
  ])(
    'SECURITY: a record with %s resolves to no classes',
    async (_label, users) => {
      route(users);
      const out = await loadClassLinkMembership(
        'kid@orono.k12.mn.us',
        [CLASS_A],
        'id',
        'secret',
        'https://tenant.example'
      );
      expect(out.size).toBe(0);
      expect(axiosGet).toHaveBeenCalledTimes(1);
    }
  );

  it('uses the staff record when a student record shares the address', async () => {
    route([
      { sourcedId: 'S1', role: 'student' },
      { sourcedId: 'T1', roles: [{ roleType: 'primary', role: 'teacher' }] },
    ]);
    const out = await loadClassLinkMembership(
      'teacher@orono.k12.mn.us',
      [CLASS_A],
      'id',
      'secret',
      'https://tenant.example'
    );
    expect(out.get(SOURCED_A)).toBe(CLASS_A);
    expect(axiosGet).toHaveBeenCalledWith(
      'https://tenant.example/ims/oneroster/v1p1/users/T1/classes',
      expect.anything()
    );
  });
});

describe('handleSetAssignmentTargets — own Opens and Closes on a class-gated quiz', () => {
  const sessionPath = `quiz_sessions/${ASSIGNMENT_ID}`;
  const uidA = () =>
    computeStudentUid(SOURCED_A, HMAC, DEFAULT_CLASSLINK_ORG_ID);
  const runPasses = (input: SetAssignmentTargetsInput) =>
    handleSetAssignmentTargets(
      makeDb(state) as never,
      TEACHER_UID,
      HMAC,
      input,
      () => Promise.resolve(ctx()),
      []
    );
  const windowed = baseInput({
    overridesBySourcedId: {
      [`classlink:${SOURCED_A}`]: { openAt: 4e12, closeAt: 5e12 },
    },
  });
  const gate = (studentTimes = true) =>
    state.docs.set(sessionPath, {
      teacherUid: TEACHER_UID,
      status: 'active',
      ...(studentTimes ? { studentTimes: true } : {}),
      periodAccess: { [CLASS_A]: { state: 'closed', closedAt: 1 } },
      studentAccess: { other: 5_000 },
      studentAccessFrom: { other: 1_000 },
    });

  it('lets the student in on their own time and holds the run', async () => {
    gate();
    await runPasses(windowed);
    const session = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(session.studentAccess).toEqual({ other: 5_000, [uidA()]: 5e12 });
    expect(session.studentAccessFrom).toEqual({
      other: 1_000,
      [uidA()]: 4e12,
    });
    const hold = {
      until: 5e12,
      students: { [uidA()]: { from: 4e12, until: 5e12 } },
    };
    expect(session.passHold).toEqual(hold);
    expect(state.docs.get(assignmentPath())?.passHold).toEqual(hold);
  });

  it('removes the pass when the time is cleared', async () => {
    gate();
    await runPasses(windowed);
    await runPasses(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    const session = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(session.studentAccess).toEqual({ other: 5_000 });
    expect(session.studentAccessFrom).toEqual({ other: 1_000 });
    expect((session.passHold as { students: object }).students).toEqual({});
  });

  it('rewrites a pass a failed call left missing', async () => {
    gate();
    await runPasses(windowed);
    const session = state.docs.get(sessionPath) as Record<string, unknown>;
    state.docs.set(sessionPath, {
      ...session,
      studentAccess: { other: 5_000 },
      studentAccessFrom: { other: 1_000 },
    });
    await runPasses(windowed);
    expect(
      (state.docs.get(sessionPath) as Record<string, unknown>).studentAccess
    ).toEqual({ other: 5_000, [uidA()]: 5e12 });
  });

  it('ends a reopen when the server removes that student pass', async () => {
    gate();
    await runPasses(windowed);
    const responses = `${sessionPath}/responses`;
    state.docs.set(sessionPath, {
      ...(state.docs.get(sessionPath) as Record<string, unknown>),
      reopenedFor: [uidA(), 'other'],
    });
    state.docs.set(assignmentPath(), {
      ...(state.docs.get(assignmentPath()) as Record<string, unknown>),
      reopenedFor: [uidA(), 'other'],
    });
    state.docs.set(`${responses}/a`, {
      studentUid: uidA(),
      unlocked: true,
      unlockKind: 'reopen',
    });
    state.docs.set(`${responses}/m`, {
      studentUid: uidA(),
      unlocked: true,
      unlockKind: 'manual',
    });
    state.docs.set(`${responses}/o`, {
      studentUid: 'other',
      unlocked: true,
      unlockKind: 'reopen',
    });
    await runPasses(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    const session = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(session.reopenedFor).toEqual(['other']);
    expect(session.studentAccess).toEqual({ other: 5_000 });
    expect(state.docs.get(assignmentPath())?.reopenedFor).toEqual(['other']);
    expect(state.docs.get(`${responses}/a`)).toEqual({
      studentUid: uidA(),
      unlocked: false,
    });
    expect(state.docs.get(`${responses}/m`)).toEqual({
      studentUid: uidA(),
      unlocked: true,
      unlockKind: 'manual',
    });
    expect(state.docs.get(`${responses}/o`)).toEqual({
      studentUid: 'other',
      unlocked: true,
      unlockKind: 'reopen',
    });
  });

  it('leaves the reopen alone when the pass only changes', async () => {
    gate();
    await runPasses(windowed);
    state.docs.set(sessionPath, {
      ...(state.docs.get(sessionPath) as Record<string, unknown>),
      reopenedFor: [uidA()],
    });
    state.docs.set(`${sessionPath}/responses/a`, {
      studentUid: uidA(),
      unlocked: true,
      unlockKind: 'reopen',
    });
    await runPasses(
      baseInput({
        overridesBySourcedId: {
          [`classlink:${SOURCED_A}`]: { openAt: 4e12, closeAt: 6e12 },
        },
      })
    );
    const session = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(session.reopenedFor).toEqual([uidA()]);
    expect(state.docs.get(`${sessionPath}/responses/a`)?.unlockKind).toBe(
      'reopen'
    );
  });

  it('writes and clears a marked pass on an ordinary class run', async () => {
    gate(false);
    state.docs.set(sessionPath, {
      ...(state.docs.get(sessionPath) as Record<string, unknown>),
      periodAccess: { [CLASS_A]: { state: 'open' } },
    });
    await runPasses(windowed);
    const saved = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(saved.studentAccess).toEqual({ other: 5_000, [uidA()]: 5e12 });
    expect(saved.studentAccessFrom).toEqual({ other: 1_000, [uidA()]: 4e12 });
    expect(saved.studentOwnTimes).toEqual({
      [uidA()]: { openAt: 4e12 },
    });
    expect(state.docs.get(assignmentPath())?.ownTimesByStudentUid).toEqual({
      [uidA()]: {
        openAt: 4e12,
        closeAt: 5e12,
        classId: CLASS_A,
        from: 4e12,
        until: 5e12,
      },
    });
    expect(saved.passHold).toBeUndefined();

    await runPasses(
      baseInput({
        add: [],
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: null },
      })
    );
    const cleared = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(cleared.studentAccess).toEqual({ other: 5_000 });
    expect(cleared.studentAccessFrom).toEqual({ other: 1_000 });
    expect(cleared.studentOwnTimes).toEqual({});
  });

  it('runs an earlier Opens alone to the close of the class the student is in', async () => {
    gate(false);
    state.docs.set(sessionPath, {
      ...(state.docs.get(sessionPath) as Record<string, unknown>),
      periodAccess: {
        [CLASS_A]: { state: 'open', openAt: 4.5e12, closeAt: 4.8e12 },
      },
    });
    await runPasses(
      baseInput({
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: { openAt: 4e12 } },
      })
    );
    const saved = state.docs.get(sessionPath) as Record<string, unknown>;
    expect(saved.studentAccess).toEqual({ other: 5_000, [uidA()]: 4.8e12 });
  });

  it('settles an Opens-only pass when the class closes, whoever closes it', async () => {
    gate(false);
    const openRow = { [CLASS_A]: { state: 'open', closedAt: null } };
    state.docs.set(sessionPath, {
      ...(state.docs.get(sessionPath) as Record<string, unknown>),
      periodAccess: openRow,
    });
    await runPasses(
      baseInput({
        window: {},
        overridesBySourcedId: { [`classlink:${SOURCED_A}`]: { openAt: 4e12 } },
      })
    );
    const before = state.docs.get(sessionPath) as Record<string, unknown>;
    const day = 4e12 + 24 * 3_600_000;
    const access = () =>
      (state.docs.get(sessionPath) as { studentAccess: Record<string, number> })
        .studentAccess;
    expect(access()[uidA()]).toBe(day);
    const closeAt = async (closedAt: number) => {
      const after = {
        ...before,
        periodAccess: { [CLASS_A]: { state: 'closed', closedAt } },
      };
      state.docs.set(sessionPath, after);
      await handleQuizClassChange(
        makeDb(state) as never,
        ASSIGNMENT_ID,
        before,
        after,
        () => closedAt
      );
    };
    await closeAt(4e12 - 1);
    expect(access()).toEqual({ other: 5_000, [uidA()]: day });
    await closeAt(4e12 + 5);
    expect(access()).toEqual({ other: 5_000, [uidA()]: 4e12 + 5 });
    expect(state.docs.get(assignmentPath())?.ownTimesByStudentUid).toEqual({
      [uidA()]: {
        openAt: 4e12,
        classId: CLASS_A,
        from: 4e12,
        until: 4e12 + 5,
      },
    });
    const writes = state.writes.length;
    const settled = state.docs.get(sessionPath);
    await handleQuizClassChange(
      makeDb(state) as never,
      ASSIGNMENT_ID,
      settled,
      { ...settled, studentAccess: {} }
    );
    expect(state.writes.length).toBe(writes);
  });

  it('writes no pass without the class rows', async () => {
    state.docs.set(sessionPath, { teacherUid: TEACHER_UID, status: 'active' });
    await runPasses(windowed);
    expect(
      (state.docs.get(sessionPath) as Record<string, unknown>).studentAccess
    ).toBeUndefined();
  });
});
