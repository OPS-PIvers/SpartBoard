import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  auth: vi.fn(),
}));

import {
  carriedOverride,
  carryQuizSupports,
  loadCarriedSupports,
  readAloudLocalesFor,
  savedReadAloudAll,
  stimulusReadAloudText,
  type CarryQuizSupportsDeps,
} from './subLaunchSupports';
import {
  schoolYearOf,
  supportAccommodationsId,
} from './supportStaff/shared.gen';
import { sanitizeOverride } from './studentAssignmentTargets';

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
      true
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
      await loadCarriedSupports(db, HOST, [CLASS], [ROSTER], NOW, true)
    ).toEqual([]);
  });

  it('ignores supports saved in an earlier school year', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set(
        { readAloud: true },
        { schoolYear: '2019-20' }
      ),
    });

    expect(
      await loadCarriedSupports(db, HOST, [CLASS], [ROSTER], NOW, true)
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
      true
    );

    expect(out[0].ref).toEqual({ kind: 'test', email: 'kid@x.org' });
  });
});

describe('readAloudLocalesFor', () => {
  it('voices the languages of students who hear questions read', () => {
    const supports = [
      {
        ref: { kind: 'classlink' as const, sourcedId: 'a' },
        classId: CLASS,
        override: { readAloud: true as const, language: 'es' },
      },
      {
        ref: { kind: 'classlink' as const, sourcedId: 'b' },
        classId: CLASS,
        override: { language: 'so' },
      },
    ];
    expect(readAloudLocalesFor(supports, false)).toEqual(['es']);
    expect(readAloudLocalesFor(supports, true)).toEqual(['es', 'so']);
  });
});

describe('carryQuizSupports', () => {
  const args = {
    hostUid: HOST,
    sessionId: 'sess-1',
    classIds: [CLASS],
    rosterIds: [ROSTER],
    readAloudAll: false,
    readAloudOn: true,
    now: NOW,
  };
  const makeDeps = () => {
    const setTargets = vi.fn(() =>
      Promise.resolve({ written: 1, removed: 0, skipped: [] })
    );
    const prepareReadAloud = vi.fn(() => Promise.resolve());
    const deps = {
      hmacSecret: 'secret',
      setTargets,
      sanitize: sanitizeOverride,
      prepareReadAloud,
    } as unknown as CarryQuizSupportsDeps;
    return { deps, setTargets, prepareReadAloud };
  };

  it('gives each support student their supports as the host', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set({
        readAloud: true,
        language: 'es',
      }),
    });
    const { deps, setTargets, prepareReadAloud } = makeDeps();

    const res = await carryQuizSupports(db, args, deps);

    expect(res).toEqual({ carried: 1 });
    expect(setTargets).toHaveBeenCalledTimes(1);
    const call = setTargets.mock.calls[0] as unknown as unknown[];
    expect(call[1]).toBe(HOST);
    expect(call[2]).toBe('secret');
    expect(call[3]).toEqual({
      assignmentId: 'sess-1',
      kind: 'quiz',
      sessionId: 'sess-1',
      add: [{ kind: 'classlink', sourcedId: 'stu-1' }],
      remove: [],
      overridesBySourcedId: {
        'classlink:stu-1': { readAloud: true, language: 'es' },
      },
      window: {},
      targetMode: 'class',
    });
    const ctx = await (call[4] as () => Promise<Record<string, unknown>>)();
    expect(ctx.classIdBySourcedId).toEqual(new Map([['stu-1', CLASS]]));
    expect(prepareReadAloud).toHaveBeenCalledWith('sess-1', HOST, ['es']);
  });

  it('prepares class read-aloud with no support students', async () => {
    const { db } = stubDb([], {});
    const { deps, setTargets, prepareReadAloud } = makeDeps();

    await carryQuizSupports(db, { ...args, readAloudAll: true }, deps);

    expect(setTargets).not.toHaveBeenCalled();
    expect(prepareReadAloud).toHaveBeenCalledWith('sess-1', HOST, []);
  });

  it('prepares nothing when nobody hears questions read', async () => {
    const { db } = stubDb([grant()], {
      [supportAccommodationsId('stu-1', null)]: set({ language: 'es' }),
    });
    const { deps, setTargets, prepareReadAloud } = makeDeps();

    await carryQuizSupports(db, args, deps);

    expect(setTargets).toHaveBeenCalledTimes(1);
    expect(prepareReadAloud).not.toHaveBeenCalled();
  });

  it('prepares nothing without the host’s read-aloud flag', async () => {
    const { db } = stubDb([], {});
    const { deps, prepareReadAloud } = makeDeps();

    await carryQuizSupports(
      db,
      { ...args, readAloudAll: true, readAloudOn: false },
      deps
    );

    expect(prepareReadAloud).not.toHaveBeenCalled();
  });
});
