import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ATTACKER_EMAIL = 'mallory.teacher@orono.k12.mn.us';
const VICTIM_EMAIL = 'vic.teacher@orono.k12.mn.us';
const ATTACKER = 'uid-attacker';
const VICTIM = 'uid-victim';
const MINE = 'class-mine';
const THEIRS = 'class-theirs';
const STUDENT_UID = 'student-theirs';

let testEnv: RulesTestEnvironment;

const asTeacher = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asAttacker = () => asTeacher(ATTACKER, ATTACKER_EMAIL);
const asVictim = () => asTeacher(VICTIM, VICTIM_EMAIL);
const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: '',
      studentRole: true,
      classIds: [THEIRS],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

type Kind = {
  name: string;
  single?: boolean;
  path: (uid: string) => string;
  data: (uid: string, classIds: string[]) => Record<string, unknown>;
  edit: Record<string, unknown>;
};

const KINDS: Kind[] = [
  {
    name: 'quiz_sessions',
    path: (uid) => `quiz_sessions/${uid}-q1`,
    data: (uid, classIds) => ({
      teacherUid: uid,
      status: 'waiting',
      classIds,
      classId: classIds[0] ?? '',
    }),
    edit: { status: 'active' },
  },
  {
    name: 'video_activity_sessions',
    path: (uid) => `video_activity_sessions/${uid}-v1`,
    data: (uid, classIds) => ({
      id: `${uid}-v1`,
      activityId: 'act-1',
      teacherUid: uid,
      createdAt: 1000,
      status: 'active',
      classIds,
      classId: classIds[0] ?? '',
    }),
    edit: { assignmentName: 'Renamed' },
  },
  {
    name: 'mini_app_sessions',
    path: (uid) => `mini_app_sessions/${uid}-m1`,
    data: (uid, classIds) => ({
      teacherUid: uid,
      status: 'active',
      assignmentName: 'Mini',
      classIds,
    }),
    edit: { status: 'ended' },
  },
  {
    name: 'guided_learning_sessions',
    single: true,
    path: (uid) => `guided_learning_sessions/${uid}-g1`,
    data: (uid, classIds) => ({
      teacherUid: uid,
      status: 'active',
      classId: classIds[0] ?? '',
    }),
    edit: { status: 'ended' },
  },
  {
    name: 'flashcard_sessions',
    path: (uid) => `flashcard_sessions/${uid}-f1`,
    data: (uid, classIds) => ({
      id: `${uid}-f1`,
      teacherUid: uid,
      setId: 'set-1',
      title: 'Spanish 1',
      kind: 'study',
      cards: [{ id: 'card-1', term: 'hola', definition: 'hello' }],
      classIds,
      classId: classIds[0] ?? '',
      status: 'active',
      createdAt: 1,
    }),
    edit: { status: 'ended' },
  },
  {
    name: 'activity_wall_sessions',
    path: (uid) => `activity_wall_sessions/${uid}_wall-1`,
    data: (uid, classIds) => ({
      id: `${uid}_wall-1`,
      teacherUid: uid,
      layout: 'grid',
      classIds,
      classId: classIds[0] ?? '',
    }),
    edit: { acceptingResponses: false },
  },
  {
    name: 'project_runs',
    path: (uid) => `project_runs/${uid}_run-1`,
    data: (uid, classIds) => ({
      id: `${uid}_run-1`,
      projectId: 'project-1',
      teacherUid: uid,
      title: 'Poster',
      steps: [{ id: 'step-1', title: 'Research' }],
      classIds,
      approvalStepIds: [],
      showStatusToStudents: true,
      acceptingUpdates: true,
      updatedAt: 1,
    }),
    edit: { title: 'Renamed' },
  },
];

const targeting = (kind: Kind, classIds: string[]) =>
  kind.single ? { classId: classIds[classIds.length - 1] ?? '' } : { classIds };

async function seed(path: string, data: Record<string, unknown>) {
  await testEnv.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), path), data)
  );
}

const countedList = (ids: string[]) => ({
  ids,
  classlink: ids,
  test: [],
  lms: [],
  updatedAt: 1,
  classlinkAt: 1,
});

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await seedDistrictStaff(ctx.firestore(), [ATTACKER_EMAIL, VICTIM_EMAIL]);
    await setDoc(
      doc(ctx.firestore(), `verified_classes/${ATTACKER}`),
      countedList([MINE])
    );
    await setDoc(
      doc(ctx.firestore(), `verified_classes/${VICTIM}`),
      countedList([THEIRS])
    );
  });
});

describe.each(KINDS)('$name', (kind) => {
  it('lets a teacher create and edit a session for a class on their list', async () => {
    const db = asAttacker();
    const ref = doc(db, kind.path(ATTACKER));
    await assertSucceeds(setDoc(ref, kind.data(ATTACKER, [MINE])));
    await assertSucceeds(updateDoc(ref, kind.edit));
  });

  it('refuses a create that targets a class missing from the list', async () => {
    const ids = kind.single ? [THEIRS] : [MINE, THEIRS];
    await assertFails(
      setDoc(doc(asAttacker(), kind.path(ATTACKER)), kind.data(ATTACKER, ids))
    );
  });

  it('refuses an edit that adds a class missing from the list', async () => {
    await seed(kind.path(ATTACKER), kind.data(ATTACKER, [MINE]));
    await assertFails(
      updateDoc(
        doc(asAttacker(), kind.path(ATTACKER)),
        targeting(kind, [MINE, THEIRS])
      )
    );
  });

  it('keeps edits working on an older session holding a class no longer on the list', async () => {
    await seed(kind.path(ATTACKER), kind.data(ATTACKER, [THEIRS]));
    const ref = doc(asAttacker(), kind.path(ATTACKER));
    await assertSucceeds(updateDoc(ref, kind.edit));
    await assertSucceeds(updateDoc(ref, targeting(kind, [])));
  });

  it('does not narrow a teacher whose list ClassLink never answered for while enforce is off', async () => {
    await seed(`verified_classes/${ATTACKER}`, {
      ids: [],
      classlink: [],
      test: [],
      lms: [],
      updatedAt: 1,
    });
    await assertSucceeds(
      setDoc(
        doc(asAttacker(), kind.path(ATTACKER)),
        kind.data(ATTACKER, [THEIRS])
      )
    );
  });

  it('refuses a teacher with no list once super admins turn on enforce', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const { deleteDoc } = await import('firebase/firestore');
      await deleteDoc(doc(ctx.firestore(), `verified_classes/${ATTACKER}`));
      await setDoc(
        doc(ctx.firestore(), 'admin_settings/verified_classes_fill'),
        { enabled: true, enforce: true }
      );
    });
    await assertFails(
      setDoc(
        doc(asAttacker(), kind.path(ATTACKER)),
        kind.data(ATTACKER, [THEIRS])
      )
    );
    await assertSucceeds(
      setDoc(doc(asAttacker(), kind.path(ATTACKER)), kind.data(ATTACKER, []))
    );
  });
});

describe('LMS class ids before enforce', () => {
  const LMS = 'schoology:course-77';
  const LMS_KINDS = KINDS.filter((k) =>
    ['quiz_sessions', 'video_activity_sessions'].includes(k.name)
  );

  describe.each(LMS_KINDS)('$name', (kind) => {
    it('lets a ClassLink-verified teacher target an unlisted Schoology class', async () => {
      await assertSucceeds(
        setDoc(
          doc(asAttacker(), kind.path(ATTACKER)),
          kind.data(ATTACKER, [LMS])
        )
      );
    });

    it('refuses the unlisted Schoology class once enforce is on', async () => {
      await seed('admin_settings/verified_classes_fill', {
        enabled: true,
        enforce: true,
      });
      await assertFails(
        setDoc(
          doc(asAttacker(), kind.path(ATTACKER)),
          kind.data(ATTACKER, [LMS])
        )
      );
    });

    it('still refuses an unlisted ClassLink class alongside it', async () => {
      await assertFails(
        setDoc(
          doc(asAttacker(), kind.path(ATTACKER)),
          kind.data(ATTACKER, [THEIRS])
        )
      );
      await assertFails(
        setDoc(
          doc(asAttacker(), kind.path(ATTACKER)),
          kind.data(ATTACKER, [LMS, THEIRS])
        )
      );
    });
  });
});

describe('the student class channel', () => {
  it("lists only the real teacher's quiz session for that class's students", async () => {
    await assertSucceeds(
      setDoc(
        doc(asVictim(), 'quiz_sessions/real'),
        KINDS[0].data(VICTIM, [THEIRS])
      )
    );
    await assertFails(
      setDoc(
        doc(asAttacker(), 'quiz_sessions/forged'),
        KINDS[0].data(ATTACKER, [THEIRS])
      )
    );
    const snap = await getDocs(
      query(
        collection(asStudent(), 'quiz_sessions'),
        where('classIds', 'array-contains-any', [THEIRS])
      )
    );
    expect(snap.docs.map((d) => d.id)).toEqual(['real']);
  });
});

describe('a district outside Orono', () => {
  const LAKEV = 'uid-lakev-teacher';
  const lakevTeacher = () =>
    testEnv
      .authenticatedContext(LAKEV, {
        email: 'teacher@lakev.k12.mn.us',
        email_verified: true,
        orgId: 'lakev',
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

  it.each(KINDS.filter((kind) => kind.name !== 'project_runs'))(
    '$name takes a qualified class on the verified list and refuses the raw id once enforce is on',
    async (kind) => {
      await seed('admin_settings/verified_classes_fill', {
        enabled: true,
        enforce: true,
      });
      await seed('organizations/lakev', { name: 'Lakeview' });
      await seed('organizations/lakev/members/teacher@lakev.k12.mn.us', {
        email: 'teacher@lakev.k12.mn.us',
        orgId: 'lakev',
        roleId: 'teacher',
        status: 'active',
      });
      await seed(`verified_classes/${LAKEV}`, countedList([`lakev:${MINE}`]));
      const write = (classId: string) =>
        setDoc(doc(lakevTeacher(), kind.path(LAKEV)), {
          ...kind.data(LAKEV, [classId]),
          orgId: 'lakev',
        });
      await assertFails(write(MINE));
      await assertSucceeds(write(`lakev:${MINE}`));
    }
  );
});

describe('verified_classes', () => {
  it('has no client write path', async () => {
    await assertFails(
      setDoc(
        doc(asAttacker(), `verified_classes/${ATTACKER}`),
        countedList([MINE, THEIRS])
      )
    );
  });

  it('only super admins set enforce', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'admins/mallory.teacher@orono.k12.mn.us'), {})
    );
    await assertFails(
      setDoc(doc(asAttacker(), 'admin_settings/verified_classes_fill'), {
        enforce: false,
      })
    );
  });
});
