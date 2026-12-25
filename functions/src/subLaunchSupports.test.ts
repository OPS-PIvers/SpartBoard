import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', async () => {
  const { STUB_FIELD_DELETE } = await import('./testing/stubFirestore');
  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    firestore: Object.assign(vi.fn(), {
      FieldValue: { delete: () => STUB_FIELD_DELETE },
      FieldPath: class {
        segments: string[];
        constructor(...segments: string[]) {
          this.segments = segments;
        }
      },
    }),
    auth: vi.fn(),
  };
});

import {
  carriedOverride,
  carryQuizSupports,
  LIVE_CHECK_BUDGET_MS,
  loadCarriedSupports,
  loadRosterStandingSupports,
  rosterStandingSupportsOf,
  savedReadAloudAll,
  stimulusReadAloudText,
  type CarryQuizSupportsDeps,
} from './subLaunchSupports';
import {
  schoolYearOf,
  supportAccommodationsId,
} from './supportStaff/shared.gen';
import { handleSetAssignmentTargets } from './studentAssignmentTargets';
import { uidForRef } from './studentTargetDirectory';
import { makeStubFirestore } from './testing/stubFirestore';

const NOW = Date.UTC(2026, 11, 24, 15);
const YEAR = schoolYearOf(NOW);
const HOST = 'teacher-1';
const CLASS = 'class-A';
const ROSTER = 'roster-1';

const grant = (over: Record<string, unknown> = {}) => ({
  staffEmail: 'aide@orono.k12.mn.us',
  teacherUid: HOST,
  rosterId: ROSTER,
  classlinkClassId: CLASS,
  studentSourcedId: 'stu-1',
  approval: 'approved',
  schoolYear: YEAR,
  ...over,
});

const live = () => Promise.resolve(true);

const set = (override: Record<string, unknown>, extra = {}) => ({
  studentSourcedId: 'x',
  override,
  cleared: [],
  changes: {},
  schoolYear: YEAR,
  ...extra,
});

function stubDb(
  grants: Record<string, unknown>[],
  sets: Record<string, Record<string, unknown>>
) {
  const queried: unknown[][] = [];
  const db = {
    collection: (name: string) => ({
      where: (...args: unknown[]) => {
        queried.push([name, ...args]);
        return {
          get: () =>
            Promise.resolve({
              docs: grants.map((g) => ({ data: () => g })),
            }),
        };
      },
      doc: (id: string) => ({ id }),
    }),
    getAll: (...refs: { id: string }[]) =>
      Promise.resolve(refs.map((r) => ({ data: () => sets[r.id] }))),
  };
  return { db: db as never, queried };
}

describe('savedReadAloudAll', () => {
  it('reads the teacher’s saved read-aloud choice', () => {
    expect(
      savedReadAloudAll({
        behavior: { sessionOptions: { readAloudAll: true } },
      })
    ).toBe(true);
    expect(
      savedReadAloudAll({ behavior: { sessionOptions: { readAloudAll: 'y' } } })
    ).toBe(false);
    expect(savedReadAloudAll({ behavior: {} })).toBe(false);
    expect(savedReadAloudAll(undefined)).toBe(false);
  });
});

describe('stimulusReadAloudText', () => {
  it('keeps text for referenced passages and described pictures only', () => {
    const out = stimulusReadAloudText(
      [
        { id: 'q1', stimulusIds: ['a'] },
        { id: 'q2', modifiedStimulusIds: ['b'] },
        { id: 'q3', modifiedLevel2: { stimulusIds: ['c'] } },
        { id: 'q4', stimulusIds: ['d', 'e'] },
      ],
      [
        { id: 'a', type: 'text', text: ' Passage A ' },
        { id: 'b', type: 'pdf', readAloudText: 'Scanned B' },
        { id: 'c', type: 'image', readAloudText: 'Picture C' },
        { id: 'd', type: 'text', text: 'Quiet', passage: { readAloud: false } },
        { id: 'e', type: 'video', text: 'Not spoken' },
        { id: 'z', type: 'text', text: 'Never asked about' },
      ]
    );
    expect(out).toEqual({ a: 'Passage A', b: 'Scanned B', c: 'Picture C' });
  });
});

describe('carriedOverride', () => {
  it('keeps read-aloud and a language and nothing else', () => {
    expect(
      carriedOverride(
        { readAloud: true, language: 'es', timeMultiplier: 2 },
        true
      )
    ).toEqual({ readAloud: true, language: 'es' });
  });

  it('drops read-aloud when the host cannot use it but keeps the language', () => {
    expect(carriedOverride({ readAloud: true, language: 'so' }, false)).toEqual(
      { language: 'so' }
    );
    expect(carriedOverride({ readAloud: true }, false)).toBeNull();
  });
});

describe('loadCarriedSupports', () => {
  it('merges each support student’s wide and class supports', async () => {
    const { db, queried } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set({
        readAloud: true,
        language: 'es',
      }),
      [supportAccommodationsId('stu-1', CLASS)]: set(
        { language: 'so' },
        { changes: { language: { byEmail: 'a', at: 2 } } }
      ),
    });

    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live
    );

    expect(queried).toEqual([
      ['support_staff_grants', 'teacherUid', '==', HOST],
    ]);
    expect(out).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: 'stu-1' },
        classId: CLASS,
        override: { readAloud: true, language: 'so' },
      },
    ]);
  });

  it('carries nothing when the class check runs past its time limit', async () => {
    vi.useFakeTimers();
    try {
      const { db } = stubDb([grant()], {
        [supportAccommodationsId('stu-1', null)]: set({ readAloud: true }),
      });
      const slow = () => new Promise<boolean>(() => undefined);
      const pending = loadCarriedSupports(
        db,
        HOST,
        [CLASS],
        [ROSTER],
        NOW,
        true,
        slow
      );
      await vi.advanceTimersByTimeAsync(LIVE_CHECK_BUDGET_MS);
      expect(await pending).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips grants outside the launched classes, unapproved or from last year', async () => {
    const supported = set({ readAloud: true });
    const { db } = stubDb(
      [
        grant({ studentSourcedId: 's-other-class', classlinkClassId: 'B' }),
        grant({ studentSourcedId: 's-other-roster', rosterId: 'roster-9' }),
        grant({ studentSourcedId: 's-pending', approval: 'pending' }),
        grant({ studentSourcedId: 's-old', schoolYear: '2019-20' }),
      ],
      {
        [supportAccommodationsId('s-other-class', null)]: supported,
        [supportAccommodationsId('s-other-roster', null)]: supported,
        [supportAccommodationsId('s-pending', null)]: supported,
        [supportAccommodationsId('s-old', null)]: supported,
      }
    );

    expect(
      await loadCarriedSupports(db, HOST, [CLASS], [ROSTER], NOW, true, live)
    ).toEqual([]);
  });

  it('skips a student who is no longer in the class', async () => {
    const { db } = stubDb([grant(), grant({ studentSourcedId: 'stu-left' })], {
      [supportAccommodationsId('stu-1', null)]: set({ readAloud: true }),
      [supportAccommodationsId('stu-left', null)]: set({ readAloud: true }),
    });
    const checked: string[] = [];

    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      (g) => {
        checked.push(g.studentSourcedId);
        return Promise.resolve(g.studentSourcedId !== 'stu-left');
      }
    );

    expect(checked.sort()).toEqual(['stu-1', 'stu-left']);
    expect(out.map((o) => o.ref)).toEqual([
      { kind: 'classlink', sourcedId: 'stu-1' },
    ]);
  });

  it('ignores supports saved in an earlier school year', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set(
        { readAloud: true },
        { schoolYear: '2019-20' }
      ),
    });

    expect(
      await loadCarriedSupports(db, HOST, [CLASS], [ROSTER], NOW, true, live)
    ).toEqual([]);
  });

  it('targets a test-class student by email', async () => {
    const { db } = stubDb([grant({ studentSourcedId: 'test:kid@x.org' })], {
      [supportAccommodationsId('test:kid@x.org', null)]: set({
        readAloud: true,
      }),
    });

    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live
    );

    expect(out[0].ref).toEqual({ kind: 'test', email: 'kid@x.org' });
  });
});

describe('rosterStandingSupportsOf', () => {
  it('keeps read-aloud and a language for the launched rosters only', () => {
    const out = rosterStandingSupportsOf(
      {
        byRosterId: {
          [ROSTER]: {
            'stu-1': { readAloud: true, language: 'es', timeMultiplier: 2 },
            'stu-2': { readAloud: 'yes' },
            'stu-3': { language: 'x'.repeat(36) },
          },
          'roster-9': { 'stu-9': { readAloud: true } },
        },
      },
      new Map([[ROSTER, CLASS]])
    );
    expect(out).toEqual([
      {
        sid: 'stu-1',
        rosterId: ROSTER,
        classId: CLASS,
        override: { readAloud: true, language: 'es' },
      },
    ]);
  });

  it('reads nothing from a malformed doc', () => {
    expect(rosterStandingSupportsOf(null, new Map([[ROSTER, CLASS]]))).toEqual(
      []
    );
    expect(
      rosterStandingSupportsOf({ byRosterId: 'x' }, new Map([[ROSTER, CLASS]]))
    ).toEqual([]);
  });
});

describe('loadRosterStandingSupports', () => {
  it('maps each shared roster to its launched class', async () => {
    const stub = makeStubFirestore({
      [`shared_collections/share-1/keys/roster_supports`]: {
        byRosterId: {
          [ROSTER]: { 'stu-1': { language: 'so' } },
          'roster-2': { 'stu-2': { readAloud: true } },
        },
      },
      [`users/${HOST}/rosters/${ROSTER}`]: { classlinkClassId: CLASS },
      [`users/${HOST}/rosters/roster-2`]: { classlinkClassId: 'class-B' },
    });

    const out = await loadRosterStandingSupports(
      stub.db as never,
      HOST,
      'share-1',
      [ROSTER, 'roster-2'],
      [CLASS]
    );

    expect(out).toEqual([
      {
        sid: 'stu-1',
        rosterId: ROSTER,
        classId: CLASS,
        override: { language: 'so' },
      },
    ]);
  });

  it('reads nothing when the share has no class list supports', async () => {
    const stub = makeStubFirestore({
      [`users/${HOST}/rosters/${ROSTER}`]: { classlinkClassId: CLASS },
    });
    expect(
      await loadRosterStandingSupports(
        stub.db as never,
        HOST,
        'share-1',
        [ROSTER],
        [CLASS]
      )
    ).toEqual([]);
  });
});

describe('loadCarriedSupports with class list supports', () => {
  const fromRoster = (sid: string, override: Record<string, unknown>) => ({
    sid,
    rosterId: ROSTER,
    classId: CLASS,
    override,
  });

  it('carries a class list language for a student with no support staff', async () => {
    const { db } = stubDb([], {});
    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live,
      [fromRoster('stu-7', { language: 'es', readAloud: true })]
    );
    expect(out).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: 'stu-7' },
        classId: CLASS,
        override: { readAloud: true, language: 'es' },
      },
    ]);
  });

  it('skips a class list student who has left the class', async () => {
    const { db } = stubDb([], {});
    const checked: unknown[] = [];
    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      (g) => {
        checked.push(g);
        return Promise.resolve(false);
      },
      [fromRoster('stu-7', { readAloud: true })]
    );
    expect(checked).toEqual([
      {
        teacherUid: HOST,
        rosterId: ROSTER,
        classlinkClassId: CLASS,
        studentSourcedId: 'stu-7',
      },
    ]);
    expect(out).toEqual([]);
  });

  it('carries nothing when the class list check runs past its time limit', async () => {
    vi.useFakeTimers();
    try {
      const { db } = stubDb([], {});
      const pending = loadCarriedSupports(
        db,
        HOST,
        [CLASS],
        [ROSTER],
        NOW,
        true,
        () => new Promise<boolean>(() => undefined),
        [fromRoster('stu-7', { readAloud: true })]
      );
      await vi.advanceTimersByTimeAsync(LIVE_CHECK_BUDGET_MS);
      expect(await pending).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets the class list fill in what support staff left unchanged', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set({ language: 'es' }),
      [supportAccommodationsId('stu-1', CLASS)]: set(
        {},
        { changes: { language: { byEmail: 'a', at: 2 } } }
      ),
    });
    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live,
      [fromRoster('stu-1', { language: 'so', readAloud: true })]
    );
    expect(out).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: 'stu-1' },
        classId: CLASS,
        override: { readAloud: true, language: 'es' },
      },
    ]);
  });

  it('lets the class list turn off read-aloud that support staff set wide', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set({
        readAloud: true,
        language: 'es',
      }),
    });
    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live,
      [fromRoster('stu-1', { readAloud: false })]
    );
    expect(out[0].override).toEqual({ language: 'es' });
  });

  it('carries nothing for a class list row that only turns read-aloud off', async () => {
    const { db } = stubDb([], {});
    expect(
      await loadCarriedSupports(db, HOST, [CLASS], [ROSTER], NOW, true, live, [
        fromRoster('stu-7', { readAloud: false }),
      ])
    ).toEqual([]);
  });

  it('ignores the class list once support staff carried it in', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', CLASS)]: set(
        { language: 'es' },
        { carriedIn: true }
      ),
    });
    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live,
      [fromRoster('stu-1', { readAloud: true })]
    );
    expect(out[0].override).toEqual({ language: 'es' });
  });

  it('skips class list rows for rosters outside the launch', async () => {
    const { db } = stubDb([], {});
    const out = await loadCarriedSupports(
      db,
      HOST,
      [CLASS],
      [ROSTER],
      NOW,
      true,
      live,
      [{ ...fromRoster('stu-7', { readAloud: true }), rosterId: 'roster-9' }]
    );
    expect(out).toEqual([]);
  });
});

describe('carryQuizSupports', () => {
  const SESSION = 'sess-1';
  const ASSIGNMENT_PATH = `users/${HOST}/quiz_assignments/${SESSION}`;
  const args = {
    hostUid: HOST,
    sessionId: SESSION,
    classIds: [CLASS],
    rosterIds: [ROSTER],
    readAloudAll: false,
    readAloudOn: true,
    now: NOW,
  };
  const seeded = (supports: Record<string, Record<string, unknown>>) =>
    makeStubFirestore({
      'support_staff_grants/g1': grant(),
      [`quiz_sessions/${SESSION}`]: {
        teacherUid: HOST,
        classId: CLASS,
        classIds: [CLASS],
        status: 'waiting',
      },
      [ASSIGNMENT_PATH]: { id: SESSION, targetMode: 'class' },
      ...Object.fromEntries(
        Object.entries(supports).map(([id, data]) => [
          `support_accommodations/${id}`,
          data,
        ])
      ),
    });
  const makeDeps = (
    over: Partial<CarryQuizSupportsDeps> = {}
  ): CarryQuizSupportsDeps & {
    prepareReadAloud: ReturnType<typeof vi.fn>;
  } => {
    const prepareReadAloud = vi.fn(() => Promise.resolve());
    return {
      hmacSecret: 'secret',
      setTargets: handleSetAssignmentTargets,
      isLive: live,
      prepareReadAloud,
      ...over,
    } as CarryQuizSupportsDeps & {
      prepareReadAloud: ReturnType<typeof vi.fn>;
    };
  };

  it('gives each support student their supports and shows them to the teacher', async () => {
    const stub = seeded({
      [supportAccommodationsId('stu-1', null)]: set({
        readAloud: true,
        language: 'es',
        timeMultiplier: 2,
      }),
    });
    const deps = makeDeps();

    const res = await carryQuizSupports(stub.db as never, args, deps);

    expect(res).toEqual({ carried: 1 });
    const uid = uidForRef({ kind: 'classlink', sourcedId: 'stu-1' }, 'secret');
    const pointer = stub.get(`student_assignments/${uid}/items/${SESSION}`);
    expect(pointer?.teacherUid).toBe(HOST);
    expect(pointer?.classId).toBe(CLASS);
    expect(pointer?.override).toEqual({ readAloud: true, language: 'es' });
    const assignment = stub.get(ASSIGNMENT_PATH);
    expect(assignment?.overridesByStudentUid).toEqual({
      [uid]: { readAloud: true, language: 'es' },
    });
    expect(assignment?.overridesBySourcedId).toEqual({
      'classlink:stu-1': { readAloud: true, language: 'es' },
    });
    expect(deps.prepareReadAloud).toHaveBeenCalledWith(SESSION, HOST);
  });

  it('carries nothing for a student who has left the class', async () => {
    const stub = seeded({
      [supportAccommodationsId('stu-1', null)]: set({ readAloud: true }),
    });
    const setTargets = vi.fn(handleSetAssignmentTargets);
    const deps = makeDeps({
      setTargets,
      isLive: () => Promise.resolve(false),
    });

    const res = await carryQuizSupports(stub.db as never, args, deps);

    expect(res).toEqual({ carried: 0 });
    expect(setTargets).not.toHaveBeenCalled();
    expect(stub.get(ASSIGNMENT_PATH)).not.toHaveProperty(
      'overridesBySourcedId'
    );
    expect(deps.prepareReadAloud).not.toHaveBeenCalled();
  });

  it('gives a student their class list language and read-aloud', async () => {
    const stub = makeStubFirestore({
      [`quiz_sessions/${SESSION}`]: {
        teacherUid: HOST,
        classId: CLASS,
        classIds: [CLASS],
        status: 'waiting',
      },
      [ASSIGNMENT_PATH]: { id: SESSION, targetMode: 'class' },
      [`users/${HOST}/rosters/${ROSTER}`]: { classlinkClassId: CLASS },
      'shared_collections/share-1/keys/roster_supports': {
        byRosterId: {
          [ROSTER]: { 'stu-5': { readAloud: true, language: 'es' } },
        },
      },
    });
    const applyTranslations = vi.fn(() => Promise.resolve());
    const deps = makeDeps();

    const res = await carryQuizSupports(
      stub.db as never,
      { ...args, shareId: 'share-1', applyTranslations },
      deps
    );

    expect(res).toEqual({ carried: 1 });
    const uid = uidForRef({ kind: 'classlink', sourcedId: 'stu-5' }, 'secret');
    expect(
      stub.get(`student_assignments/${uid}/items/${SESSION}`)?.override
    ).toEqual({ readAloud: true, language: 'es' });
    expect(applyTranslations).toHaveBeenCalledWith({ es: 1 }, true);
    expect(deps.prepareReadAloud).toHaveBeenCalledWith(SESSION, HOST);
  });

  it('prepares class read-aloud with no support students', async () => {
    const stub = makeStubFirestore({});
    const deps = makeDeps();

    await carryQuizSupports(
      stub.db as never,
      { ...args, readAloudAll: true },
      deps
    );

    expect(deps.prepareReadAloud).toHaveBeenCalledWith(SESSION, HOST);
  });

  it('prepares nothing when nobody hears questions read', async () => {
    const stub = seeded({
      [supportAccommodationsId('stu-1', null)]: set({ language: 'es' }),
    });
    const deps = makeDeps();

    const res = await carryQuizSupports(stub.db as never, args, deps);

    expect(res).toEqual({ carried: 1 });
    expect(deps.prepareReadAloud).not.toHaveBeenCalled();
  });

  it('prepares nothing without the host’s read-aloud flag', async () => {
    const stub = makeStubFirestore({});
    const deps = makeDeps();

    await carryQuizSupports(
      stub.db as never,
      { ...args, readAloudAll: true, readAloudOn: false },
      deps
    );

    expect(deps.prepareReadAloud).not.toHaveBeenCalled();
  });

  it('hands each carried student’s language to the translations before read-aloud', async () => {
    const stub = seeded({
      [supportAccommodationsId('stu-1', null)]: set({
        readAloud: true,
        language: 'es',
      }),
    });
    const order: string[] = [];
    const applyTranslations = vi.fn(
      (counts: Record<string, number>, readAloudPlanned: boolean) => {
        order.push(`translate ${JSON.stringify(counts)} ${readAloudPlanned}`);
        return Promise.resolve();
      }
    );
    const deps = makeDeps({
      prepareReadAloud: vi.fn(() => {
        order.push('read-aloud');
        return Promise.resolve();
      }),
    });

    await carryQuizSupports(
      stub.db as never,
      { ...args, applyTranslations },
      deps
    );

    expect(order).toEqual(['translate {"es":1} true', 'read-aloud']);
  });

  it('skips translations when no carried student has a language', async () => {
    const stub = seeded({
      [supportAccommodationsId('stu-1', null)]: set({ readAloud: true }),
    });
    const applyTranslations = vi.fn(() => Promise.resolve());

    await carryQuizSupports(
      stub.db as never,
      { ...args, applyTranslations },
      makeDeps()
    );

    expect(applyTranslations).not.toHaveBeenCalled();
  });

  it('still prepares read-aloud when the translations fail', async () => {
    const stub = seeded({
      [supportAccommodationsId('stu-1', null)]: set({
        readAloud: true,
        language: 'es',
      }),
    });
    const deps = makeDeps();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await carryQuizSupports(
      stub.db as never,
      {
        ...args,
        applyTranslations: () => Promise.reject(new Error('write failed')),
      },
      deps
    );

    expect(deps.prepareReadAloud).toHaveBeenCalledWith(SESSION, HOST);
  });
});
