import { describe, expect, it, vi } from 'vitest';

vi.mock('./grants', async (orig) => ({
  ...(await orig<typeof import('./grants')>()),
  assertSupportStaffFeature: vi.fn(),
}));

import { makeStubFirestore } from '../testing/stubFirestore';
import {
  computeStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from '../classlinkShared';
import {
  handleChooseStudentVersion,
  handleGetMyStudentVersions,
  handleListStudentVersions,
  handleRemoveStudentVersion,
  handleSaveStudentVersion,
  handleStudentVersionQuestions,
  cachePerTeacher,
  sanitizeStudentVersionContent,
  servedFor,
} from './studentVersions';
import { schoolYearOf, studentVersionId } from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const SECRET = 'hmac';
const T = 't1';
const teacher = { uid: T, email: 'teach@x.org' };
const pat = { uid: 'pat-uid', email: 'pat@x.org' };
const lee = { uid: 'lee-uid', email: 'lee@x.org' };

const grant = (staffEmail: string, sid: string) => ({
  staffEmail,
  teacherUid: T,
  rosterId: 'r1',
  classlinkClassId: 'c1',
  studentSourcedId: sid,
  route: 'teacher',
  approval: 'approved',
  caseloadId: null,
  addedByEmail: teacher.email,
  addedAt: NOW,
  schoolYear: YEAR,
});

function seed(extra: Record<string, Record<string, unknown>> = {}) {
  return makeStubFirestore({
    [`users/${T}/rosters/r1`]: { classlinkClassId: 'c1' },
    [`users/${T}/quiz_assignments/a1`]: { quizId: 'q1' },
    'quiz_sessions/a1': { teacherUid: T, quizId: 'q1', rosterIds: ['r1'] },
    'support_staff_grants/g1': grant(pat.email, 's1'),
    'support_staff_grants/g2': grant(lee.email, 's1'),
    'support_staff_grants/g3': grant(lee.email, 's2'),
    ...extra,
  });
}

const save = (over: Record<string, unknown> = {}) => ({
  teacherUid: T,
  classlinkClassId: 'c1',
  quizId: 'q1',
  questionId: 'qa',
  studentSourcedIds: ['s1'],
  content: { text: 'Short words', stimuli: [] },
  ...over,
});

type Db = Parameters<typeof handleSaveStudentVersion>[0];
const asDb = (s: ReturnType<typeof makeStubFirestore>) => s.db as unknown as Db;
const on = () => Promise.resolve(true);

describe('sanitizeStudentVersionContent', () => {
  it('keeps text and valid stimuli, refuses empty and bad input', () => {
    expect(
      sanitizeStudentVersionContent({
        text: '  Hi ',
        stimuli: [
          { id: 'p1', type: 'image', driveFileId: 'abcdefghijk' },
          { id: 'p2', type: 'text', text: ' A passage ' },
        ],
      })
    ).toEqual({
      text: 'Hi',
      stimuli: [
        { id: 'p1', type: 'image', driveFileId: 'abcdefghijk' },
        { id: 'p2', type: 'text', text: 'A passage' },
      ],
    });
    expect(() =>
      sanitizeStudentVersionContent({ text: ' ', stimuli: [] })
    ).toThrow();
    expect(() =>
      sanitizeStudentVersionContent({
        text: 'x',
        stimuli: [{ id: 'p', type: 'image', driveFileId: 'bad/../id' }],
      })
    ).toThrow();
    expect(() =>
      sanitizeStudentVersionContent({
        text: 'x',
        stimuli: [{ id: 'p', type: 'video', url: 'https://evil' }],
      })
    ).toThrow();
  });

  it.each([
    [
      { width: 800, height: 600 },
      { width: 800, height: 600 },
    ],
    [{ width: 0, height: 600 }, {}],
    [{ width: -5, height: 600 }, {}],
    [{ width: 800.5, height: 600 }, {}],
    [{ width: 20001, height: 600 }, {}],
    [{ width: '800', height: 600 }, {}],
    [{ width: 800 }, {}],
  ])('keeps a picture size only when it is valid: %j', (sent, kept) => {
    const picture = { id: 'p1', type: 'image', driveFileId: 'abcdefghijk' };
    expect(
      sanitizeStudentVersionContent({
        text: 'Hi',
        stimuli: [{ ...picture, ...sent }],
      }).stimuli
    ).toEqual([{ ...picture, ...kept }]);
  });
});

describe('save, list and remove', () => {
  it('staff save for an attached student, with a record entry and the session marker', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    const id = studentVersionId(T, 'q1', 'qa', 's1', pat.email);
    expect(s.get(`student_versions/${id}`)).toMatchObject({
      text: 'Short words',
      authorEmail: pat.email,
      schoolYear: YEAR,
    });
    expect(s.writes.some((w) => w.path.startsWith('support_staff_log/'))).toBe(
      true
    );
    expect(s.get('quiz_sessions/a1')?.hasStudentVersions).toBe(true);
  });

  it('refuses staff for a student they are not attached to', async () => {
    const s = seed();
    await expect(
      handleSaveStudentVersion(
        asDb(s),
        pat,
        save({ studentSourcedIds: ['s2'] }),
        NOW
      )
    ).rejects.toThrow(/Not attached/);
  });

  it('refuses staff when the quiz is not assigned to their roster', async () => {
    const s = seed({
      'quiz_sessions/a1': { teacherUid: T, quizId: 'q1', rosterIds: ['r9'] },
    });
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW)
    ).rejects.toThrow(/not assigned/);
  });

  it('refuses a teacher uid that does not own the Class', async () => {
    const s = seed({ 'users/other/quizzes/q1': { title: 'Theirs' } });
    await expect(
      handleSaveStudentVersion(
        asDb(s),
        { uid: 'other', email: 'o@x.org' },
        save({ teacherUid: 'other' }),
        NOW
      )
    ).rejects.toThrow(/Not your Class/);
  });

  it('two staff never overwrite each other; the latest is in use; staff list only attached students', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    await handleSaveStudentVersion(
      asDb(s),
      lee,
      save({ content: { text: 'Lee', stimuli: [] } }),
      NOW + 5
    );
    await handleSaveStudentVersion(
      asDb(s),
      lee,
      save({ studentSourcedIds: ['s2'] }),
      NOW + 6
    );
    const forTeacher = await handleListStudentVersions(
      asDb(s),
      teacher,
      { teacherUid: T, quizId: 'q1' },
      NOW + 9
    );
    expect(forTeacher.versions).toHaveLength(3);
    expect(
      forTeacher.versions.find((v) => v.inUse && v.studentSourcedId === 's1')
        ?.authorEmail
    ).toBe(lee.email);
    const forPat = await handleListStudentVersions(
      asDb(s),
      pat,
      { teacherUid: T, quizId: 'q1', classlinkClassId: 'c1' },
      NOW + 9
    );
    expect(forPat.versions.map((v) => v.studentSourcedId)).toEqual([
      's1',
      's1',
    ]);
  });

  it('the teacher puts an older version back in use; staff cannot', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    await handleSaveStudentVersion(
      asDb(s),
      lee,
      save({ content: { text: 'Lee', stimuli: [] } }),
      NOW + 5
    );
    const patId = studentVersionId(T, 'q1', 'qa', 's1', pat.email);
    await expect(
      handleChooseStudentVersion(asDb(s), lee, { versionId: patId }, NOW + 6)
    ).rejects.toThrow(/Only the teacher/);
    await handleChooseStudentVersion(
      asDb(s),
      teacher,
      { versionId: patId },
      NOW + 7
    );
    const { versions } = await handleListStudentVersions(
      asDb(s),
      teacher,
      { teacherUid: T, quizId: 'q1' },
      NOW + 8
    );
    expect(versions.find((v) => v.inUse)?.authorEmail).toBe(pat.email);
  });

  it('staff remove only their own; the teacher removes any', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), lee, save(), NOW);
    const id = studentVersionId(T, 'q1', 'qa', 's1', lee.email);
    await expect(
      handleRemoveStudentVersion(asDb(s), pat, { versionId: id }, NOW)
    ).rejects.toThrow();
    expect(
      await handleRemoveStudentVersion(asDb(s), teacher, { versionId: id }, NOW)
    ).toEqual({ removed: true });
    expect(s.has(`student_versions/${id}`)).toBe(false);
  });
});

describe('docs saved under the old id (AB-474)', () => {
  const oldId = 'q1__qa__s1__pat@x.org';
  const oldDoc = (updatedAt: number) => ({
    teacherUid: T,
    quizId: 'q1',
    questionId: 'qa',
    studentSourcedId: 's1',
    classlinkClassId: 'c1',
    authorEmail: pat.email,
    text: 'Old',
    stimuli: [],
    updatedAt,
    schoolYear: YEAR,
  });

  it('a re-save deletes the old doc, so the list shows one row', async () => {
    const s = seed({ [`student_versions/${oldId}`]: oldDoc(NOW - 10) });
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    expect(s.has(`student_versions/${oldId}`)).toBe(false);
    const { versions } = await handleListStudentVersions(
      asDb(s),
      teacher,
      { teacherUid: T, quizId: 'q1' },
      NOW + 1
    );
    expect(versions).toHaveLength(1);
  });

  it('removing the new doc takes the old twin too, so it never comes back', async () => {
    const id = studentVersionId(T, 'q1', 'qa', 's1', pat.email);
    const s = seed({
      [`student_versions/${oldId}`]: oldDoc(NOW - 10),
      [`student_versions/${id}`]: { ...oldDoc(NOW), text: 'New' },
    });
    await handleRemoveStudentVersion(asDb(s), pat, { versionId: id }, NOW + 1);
    expect(s.has(`student_versions/${oldId}`)).toBe(false);
  });

  it('keeps a doc of another teacher with the same quiz, question, student and author', async () => {
    const other = 't2__q1__qa__s1__pat@x.org';
    const s = seed({
      [`student_versions/${other}`]: { ...oldDoc(NOW - 10), teacherUid: 't2' },
    });
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    expect(s.has(`student_versions/${other}`)).toBe(true);
    const id = studentVersionId(T, 'q1', 'qa', 's1', pat.email);
    await handleRemoveStudentVersion(asDb(s), pat, { versionId: id }, NOW + 1);
    expect(s.has(`student_versions/${other}`)).toBe(true);
  });

  it('keeps another author and another student', async () => {
    const leeOld = 'q1__qa__s1__lee@x.org';
    const s = seed({
      [`student_versions/${oldId}`]: oldDoc(NOW - 10),
      [`student_versions/${leeOld}`]: {
        ...oldDoc(NOW - 10),
        authorEmail: lee.email,
      },
    });
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    expect(s.has(`student_versions/${oldId}`)).toBe(false);
    expect(s.has(`student_versions/${leeOld}`)).toBe(true);
  });
});

describe('cachePerTeacher (AB-474)', () => {
  it('checks once per teacher within the window and again after it', async () => {
    let t = 0;
    const check = vi.fn(() => Promise.resolve(true));
    const cached = cachePerTeacher(check, () => t);
    await Promise.all([cached('a'), cached('a'), cached('b')]);
    expect(check).toHaveBeenCalledTimes(2);
    t = 61_000;
    await cached('a');
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('does not keep a failed check', async () => {
    const check = vi
      .fn<(u: string) => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValue(true);
    const cached = cachePerTeacher(check);
    await expect(cached('a')).rejects.toThrow();
    await expect(cached('a')).resolves.toBe(true);
  });
});

describe('staff re-checks (slice 1 review)', () => {
  it('denies when the roster is gone', async () => {
    const s = seed();
    await s.db.doc(`users/${T}/rosters/r1`).delete();
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW)
    ).rejects.toThrow(/Not attached/);
  });

  it('denies when ClassLink no longer lists the teacher, and drops students it no longer lists', async () => {
    const s = seed();
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW, {
        enrollment: () => Promise.resolve(null),
      })
    ).rejects.toThrow(/Not attached/);
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW, {
        enrollment: () => Promise.resolve(new Set(['s9'])),
      })
    ).rejects.toThrow(/Not attached to this student/);
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW, {
        enrollment: () => Promise.resolve(new Set(['s1'])),
      })
    ).resolves.toEqual({ saved: 1 });
  });
});

describe('teacher save checks (AB-448)', () => {
  it('refuses a quiz that is not the teacher’s', async () => {
    const s = seed();
    await expect(
      handleSaveStudentVersion(asDb(s), teacher, save({ quizId: 'q9' }), NOW)
    ).rejects.toThrow(/Not your quiz/);
  });

  it('accepts a quiz in the teacher’s library before it is assigned', async () => {
    const s = seed({ [`users/${T}/quizzes/q9`]: { title: 'New' } });
    await expect(
      handleSaveStudentVersion(asDb(s), teacher, save({ quizId: 'q9' }), NOW)
    ).resolves.toEqual({ saved: 1 });
  });

  it('refuses students ClassLink does not enroll in the Class', async () => {
    const s = seed();
    const enrollment = () => Promise.resolve(new Set(['s1']));
    await expect(
      handleSaveStudentVersion(
        asDb(s),
        teacher,
        save({ studentSourcedIds: ['s1', 'x9'] }),
        NOW,
        { enrollment }
      )
    ).rejects.toThrow(/Not in this Class/);
    await expect(
      handleSaveStudentVersion(asDb(s), teacher, save(), NOW, {
        enrollment: () => Promise.resolve(null),
      })
    ).rejects.toThrow(/Not your Class/);
    await expect(
      handleSaveStudentVersion(asDb(s), teacher, save(), NOW, { enrollment })
    ).resolves.toEqual({ saved: 1 });
  });

  it('keys the version by teacher, so a same-id quiz of another teacher never shares a doc', async () => {
    const s = seed({
      'users/t2/rosters/r1': { classlinkClassId: 'c1' },
      'users/t2/quizzes/q1': { title: 'Copy' },
    });
    await handleSaveStudentVersion(asDb(s), teacher, save(), NOW);
    await handleSaveStudentVersion(
      asDb(s),
      { uid: 't2', email: teacher.email },
      save({ teacherUid: 't2' }),
      NOW + 1
    );
    expect(
      s.get(
        `student_versions/${studentVersionId(T, 'q1', 'qa', 's1', teacher.email)}`
      )?.teacherUid
    ).toBe(T);
    expect(
      s.get(
        `student_versions/${studentVersionId('t2', 'q1', 'qa', 's1', teacher.email)}`
      )?.teacherUid
    ).toBe('t2');
  });
});

describe('mock classes off dev (AB-448)', () => {
  const mockSeed = (extra: Record<string, Record<string, unknown>> = {}) =>
    seed({
      [`users/${T}/rosters/r1`]: { testClassId: 'c1' },
      ...extra,
    });

  it('refuses a roster testClassId with no mock class doc, for the teacher and staff', async () => {
    const s = mockSeed();
    await expect(
      handleSaveStudentVersion(asDb(s), teacher, save(), NOW, {
        mockClasses: false,
      })
    ).rejects.toThrow(/Not your Class/);
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW, {
        mockClasses: false,
      })
    ).rejects.toThrow(/Not attached/);
  });

  it('accepts a real mock class doc', async () => {
    const s = mockSeed({ 'organizations/orono/testClasses/c1': { name: 'M' } });
    await expect(
      handleSaveStudentVersion(asDb(s), teacher, save(), NOW, {
        mockClasses: false,
      })
    ).resolves.toEqual({ saved: 1 });
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW + 1, {
        mockClasses: false,
      })
    ).resolves.toEqual({ saved: 1 });
  });
});

describe('staff assigned check matches Caseload (AB-448)', () => {
  const studentUid = (sid: string) =>
    computeStudentUid(sid, SECRET, DEFAULT_CLASSLINK_ORG_ID);

  it('counts a run that reaches the Class through classIds or periodAccess', async () => {
    for (const sess of [
      { classIds: ['c1'] },
      { classId: 'c1' },
      { periodAccess: { c1: { open: true } } },
    ]) {
      const s = seed({
        'quiz_sessions/a1': { teacherUid: T, quizId: 'q1', ...sess },
      });
      await expect(
        handleSaveStudentVersion(asDb(s), pat, save(), NOW, { studentUid })
      ).resolves.toEqual({ saved: 1 });
    }
  });

  it('leaves out a student the teacher skipped', async () => {
    const s = seed({
      [`student_assignments/${studentUid('s1')}/items/a1`]: {
        teacherUid: T,
        sessionId: 'a1',
        kind: 'quiz',
        excluded: true,
      },
    });
    await expect(
      handleSaveStudentVersion(asDb(s), pat, save(), NOW, { studentUid })
    ).rejects.toThrow(/not assigned/);
    const forLee = await handleSaveStudentVersion(
      asDb(s),
      lee,
      save({ studentSourcedIds: ['s2'] }),
      NOW,
      { studentUid }
    );
    expect(forLee).toEqual({ saved: 1 });
  });
});

describe('serving after the flag is off (AB-448)', () => {
  it('serves nothing and freezes nothing when Support staff is off for the teacher', async () => {
    const s = seed();
    const uid1 = computeStudentUid('s1', SECRET, DEFAULT_CLASSLINK_ORG_ID);
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    await s.db
      .doc(`quiz_sessions/a1/responses/${uid1}`)
      .set({ joinedAt: NOW + 1 });
    await handleGetMyStudentVersions(asDb(s), uid1, 'a1', SECRET, NOW + 2, on);
    const off = vi.fn(() => Promise.resolve(false));
    const { versions } = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 3,
      off
    );
    expect(versions).toEqual({});
    expect(off).toHaveBeenCalledWith(T);
  });
});

describe('getMyStudentVersions', () => {
  const uid1 = computeStudentUid('s1', SECRET, DEFAULT_CLASSLINK_ORG_ID);

  it('serves only the caller’s versions, without the author', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    await handleSaveStudentVersion(
      asDb(s),
      lee,
      save({
        studentSourcedIds: ['s2'],
        content: { text: 'Other', stimuli: [] },
      }),
      NOW
    );
    const { versions } = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 1,
      on
    );
    expect(versions).toEqual({ qa: { text: 'Short words', stimuli: [] } });
    expect(JSON.stringify(versions)).not.toContain('@');
  });

  it('freezes at the first call after joining, so later edits never reach work in progress', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    await s.db
      .doc(`quiz_sessions/a1/responses/${uid1}`)
      .set({ joinedAt: NOW + 10 });
    await handleGetMyStudentVersions(asDb(s), uid1, 'a1', SECRET, NOW + 11, on);
    await handleSaveStudentVersion(
      asDb(s),
      pat,
      save({ content: { text: 'Changed', stimuli: [] } }),
      NOW + 20
    );
    const { versions } = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 21,
      on
    );
    expect(versions.qa?.text).toBe('Short words');
  });

  it('leaves out a version saved after the student joined', async () => {
    const s = seed();
    await s.db.doc(`quiz_sessions/a1/responses/${uid1}`).set({ joinedAt: NOW });
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW + 5);
    const { versions } = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 6,
      on
    );
    expect(versions).toEqual({});
  });
});

describe('getMyStudentVersions edge cases (review)', () => {
  const uid1 = computeStudentUid('s1', SECRET, DEFAULT_CLASSLINK_ORG_ID);
  const resp = `quiz_sessions/a1/responses/${uid1}`;

  it('keeps the class wording for an attempt already under way at the first ask', async () => {
    const s = seed();
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW);
    await s.db
      .doc(resp)
      .set({ joinedAt: NOW + 10, answers: [{ questionId: 'qa' }] });
    const { versions } = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 11,
      on
    );
    expect(versions).toEqual({});
  });

  it('a new attempt gets the current versions; View as never freezes', async () => {
    const s = seed();
    await s.db.doc(resp).set({ joinedAt: NOW });
    await handleGetMyStudentVersions(asDb(s), uid1, 'a1', SECRET, NOW + 1, on);
    await handleSaveStudentVersion(asDb(s), pat, save(), NOW + 5);
    await s.db.doc(resp).set({ joinedAt: NOW + 10, completedAttempts: 1 });
    const read = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 11,
      on,
      true
    );
    expect(read.versions.qa?.text).toBe('Short words');
    expect(s.get(`student_versions/served__a1__${uid1}`)?.attempt).toBe(0);
    const live = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 12,
      on
    );
    expect(live.versions.qa?.text).toBe('Short words');
    expect(s.get(`student_versions/served__a1__${uid1}`)?.attempt).toBe(1);
  });

  it('namespaces stimulus ids by question so they never replace session stimuli', async () => {
    const s = seed();
    await handleSaveStudentVersion(
      asDb(s),
      pat,
      save({
        content: {
          text: null,
          stimuli: [{ id: 'p1', type: 'text', text: 'Passage' }],
        },
      }),
      NOW
    );
    const { versions } = await handleGetMyStudentVersions(
      asDb(s),
      uid1,
      'a1',
      SECRET,
      NOW + 1,
      on
    );
    expect(versions.qa?.stimuli[0]?.id).toBe('sv_qa_p1');
  });
});

describe('handleStudentVersionQuestions', () => {
  const load = vi.fn(() =>
    Promise.resolve([
      { id: 'qa', text: 'Prompt A', correctAnswer: 'secret' },
      { id: 'qb', text: 'Prompt B' },
      { nope: true },
    ])
  );
  const ask = { teacherUid: T, classlinkClassId: 'c1', sessionId: 'a1' };

  it('gives staff the prompts of an assigned quiz without the key', async () => {
    const out = await handleStudentVersionQuestions(
      asDb(seed()),
      pat,
      ask,
      NOW,
      load
    );
    expect(out).toEqual({
      quizId: 'q1',
      questions: [
        { id: 'qa', text: 'Prompt A' },
        { id: 'qb', text: 'Prompt B' },
      ],
    });
  });

  it("names the student's level and each level's wording", async () => {
    const levelled = vi.fn(() =>
      Promise.resolve([
        {
          id: 'qa',
          text: 'Prompt A',
          modifiedText: 'Short A',
          modifiedLevel2: { text: 'Shortest A' },
        },
        { id: 'qb', text: 'Prompt B', modifiedText: 'Short B' },
      ])
    );
    const s = seed({
      'student_assignments/u-s1/items/a1': {
        sessionId: 'a1',
        teacherUid: T,
        override: { modifiedQuestions: true, modificationLevel: 2 },
      },
    });
    const deps = { studentUid: (sid: string) => `u-${sid}` };
    const out = await handleStudentVersionQuestions(
      asDb(s),
      pat,
      { ...ask, studentSourcedId: 's1' },
      NOW,
      levelled,
      deps
    );
    expect(out).toEqual({
      quizId: 'q1',
      level: 2,
      questions: [
        {
          id: 'qa',
          text: 'Prompt A',
          levelText: { 1: 'Short A', 2: 'Shortest A' },
        },
        {
          id: 'qb',
          text: 'Prompt B',
          levelText: { 1: 'Short B', 2: 'Short B' },
        },
      ],
    });
    const other = await handleStudentVersionQuestions(
      asDb(s),
      pat,
      { ...ask, studentSourcedId: 's2' },
      NOW,
      levelled,
      deps
    );
    expect(other.level).toBeUndefined();
  });

  it('refuses staff when the quiz is not assigned to their students', async () => {
    const s = seed({
      'quiz_sessions/a1': { teacherUid: T, quizId: 'q1', rosterIds: ['r9'] },
    });
    await expect(
      handleStudentVersionQuestions(asDb(s), pat, ask, NOW, load)
    ).rejects.toThrow(/not assigned/);
  });

  it('refuses a session of another teacher', async () => {
    await expect(
      handleStudentVersionQuestions(
        asDb(seed()),
        pat,
        { ...ask, teacherUid: 'other' },
        NOW,
        load
      )
    ).rejects.toThrow(/not found/);
  });
});

describe('servedFor', () => {
  it('builds picture urls from the Drive id', () => {
    const out = servedFor(
      [
        {
          teacherUid: T,
          quizId: 'q1',
          questionId: 'qa',
          studentSourcedId: 's1',
          classlinkClassId: 'c1',
          authorEmail: pat.email,
          updatedAt: NOW,
          schoolYear: YEAR,
          text: null,
          stimuli: [{ id: 'p', type: 'image', driveFileId: 'abcdefghijk' }],
        },
      ],
      's1'
    );
    expect(out.qa?.stimuli[0]?.url).toBe(
      'https://lh3.googleusercontent.com/d/abcdefghijk'
    );
  });
});
