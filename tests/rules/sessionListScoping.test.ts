import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  getDoc,
  getDocs,
  collection,
  doc,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-session-list-scoping';

const TEACHER_UID = 'teacher-uid-1';
const OTHER_TEACHER_UID = 'teacher-uid-2';
const STUDENT_UID = 'student-uid-1';
const ANON_UID = 'anon-pin-uid';
const CLASS_A = 'class-A';
const CLASS_Z = 'class-Z';

const SCOPED_COLLECTIONS = [
  'quiz_sessions',
  'video_activity_sessions',
  'guided_learning_sessions',
  'mini_app_sessions',
  'activity_wall_sessions',
] as const;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: '',
      studentRole: true,
      classIds: [CLASS_A],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asOtherTeacher = () =>
  testEnv
    .authenticatedContext(OTHER_TEACHER_UID, {
      email: 'other@school.edu',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asAnonStudent = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] ?? '127.0.0.1',
      port: Number(
        process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] ?? '8080'
      ),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeAll(async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const col of SCOPED_COLLECTIONS) {
      await setDoc(doc(db, col, 'session-list-shape'), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        activityId: 'activity-1',
        appId: 'app-1',
        status: 'active',
        createdAt: 1,
        endedAt: 10,
      });
      await setDoc(doc(db, col, 'session-single-shape'), {
        teacherUid: TEACHER_UID,
        classId: CLASS_A,
        activityId: 'activity-1',
        appId: 'app-1',
        status: 'active',
        createdAt: 2,
        endedAt: 11,
      });
      await setDoc(doc(db, col, 'session-foreign'), {
        teacherUid: OTHER_TEACHER_UID,
        classIds: [CLASS_Z],
        classId: CLASS_Z,
        activityId: 'activity-2',
        appId: 'app-2',
        status: 'active',
        createdAt: 3,
        endedAt: 12,
      });
      await setDoc(doc(db, col, 'session-ended'), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'ended',
        createdAt: 4,
        endedAt: 13,
      });
    }
  });
});

describe.each(SCOPED_COLLECTIONS)('%s list scoping', (col) => {
  it('denies an unfiltered list to a studentRole user', async () => {
    await assertFails(getDocs(collection(asStudent(), col)));
  });

  it('denies an unfiltered list to an anonymous PIN student', async () => {
    await assertFails(getDocs(collection(asAnonStudent(), col)));
  });

  it('denies an unfiltered list to a signed-in teacher', async () => {
    await assertFails(getDocs(collection(asTeacher(), col)));
  });

  it("denies a teacher listing another teacher's sessions", async () => {
    await assertFails(
      getDocs(
        query(
          collection(asTeacher(), col),
          where('teacherUid', '==', OTHER_TEACHER_UID)
        )
      )
    );
  });

  it('denies a studentRole user listing a class they do not hold', async () => {
    await assertFails(
      getDocs(
        query(
          collection(asStudent(), col),
          where('classIds', 'array-contains-any', [CLASS_Z])
        )
      )
    );
  });

  it('denies an anonymous PIN student the class-scoped list shape', async () => {
    await assertFails(
      getDocs(
        query(
          collection(asAnonStudent(), col),
          where('classIds', 'array-contains-any', [CLASS_A])
        )
      )
    );
  });

  it('allows the My Assignments classIds query (useStudentAssignments list shape)', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asStudent(), col),
          where('classIds', 'array-contains-any', [CLASS_A])
        )
      )
    );
  });

  it('allows the My Assignments legacy classId query (single shape)', async () => {
    await assertSucceeds(
      getDocs(
        query(collection(asStudent(), col), where('classId', 'in', [CLASS_A]))
      )
    );
  });

  it('allows the class query with a server-side status filter', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asStudent(), col),
          where('classIds', 'array-contains-any', [CLASS_A]),
          where('status', '==', 'active')
        )
      )
    );
  });

  it('allows the Completed channel query (status + orderBy endedAt + limit)', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asStudent(), col),
          where('classIds', 'array-contains-any', [CLASS_A]),
          where('status', '==', 'ended'),
          orderBy('endedAt', 'desc'),
          limit(50)
        )
      )
    );
  });

  it('allows a teacher to list their own sessions by teacherUid', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asTeacher(), col),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
  });

  it('still allows get by id for an anonymous PIN student', async () => {
    await assertSucceeds(getDoc(doc(asAnonStudent(), col, 'session-foreign')));
  });

  it('still allows get by id for a studentRole user outside the class', async () => {
    await assertSucceeds(getDoc(doc(asStudent(), col, 'session-foreign')));
  });
});

describe('widget teacher list queries', () => {
  it('allows the MiniApp widget session query (appId + teacherUid + createdAt)', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asTeacher(), 'mini_app_sessions'),
          where('appId', '==', 'app-1'),
          where('teacherUid', '==', TEACHER_UID),
          orderBy('createdAt', 'desc')
        )
      )
    );
  });

  it('allows the Video Activity session query (activityId + teacherUid + createdAt)', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asTeacher(), 'video_activity_sessions'),
          where('activityId', '==', 'activity-1'),
          where('teacherUid', '==', TEACHER_UID),
          orderBy('createdAt', 'desc')
        )
      )
    );
  });

  it('allows the Activity Wall legacy-migration recovery query (teacherUid)', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asTeacher(), 'activity_wall_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
  });

  it('denies the same Activity Wall query aimed at another teacher', async () => {
    await assertFails(
      getDocs(
        query(
          collection(asOtherTeacher(), 'activity_wall_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
  });
});

describe('quiz_sessions join-code query', () => {
  it('denies an anonymous student listing sessions by code', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'quiz_sessions', 'quiz-1'), {
        teacherUid: TEACHER_UID,
        code: 'ABC123',
        status: 'active',
      });
    });
    await assertFails(
      getDocs(
        query(
          collection(asAnonStudent(), 'quiz_sessions'),
          where('code', '==', 'ABC123')
        )
      )
    );
  });

  it('still lets an anonymous student get the session by id', async () => {
    await assertSucceeds(
      getDoc(doc(asAnonStudent(), 'quiz_sessions', 'quiz-1'))
    );
  });
});
