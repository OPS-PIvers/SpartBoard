import { describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore } from '../testing/stubFirestore';
import { uidForRef } from '../studentTargetDirectory';
import {
  applyPatch,
  handleGetStaffAccommodations,
  handleGetTeacherAccommodations,
  handleSaveAccommodations,
  parseSaveInput,
  refanSupportAccommodations,
} from './accommodations';
import {
  mergeSupportAccommodations,
  schoolYearOf,
  supportAccommodationsId,
  supportStaffGrantId,
} from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const SECRET = 'test-secret';
const TEACHER = { uid: 't1', email: 't1@x.org' };
const STAFF = { uid: 'p1', email: 'pat@x.org' };

const grant = (o: Record<string, unknown> = {}) => {
  const g = {
    staffEmail: STAFF.email,
    teacherUid: 't1',
    rosterId: 'r1',
    classlinkClassId: 'c1',
    studentSourcedId: 's1',
    route: 'teacher',
    approval: 'approved',
    caseloadId: null,
    addedByEmail: TEACHER.email,
    addedAt: NOW,
    schoolYear: YEAR,
    ...o,
  };
  return {
    [`support_staff_grants/${supportStaffGrantId(g.staffEmail, g.teacherUid, g.rosterId, g.studentSourcedId)}`]:
      g,
    [`users/${g.teacherUid}/rosters/${g.rosterId}`]: { name: 'Class' },
  };
};

const setDoc = (
  sid: string,
  classId: string | null,
  o: Record<string, unknown>
) => ({
  [`support_accommodations/${supportAccommodationsId(sid, classId)}`]: {
    studentSourcedId: sid,
    classlinkClassId: classId,
    override: {},
    cleared: [],
    changes: {},
    carriedIn: false,
    updatedAt: NOW,
    schoolYear: YEAR,
    ...o,
  },
});

const asDb = (db: unknown) => db as Firestore;
const LIVE = () => Promise.resolve(true);
const patchInput = (o: Record<string, unknown>) =>
  parseSaveInput({ studentSourcedId: 's1', classlinkClassId: 'c1', ...o });

describe('merge and patch', () => {
  it('lets a later student-wide clear beat an older Class value', () => {
    expect(
      mergeSupportAccommodations(
        { override: {}, changes: { readAloud: { byEmail: 'a', at: 9 } } },
        {
          override: { readAloud: true },
          changes: { readAloud: { byEmail: 'b', at: 2 } },
        }
      )
    ).toEqual({});
  });

  it('lets the latest edit to each setting win', () => {
    const wide = {
      override: { timeMultiplier: 2, readAloud: true },
      changes: {
        timeMultiplier: { byEmail: 'a', at: 5 },
        readAloud: { byEmail: 'a', at: 5 },
      },
    };
    const cls = {
      override: { timeMultiplier: 1.5 },
      cleared: ['readAloud' as const],
      changes: {
        timeMultiplier: { byEmail: 'b', at: 9 },
        readAloud: { byEmail: 'b', at: 1 },
      },
    };
    expect(mergeSupportAccommodations(wide, cls)).toEqual({
      timeMultiplier: 1.5,
      readAloud: true,
    });
  });

  it('stamps only changed keys, and a Class clear turns off the student-wide setting', () => {
    const { next, changed } = applyPatch(
      null,
      { studentSourcedId: 's1', classlinkClassId: 'c1' },
      { set: { timeMultiplier: 2 }, clear: ['readAloud'] },
      'b@x.org',
      NOW
    );
    expect(changed).toEqual(['timeMultiplier', 'readAloud']);
    expect(next.cleared).toEqual(['readAloud']);
    const again = applyPatch(
      next,
      { studentSourcedId: 's1', classlinkClassId: 'c1' },
      { set: { timeMultiplier: 2 }, clear: [] },
      'c@x.org',
      NOW + 1
    );
    expect(again.changed).toEqual([]);
  });

  it('carries roster defaults in only where nobody has set a value', () => {
    const prev = applyPatch(
      null,
      { studentSourcedId: 's1', classlinkClassId: 'c1' },
      { set: { timeMultiplier: 2 }, clear: [] },
      STAFF.email,
      NOW
    ).next;
    const { next } = applyPatch(
      prev,
      { studentSourcedId: 's1', classlinkClassId: 'c1' },
      { set: { timeMultiplier: 1.5, readAloud: true }, clear: [] },
      TEACHER.email,
      NOW + 1,
      true
    );
    expect(next.override).toEqual({ timeMultiplier: 2, readAloud: true });
    expect(next.carriedIn).toBe(true);
  });

  it('keeps only standing keys and drops bad values', () => {
    const input = patchInput({
      set: { timeMultiplier: 3, questionIds: ['q1'], readAloud: true },
      clear: ['nope', 'language'],
    });
    expect(input.patch).toEqual({
      set: { readAloud: true },
      clear: ['language'],
    });
  });
});

describe('who can save', () => {
  const save = (
    stub: ReturnType<typeof makeStubFirestore>,
    caller: { uid: string; email: string },
    o: Record<string, unknown>
  ) =>
    handleSaveAccommodations(
      asDb(stub.db),
      caller,
      patchInput(o),
      NOW,
      () => Promise.resolve(),
      LIVE
    );

  it('lets the teacher change their Class and records it', async () => {
    const stub = makeStubFirestore({ ...grant() });
    const refan = vi.fn(() => Promise.resolve());
    await handleSaveAccommodations(
      asDb(stub.db),
      TEACHER,
      patchInput({ set: { readAloud: true } }),
      NOW,
      refan,
      LIVE
    );
    expect(
      stub.get(`support_accommodations/${supportAccommodationsId('s1', 'c1')}`)
    ).toMatchObject({
      override: { readAloud: true },
      changes: { readAloud: { byEmail: TEACHER.email, at: NOW } },
    });
    expect(refan).toHaveBeenCalledWith(['readAloud']);
    const log = [...stub.store.entries()].filter(([p]) =>
      p.startsWith('support_staff_log/')
    );
    expect(log).toHaveLength(1);
    expect(log[0][1]).toMatchObject({
      action: 'accommodations-changed',
      teacherUid: 't1',
      staffEmail: null,
      studentSourcedId: 's1',
    });
  });

  it('refuses a teacher with no grant for that student in that Class', async () => {
    const stub = makeStubFirestore({ ...grant() });
    await expect(
      save(stub, { uid: 't2', email: 't2@x.org' }, { set: { readAloud: true } })
    ).rejects.toThrow(/No support staff/);
    await expect(
      save(stub, TEACHER, {
        classlinkClassId: 'c9',
        set: { readAloud: true },
      })
    ).rejects.toThrow(/No support staff/);
    await expect(
      save(stub, TEACHER, {
        studentSourcedId: 's2',
        set: { readAloud: true },
      })
    ).rejects.toThrow(/No support staff/);
  });

  it('refuses pending and last-year grants', async () => {
    for (const o of [{ approval: 'pending' }, { schoolYear: '2025-26' }]) {
      const stub = makeStubFirestore({ ...grant(o) });
      await expect(
        save(stub, STAFF, { teacherUid: 't1', set: { readAloud: true } })
      ).rejects.toThrow(/Not attached/);
    }
  });

  it('lets attached staff change the Class and the student-wide set, nothing else', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({
        staffEmail: 'other@x.org',
        teacherUid: 't2',
        classlinkClassId: 'c2',
      }),
    });
    await save(stub, STAFF, { teacherUid: 't1', set: { readAloud: true } });
    await save(stub, STAFF, {
      classlinkClassId: null,
      set: { timeMultiplier: 2 },
    });
    await expect(
      save(stub, STAFF, {
        teacherUid: 't2',
        classlinkClassId: 'c2',
        set: { readAloud: true },
      })
    ).rejects.toThrow(/Not attached/);
    await expect(
      save(stub, STAFF, { set: { readAloud: true } })
    ).rejects.toThrow(/No support staff/);
    await expect(
      save(stub, STAFF, {
        teacherUid: 't1',
        carryIn: true,
        set: { readAloud: true },
      })
    ).rejects.toThrow(/Only the teacher/);
    await expect(
      save(stub, STAFF, {
        studentSourcedId: 's2',
        classlinkClassId: null,
        set: { readAloud: true },
      })
    ).rejects.toThrow(/Not attached/);
  });

  it('logs a student-wide change once per Class it reaches', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ teacherUid: 't2', rosterId: 'r2', classlinkClassId: 'c2' }),
    });
    await save(stub, STAFF, {
      classlinkClassId: null,
      set: { timeMultiplier: 2 },
    });
    const log = [...stub.store.entries()]
      .filter(([p]) => p.startsWith('support_staff_log/'))
      .map(([, d]) => d.classlinkClassId);
    expect(log.sort()).toEqual(['c1', 'c2']);
  });

  it('logs a student-wide change only in Classes a live grant reaches', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ teacherUid: 't2', rosterId: 'r2', classlinkClassId: 'c2' }),
    });
    await handleSaveAccommodations(
      asDb(stub.db),
      STAFF,
      patchInput({ classlinkClassId: null, set: { timeMultiplier: 2 } }),
      NOW,
      () => Promise.resolve(),
      (g) => Promise.resolve(g.teacherUid !== 't2')
    );
    const log = [...stub.store.entries()]
      .filter(([p]) => p.startsWith('support_staff_log/'))
      .map(([, d]) => d.classlinkClassId);
    expect(log).toEqual(['c1']);
  });

  it('never carries in over a student-wide setting', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...setDoc('s1', null, {
        override: { readAloud: true },
        changes: { readAloud: { byEmail: STAFF.email, at: NOW - 1 } },
      }),
    });
    const res = await handleSaveAccommodations(
      asDb(stub.db),
      TEACHER,
      patchInput({ carryIn: true, set: { readAloud: true, language: 'es' } }),
      NOW,
      () => Promise.resolve(),
      LIVE
    );
    expect(res.changed).toEqual(['language']);
  });

  it('marks an empty carry-in so the roster file stops counting', async () => {
    const stub = makeStubFirestore({ ...grant() });
    await handleSaveAccommodations(
      asDb(stub.db),
      TEACHER,
      patchInput({ carryIn: true, set: {} }),
      NOW,
      () => Promise.resolve(),
      LIVE
    );
    expect(
      stub.get(`support_accommodations/${supportAccommodationsId('s1', 'c1')}`)
    ).toMatchObject({ carriedIn: true, override: {} });
  });

  it('carries in once, without re-fanning', async () => {
    const stub = makeStubFirestore({ ...grant() });
    const refan = vi.fn(() => Promise.resolve());
    const carry = () =>
      handleSaveAccommodations(
        asDb(stub.db),
        TEACHER,
        patchInput({ carryIn: true, set: { readAloud: true } }),
        NOW,
        refan,
        LIVE
      );
    expect((await carry()).changed).toEqual(['readAloud']);
    expect((await carry()).changed).toEqual([]);
    expect(refan).not.toHaveBeenCalled();
  });
});

describe('who can read', () => {
  it('gives the teacher only students a live grant names in their Classes', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ studentSourcedId: 's3', approval: 'pending' }),
      ...grant({
        teacherUid: 't2',
        classlinkClassId: 'c2',
        studentSourcedId: 's2',
      }),
      ...setDoc('s1', null, { override: { timeMultiplier: 2 } }),
      ...setDoc('s2', null, { override: { readAloud: true } }),
      ...setDoc('s3', 'c1', { override: { readAloud: true } }),
      ...setDoc('s1', 'c1', {
        override: { readAloud: true },
        schoolYear: '2025-26',
      }),
    });
    const res = await handleGetTeacherAccommodations(
      asDb(stub.db),
      TEACHER,
      NOW,
      LIVE
    );
    expect(Object.keys(res.classes)).toEqual(['c1']);
    expect(Object.keys(res.classes.c1)).toEqual(['s1']);
    expect(res.classes.c1.s1.wide?.override).toEqual({ timeMultiplier: 2 });
    expect(res.classes.c1.s1.cls).toBeNull();
  });

  it('gives staff only the Classes their own grants name', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({
        staffEmail: 'other@x.org',
        teacherUid: 't2',
        classlinkClassId: 'c2',
      }),
      ...setDoc('s1', 'c1', { override: { readAloud: true } }),
      ...setDoc('s1', 'c2', { override: { language: 'es' } }),
    });
    const res = await handleGetStaffAccommodations(
      asDb(stub.db),
      STAFF,
      's1',
      NOW,
      LIVE
    );
    expect(
      res.classes.map((c) => [
        c.teacherUid,
        c.classlinkClassId,
        c.cls?.override,
      ])
    ).toEqual([['t1', 'c1', { readAloud: true }]]);
    await expect(
      handleGetStaffAccommodations(asDb(stub.db), STAFF, 's2', NOW, LIVE)
    ).rejects.toThrow(/Not attached/);
  });
});

describe('a Class the teacher no longer teaches', () => {
  const dead = () => Promise.resolve(false);

  it('hides it from staff reads and refuses staff saves', async () => {
    const stub = makeStubFirestore({ ...grant() });
    await expect(
      handleGetStaffAccommodations(asDb(stub.db), STAFF, 's1', NOW, dead)
    ).rejects.toThrow(/Not attached/);
    for (const o of [
      { teacherUid: 't1', set: { readAloud: true } },
      { classlinkClassId: null, set: { readAloud: true } },
    ]) {
      await expect(
        handleSaveAccommodations(
          asDb(stub.db),
          STAFF,
          patchInput(o),
          NOW,
          () => Promise.resolve(),
          dead
        )
      ).rejects.toThrow(/Not attached/);
    }
  });

  it('hides it from the teacher view and refuses teacher saves', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ rosterId: 'r2', classlinkClassId: 'c2' }),
    });
    const onlyC2 = (g: { classlinkClassId: string }) =>
      Promise.resolve(g.classlinkClassId === 'c2');
    const res = await handleGetTeacherAccommodations(
      asDb(stub.db),
      TEACHER,
      NOW,
      onlyC2
    );
    expect(Object.keys(res.classes)).toEqual(['c2']);
    await expect(
      handleSaveAccommodations(
        asDb(stub.db),
        TEACHER,
        patchInput({ set: { readAloud: true } }),
        NOW,
        () => Promise.resolve(),
        onlyC2
      )
    ).rejects.toThrow(/No support staff/);
    await handleSaveAccommodations(
      asDb(stub.db),
      TEACHER,
      patchInput({ classlinkClassId: 'c2', set: { readAloud: true } }),
      NOW,
      () => Promise.resolve(),
      onlyC2
    );
  });

  it('refuses a student-wide staff save once the student left the Class', async () => {
    const stub = makeStubFirestore({ ...grant() });
    const left = (g: { studentSourcedId: string }) =>
      Promise.resolve(g.studentSourcedId !== 's1');
    await expect(
      handleGetStaffAccommodations(asDb(stub.db), STAFF, 's1', NOW, left)
    ).rejects.toThrow(/Not attached/);
    await expect(
      handleSaveAccommodations(
        asDb(stub.db),
        STAFF,
        patchInput({ classlinkClassId: null, set: { readAloud: true } }),
        NOW,
        () => Promise.resolve(),
        left
      )
    ).rejects.toThrow(/Not attached/);
  });
});

describe('re-fan to unstarted work', () => {
  const live = () => Promise.resolve(true);
  const uid = uidForRef({ kind: 'classlink', sourcedId: 's1' }, SECRET);
  const pointer = (id: string, o: Record<string, unknown>) => ({
    [`users/${(o.teacherUid as string) ?? 't1'}/${o.kind === 'writing' ? 'writing_assignment_records' : o.kind === 'flashcards' ? 'flashcard_assignments' : 'quiz_assignments'}/${id}`]:
      { targetMode: id === 'a3' ? 'students' : 'class' },
    [`student_assignments/${uid}/items/${id}`]: {
      kind: 'quiz',
      sessionId: `sess-${id}`,
      teacherUid: 't1',
      classId: 'c1',
      createdAt: NOW,
      updatedAt: NOW,
      ...o,
    },
  });

  it('updates unstarted work in scope only, keeping other settings', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ teacherUid: 't2', rosterId: 'r2', classlinkClassId: 'c2' }),
      ...setDoc('s1', null, {
        override: { timeMultiplier: 2 },
        changes: { timeMultiplier: { byEmail: 'pat@x.org', at: NOW } },
      }),
      ...pointer('a1', { override: { language: 'es' } }),
      ...pointer('a2', {}),
      ...pointer('a3', { teacherUid: 't2', classId: 'c2', kind: 'writing' }),
      ...pointer('a4', { teacherUid: 't9', classId: 'c9' }),
      ...pointer('a5', { excluded: true }),
      ...pointer('a6', { kind: 'flashcards' }),
      [`quiz_sessions/sess-a2/responses/${uid}`]: { studentUid: uid },
      [`flashcard_sessions/sess-a6/progress/${uid}`]: { studentUid: uid },
    });
    const setTargets = vi.fn(() => Promise.resolve({}));
    const res = await refanSupportAccommodations(
      asDb(stub.db),
      { hmacSecret: SECRET, setTargets: setTargets as never, isLive: live },
      's1',
      ['timeMultiplier'],
      NOW,
      null
    );
    expect(res).toEqual({ updated: 2, skippedStarted: 2 });
    const calls = setTargets.mock.calls as unknown as Array<
      [unknown, string, string, Record<string, unknown>]
    >;
    expect(calls.map((c) => [c[1], c[3].assignmentId]).sort()).toEqual([
      ['t1', 'a1'],
      ['t2', 'a3'],
    ]);
    const a1 = calls.find((c) => c[3].assignmentId === 'a1')?.[3];
    expect(a1?.overridesBySourcedId).toEqual({
      'classlink:s1': { language: 'es', timeMultiplier: 2 },
    });
    expect(a1?.targetMode).toBe('class');
    expect(calls.find((c) => c[3].assignmentId === 'a3')?.[3].targetMode).toBe(
      'students'
    );
  });

  it('shows the teacher the same settings the student got', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...setDoc('s1', 'c1', {
        override: { timeMultiplier: 2 },
        changes: { timeMultiplier: { byEmail: 'pat@x.org', at: NOW } },
      }),
      ...pointer('a1', { override: { language: 'es' } }),
      'users/t1/quiz_assignments/a1': {
        targetMode: 'class',
        overridesBySourcedId: {
          'classlink:s1': { language: 'es' },
          'classlink:s2': { readAloud: true },
        },
      },
      'users/t1/quiz_assignments/q1': { targetMode: 'class', createdAt: NOW },
      'quiz_sessions/q1': {
        teacherUid: 't1',
        classIds: ['c1'],
        createdAt: NOW,
      },
    });
    await refanSupportAccommodations(
      asDb(stub.db),
      {
        hmacSecret: SECRET,
        setTargets: vi.fn(() => Promise.resolve({ skipped: [] })) as never,
        isLive: live,
      },
      's1',
      ['timeMultiplier'],
      NOW,
      'c1'
    );
    expect(
      stub.store.get('users/t1/quiz_assignments/a1')?.overridesBySourcedId
    ).toEqual({
      'classlink:s1': { language: 'es', timeMultiplier: 2 },
      'classlink:s2': { readAloud: true },
    });
    expect(
      stub.store.get('users/t1/quiz_assignments/q1')?.overridesBySourcedId
    ).toEqual({ 'classlink:s1': { timeMultiplier: 2 } });
  });

  it('reaches the teacher when the student id has dots in it', async () => {
    const email = 'kid.one@orono.k12.mn.us';
    const sid = `test:${email}`;
    const dottedUid = uidForRef({ kind: 'test', email }, SECRET);
    const own = pointer('a1', { override: { language: 'es' } });
    const stub = makeStubFirestore({
      ...grant({ studentSourcedId: sid }),
      ...setDoc(sid, 'c1', {
        override: { timeMultiplier: 2 },
        changes: { timeMultiplier: { byEmail: 'pat@x.org', at: NOW } },
      }),
      [`student_assignments/${dottedUid}/items/a1`]:
        own[`student_assignments/${uid}/items/a1`],
      'users/t1/quiz_assignments/a1': {
        targetMode: 'class',
        overridesBySourcedId: { 'classlink:s2': { readAloud: true } },
      },
    });
    const res = await refanSupportAccommodations(
      asDb(stub.db),
      {
        hmacSecret: SECRET,
        setTargets: vi.fn(() => Promise.resolve({ skipped: [] })) as never,
        isLive: live,
      },
      sid,
      ['timeMultiplier'],
      NOW,
      'c1'
    );
    expect(res.updated).toBe(1);
    expect(
      stub.store.get('users/t1/quiz_assignments/a1')?.overridesBySourcedId
    ).toEqual({
      'classlink:s2': { readAloud: true },
      [`test:${email}`]: { language: 'es', timeMultiplier: 2 },
    });
  });

  describe('fewer answer choices', () => {
    const question = {
      id: 'q1',
      type: 'MC',
      correctAnswer: 'Paris',
      incorrectAnswers: ['Rome', 'Lyon', 'Nice'],
    };
    const served = [
      { id: 'q1', type: 'MC', choices: ['Nice', 'Paris', 'Rome', 'Lyon'] },
    ];
    const overrideAfter = async (
      set: Record<string, unknown>,
      current: Record<string, unknown>
    ) => {
      const stub = makeStubFirestore({
        ...grant(),
        ...setDoc('s1', 'c1', {
          override: set,
          changes: { answerChoices: { byEmail: 'pat@x.org', at: NOW } },
        }),
        ...pointer('a1', { override: current }),
      });
      const setTargets = vi.fn(() => Promise.resolve({ skipped: [] }));
      await refanSupportAccommodations(
        asDb(stub.db),
        {
          hmacSecret: SECRET,
          setTargets: setTargets as never,
          isLive: live,
          quizChoices: () => Promise.resolve({ keyed: [question], served }),
        },
        's1',
        ['answerChoices'],
        NOW,
        'c1'
      );
      const calls = setTargets.mock.calls as unknown as Array<
        [
          unknown,
          string,
          string,
          { overridesBySourcedId: Record<string, Record<string, unknown>> },
        ]
      >;
      return calls[0]?.[3].overridesBySourcedId['classlink:s1'];
    };
    const hiddenIn = (o: Record<string, unknown> | undefined) =>
      (o?.hiddenOptionIdsByQuestion as Record<string, string[]>)?.q1;

    it('hides wrong answers, never the correct one, when set after assigning', async () => {
      const one = hiddenIn(await overrideAfter({ answerChoices: 3 }, {}));
      expect(one).toHaveLength(1);
      expect(one).not.toContain('Paris');
      const two = hiddenIn(await overrideAfter({ answerChoices: 2 }, {}));
      expect(two).toHaveLength(2);
      expect(two).not.toContain('Paris');
    });

    it('works the hidden answers out again when the rule changes, and shows all when it is cleared', async () => {
      const before = {
        answerChoices: 3,
        hiddenOptionIdsByQuestion: { q1: ['Rome'] },
      };
      expect(
        hiddenIn(await overrideAfter({ answerChoices: 2 }, before))
      ).toHaveLength(2);
      expect(await overrideAfter({}, before)).toBeNull();
    });
  });

  it('skips work whose assignment has no stored target mode', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...setDoc('s1', null, {
        override: { timeMultiplier: 2 },
        changes: { timeMultiplier: { byEmail: 'pat@x.org', at: NOW } },
      }),
      ...pointer('a1', {}),
      'users/t1/quiz_assignments/a1': {},
    });
    const setTargets = vi.fn(() => Promise.resolve({}));
    await refanSupportAccommodations(
      asDb(stub.db),
      { hmacSecret: SECRET, setTargets: setTargets as never, isLive: live },
      's1',
      ['timeMultiplier'],
      NOW,
      null
    );
    expect(setTargets).not.toHaveBeenCalled();
  });

  it('ignores grants whose Class roster was deleted', async () => {
    const stub = makeStubFirestore({ ...grant() });
    stub.store.delete('users/t1/rosters/r1');
    await expect(
      handleGetStaffAccommodations(asDb(stub.db), STAFF, 's1', NOW, LIVE)
    ).rejects.toThrow(/Not attached/);
  });

  it('a Class change reaches only that Class', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ teacherUid: 't2', rosterId: 'r2', classlinkClassId: 'c2' }),
      ...setDoc('s1', 'c1', {
        override: { readAloud: true },
        changes: { readAloud: { byEmail: 't1@x.org', at: NOW } },
      }),
      ...pointer('a1', {}),
      ...pointer('a3', { teacherUid: 't2', classId: 'c2' }),
    });
    const setTargets = vi.fn(() => Promise.resolve({}));
    await refanSupportAccommodations(
      asDb(stub.db),
      { hmacSecret: SECRET, setTargets: setTargets as never, isLive: live },
      's1',
      ['readAloud'],
      NOW,
      'c1'
    );
    const calls = setTargets.mock.calls as unknown as Array<
      [unknown, string, string, Record<string, unknown>]
    >;
    expect(calls.map((c) => c[3].assignmentId)).toEqual(['a1']);
  });

  it('skips Classes whose grant fails the live check', async () => {
    const stub = makeStubFirestore({
      ...grant(),
      ...grant({ teacherUid: 't2', rosterId: 'r2', classlinkClassId: 'c2' }),
      ...setDoc('s1', null, {
        override: { readAloud: true },
        changes: { readAloud: { byEmail: 'pat@x.org', at: NOW } },
      }),
      ...pointer('a1', {}),
      ...pointer('a3', { teacherUid: 't2', classId: 'c2' }),
    });
    const setTargets = vi.fn(() => Promise.resolve({}));
    await refanSupportAccommodations(
      asDb(stub.db),
      {
        hmacSecret: SECRET,
        setTargets: setTargets as never,
        isLive: (g) => Promise.resolve(g.teacherUid !== 't2'),
      },
      's1',
      ['readAloud'],
      NOW,
      null
    );
    const calls = setTargets.mock.calls as unknown as Array<
      [unknown, string, string, Record<string, unknown>]
    >;
    expect(calls.map((c) => c[3].assignmentId)).toEqual(['a1']);
  });
  describe('class-mode runs with no pointer yet', () => {
    const run = (
      id: string,
      session: Record<string, unknown> = {},
      assignment: Record<string, unknown> = {}
    ) => ({
      [`users/t1/quiz_assignments/${id}`]: {
        sessionId: id,
        createdAt: NOW,
        ...assignment,
      },
      [`quiz_sessions/${id}`]: {
        teacherUid: 't1',
        classIds: ['c1'],
        createdAt: NOW,
        ...session,
      },
    });
    const base = () => ({
      ...grant(),
      ...setDoc('s1', null, {
        override: { timeMultiplier: 2 },
        changes: { timeMultiplier: { byEmail: 'pat@x.org', at: NOW } },
      }),
    });
    const refan = async (seed: Record<string, Record<string, unknown>>) => {
      const stub = makeStubFirestore(seed);
      const setTargets = vi.fn(() =>
        Promise.resolve({ written: 1, removed: 0, skipped: [] })
      );
      const res = await refanSupportAccommodations(
        asDb(stub.db),
        { hmacSecret: SECRET, setTargets: setTargets, isLive: live },
        's1',
        ['timeMultiplier'],
        NOW,
        null
      );
      const calls = setTargets.mock.calls as unknown as Array<
        [
          unknown,
          string,
          string,
          Record<string, unknown>,
          () => Promise<unknown>,
        ]
      >;
      return { res, calls };
    };

    it('adds the student with the override to an unstarted open run', async () => {
      const { res, calls } = await refan({ ...base(), ...run('q1') });
      expect(res.updated).toBe(1);
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toBe('t1');
      expect(calls[0][3]).toMatchObject({
        assignmentId: 'q1',
        kind: 'quiz',
        sessionId: 'q1',
        add: [{ kind: 'classlink', sourcedId: 's1' }],
        overridesBySourcedId: { 'classlink:s1': { timeMultiplier: 2 } },
        targetMode: 'class',
      });
      const ctx = (await calls[0][4]()) as {
        classIdBySourcedId: Map<string, string>;
      };
      expect(ctx.classIdBySourcedId.get('s1')).toBe('c1');
    });

    it('leaves started, ended, narrowed, skipped and individually targeted runs alone', async () => {
      const { res, calls } = await refan({
        ...base(),
        ...run('started'),
        [`quiz_sessions/started/responses/${uid}`]: { studentUid: uid },
        ...run('ended', { status: 'ended' }),
        ...run('closed', { closeAt: NOW - 1 }),
        ...run('narrow', { studentTargetClassIds: ['c1'] }),
        ...run('indiv', { individualTargeting: true }),
        ...run('skip'),
        [`student_assignments/${uid}/items/skip`]: {
          kind: 'quiz',
          sessionId: 'skip',
          teacherUid: 't1',
          classId: 'c1',
          createdAt: NOW,
          excluded: true,
        },
        ...run('students', {}, { targetMode: 'students' }),
        ...run('listed', {}, { targetStudents: [{ kind: 'classlink' }] }),
        ...run('other', { classIds: ['c9'] }),
      });
      expect(calls).toHaveLength(0);
      expect(res).toEqual({ updated: 0, skippedStarted: 1 });
    });

    it('accepts an explicit class mode and adds once across two grants', async () => {
      const { res, calls } = await refan({
        ...base(),
        ...grant({ rosterId: 'r2', classlinkClassId: 'c2' }),
        ...run('q1', { classIds: ['c1', 'c2'] }, { targetMode: 'class' }),
        ...run('q2', { teacherUid: 't9' }),
      });
      expect(calls.map((c) => c[3].assignmentId)).toEqual(['q1']);
      expect(res.updated).toBe(1);
    });

    it('counts a started run once across two grants', async () => {
      const { res } = await refan({
        ...base(),
        ...grant({ rosterId: 'r2', classlinkClassId: 'c2' }),
        ...run('q1', { classIds: ['c1', 'c2'] }),
        [`quiz_sessions/q1/responses/${uid}`]: { studentUid: uid },
      });
      expect(res.skippedStarted).toBe(1);
    });

    it('does nothing on a repeat once the pointer already holds the override', async () => {
      const { calls } = await refan({
        ...base(),
        ...run('q1'),
        [`student_assignments/${uid}/items/q1`]: {
          kind: 'quiz',
          sessionId: 'q1',
          teacherUid: 't1',
          classId: 'c1',
          createdAt: NOW,
          override: { timeMultiplier: 2 },
        },
      });
      expect(calls).toHaveLength(0);
    });

    it('does nothing when the live check fails', async () => {
      const stub = makeStubFirestore({ ...base(), ...run('q1') });
      const setTargets = vi.fn(() =>
        Promise.resolve({ written: 0, removed: 0, skipped: [] })
      );
      await refanSupportAccommodations(
        asDb(stub.db),
        {
          hmacSecret: SECRET,
          setTargets: setTargets,
          isLive: () => Promise.resolve(false),
        },
        's1',
        ['timeMultiplier'],
        NOW,
        null
      );
      expect(setTargets).not.toHaveBeenCalled();
    });
  });
});
