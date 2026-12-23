import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-va-grade-docs-test';
const SESSION_ID = 'va-session-grades';
const TEACHER_UID = 'teacher-uid-va-grades';
const OTHER_TEACHER_UID = 'other-teacher-uid-va-grades';
const SUB_UID = 'sub-uid-va-grades';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const STUDENT_UID = 'student-uid-va-grades';
const OTHER_STUDENT_UID = 'other-student-uid-va-grades';
const PIN_UID = 'anon-pin-uid-va-grades';
const PIN_KEY = 'pin-period_1-01';
const OTHER_PIN_KEY = 'pin-period_1-02';
const SESSION_PATH = `video_activity_sessions/${SESSION_ID}`;
const gradePath = (key: string) => `${SESSION_PATH}/grades/${key}`;
const responsePath = (key: string) => `${SESSION_PATH}/responses/${key}`;
const KEY_PATH = `${SESSION_PATH}/key/answers`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const staff = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = () => staff(TEACHER_UID, 'teacher@orono.k12.mn.us');
const asOtherTeacher = () => staff(OTHER_TEACHER_UID, 'other@orono.k12.mn.us');
const asAdmin = () => staff('site-admin-uid', ADMIN_EMAIL);
const asSub = () => staff(SUB_UID, 'sub@orono.k12.mn.us');
const asStudent = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@student.orono.k12.mn.us`,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asPinStudent = () =>
  testEnv
    .authenticatedContext(PIN_UID, {
      email: '',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const grade = { score: 80, isCorrect: { q1: true } };

const seed = async (
  session: Record<string, unknown> = {},
  override: Record<string, unknown> | null = null
) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, SESSION_PATH), {
      id: SESSION_ID,
      activityId: 'act-1',
      teacherUid: TEACHER_UID,
      status: 'ended',
      mode: 'submissions',
      createdAt: 1,
      classIds: [],
      subMonitorUids: [SUB_UID],
      subMonitorUntil: Date.now() + 3_600_000,
      ...session,
    });
    await setDoc(doc(db, KEY_PATH), { questions: [] });
    const response = (studentUid: string) => ({
      studentUid,
      completedAt: 1000,
      completedAttempts: 1,
      answers: [],
      score: null,
      ...(override ? { resultsOverride: override } : {}),
    });
    await setDoc(doc(db, responsePath(STUDENT_UID)), response(STUDENT_UID));
    await setDoc(
      doc(db, responsePath(OTHER_STUDENT_UID)),
      response(OTHER_STUDENT_UID)
    );
    await setDoc(doc(db, responsePath(PIN_KEY)), {
      ...response(PIN_UID),
      pin: '01',
      classPeriod: 'period_1',
    });
    await setDoc(doc(db, responsePath(OTHER_PIN_KEY)), {
      ...response('anon-other-pin-uid'),
      pin: '02',
      classPeriod: 'period_1',
    });
    for (const key of [
      STUDENT_UID,
      OTHER_STUDENT_UID,
      PIN_KEY,
      OTHER_PIN_KEY,
    ]) {
      await setDoc(doc(db, gradePath(key)), grade);
    }
  });
};

beforeAll(async () => {
  const [hostPart, portPart] = (
    process.env.FIRESTORE_EMULATOR_HOST ?? ''
  ).split(':');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: hostPart || '127.0.0.1',
      port: portPart ? Number(portPart) : 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('video activity grade docs: staff reads', () => {
  beforeEach(() => seed());

  it('the session teacher reads a grade doc and lists the collection', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), gradePath(STUDENT_UID))));
    await assertSucceeds(
      getDocs(collection(asTeacher(), `${SESSION_PATH}/grades`))
    );
  });

  it('a site admin reads a grade doc', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), gradePath(STUDENT_UID))));
  });

  it('a sub monitor reads a grade doc', async () => {
    await assertSucceeds(getDoc(doc(asSub(), gradePath(STUDENT_UID))));
  });

  it('another teacher is denied', async () => {
    await assertFails(getDoc(doc(asOtherTeacher(), gradePath(STUDENT_UID))));
    await assertFails(
      getDocs(collection(asOtherTeacher(), `${SESSION_PATH}/grades`))
    );
  });

  it('an expired sub monitor is denied', async () => {
    await testEnv.clearFirestore();
    await seed({ subMonitorUntil: Date.now() - 1000 });
    await assertFails(getDoc(doc(asSub(), gradePath(STUDENT_UID))));
  });

  it('a signed-out caller is denied', async () => {
    await assertFails(
      getDoc(
        doc(
          testEnv.unauthenticatedContext().firestore(),
          gradePath(STUDENT_UID)
        )
      )
    );
  });
});

describe('video activity grade docs: student reads', () => {
  it('the owning student reads it once the class results are published', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await assertSucceeds(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('another student is denied, published or not', async () => {
    await seed({ scoreVisibility: 'score-and-responses' });
    await assertFails(
      getDoc(doc(asStudent(OTHER_STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('a studentRole owner outside the targeted classes is denied', async () => {
    await seed({ scoreVisibility: 'score-only', classIds: ['c1'] });
    const asRoster = (classIds: string[]) =>
      testEnv
        .authenticatedContext(STUDENT_UID, {
          email: `${STUDENT_UID}@student.orono.k12.mn.us`,
          studentRole: true,
          classIds,
          firebase: { sign_in_provider: 'custom' },
        })
        .firestore();
    await assertFails(getDoc(doc(asRoster(['c2']), gradePath(STUDENT_UID))));
    await assertSucceeds(getDoc(doc(asRoster(['c1']), gradePath(STUDENT_UID))));
  });

  it('a student cannot list the collection', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await assertFails(
      getDocs(collection(asStudent(STUDENT_UID), `${SESSION_PATH}/grades`))
    );
  });

  it('the owning student is denied while results are unpublished', async () => {
    await seed();
    await assertFails(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
    await testEnv.clearFirestore();
    await seed({ scoreVisibility: 'none' });
    await assertFails(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('a shown per-student override publishes it before the class', async () => {
    await seed(
      {},
      {
        mode: 'shown',
        visibility: 'score-only',
        publishedAt: 1000,
        expiresAt: null,
      }
    );
    await assertSucceeds(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('a hidden per-student override hides it while the class is published', async () => {
    await seed(
      { scoreVisibility: 'score-only' },
      { mode: 'hidden', publishedAt: 1000, expiresAt: Date.now() + 60_000 }
    );
    await assertFails(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('an expired override falls back to the class level', async () => {
    await seed(
      {},
      {
        mode: 'shown',
        visibility: 'score-only',
        publishedAt: 1000,
        expiresAt: Date.now() - 60_000,
      }
    );
    await assertFails(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
    await testEnv.clearFirestore();
    await seed(
      { scoreVisibility: 'score-only' },
      { mode: 'hidden', publishedAt: 1000, expiresAt: Date.now() - 60_000 }
    );
    await assertSucceeds(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('a PIN joiner reads their own key and is denied on someone else’s', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await assertSucceeds(getDoc(doc(asPinStudent(), gradePath(PIN_KEY))));
    await assertFails(getDoc(doc(asPinStudent(), gradePath(OTHER_PIN_KEY))));
    await assertFails(getDoc(doc(asPinStudent(), gradePath(STUDENT_UID))));
  });

  it('a grade doc with no response behind it is denied to a student', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await assertFails(
      getDoc(doc(asStudent('no-response-uid'), gradePath('no-response-uid')))
    );
  });

  it('a published student still cannot read the answer key', async () => {
    await seed({ scoreVisibility: 'score-responses-and-answers' });
    await assertFails(getDoc(doc(asStudent(STUDENT_UID), KEY_PATH)));
  });
});

describe('video activity grade docs: writes', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-only' }));

  it('the session teacher creates, updates and deletes one', async () => {
    const db = asTeacher();
    await assertSucceeds(
      setDoc(doc(db, gradePath('new-key')), {
        score: 90,
        isCorrect: { q1: true },
        grading: { q1: { points: 1 } },
        verdictsWithheld: false,
        attempt: 1,
        updatedAt: 1000,
      })
    );
    await assertSucceeds(
      updateDoc(doc(db, gradePath(STUDENT_UID)), { score: 70 })
    );
    await assertSucceeds(deleteDoc(doc(db, gradePath(STUDENT_UID))));
  });

  it('a site admin writes one', async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), gradePath(STUDENT_UID)), { score: 70 })
    );
  });

  it('an extra key is denied', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), gradePath('new-key')), {
        score: 90,
        studentUid: STUDENT_UID,
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), gradePath(STUDENT_UID)), { answers: [] })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), gradePath(STUDENT_UID)), { scorePoints: 9 })
    );
  });

  it('students, a sub monitor and another teacher cannot write', async () => {
    await assertFails(
      updateDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)), {
        score: 100,
      })
    );
    await assertFails(
      setDoc(doc(asPinStudent(), gradePath(PIN_KEY)), { score: 100 })
    );
    await assertFails(
      updateDoc(doc(asSub(), gradePath(STUDENT_UID)), { score: 100 })
    );
    await assertFails(
      updateDoc(doc(asOtherTeacher(), gradePath(STUDENT_UID)), { score: 100 })
    );
    await assertFails(deleteDoc(doc(asOtherTeacher(), gradePath(STUDENT_UID))));
  });

  it('a studentRole token is never the owner, even at the teacher uid', async () => {
    const db = testEnv
      .authenticatedContext(TEACHER_UID, {
        email: 'teacher@orono.k12.mn.us',
        studentRole: true,
        classIds: [],
        firebase: { sign_in_provider: 'custom' },
      })
      .firestore();
    await assertFails(
      updateDoc(doc(db, gradePath(STUDENT_UID)), { score: 100 })
    );
  });

  it('other session subcollections are not opened by the shared match', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), `${SESSION_PATH}/notes/x`), { score: 1 })
    );
    await assertFails(getDoc(doc(asTeacher(), `${SESSION_PATH}/notes/x`)));
  });
});

describe('video activity grade docs: the teacher-side batch shapes', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-and-responses' }));

  const publishBatch = (db: ReturnType<typeof asTeacher>) => {
    const batch = writeBatch(db);
    batch.update(doc(db, responsePath(STUDENT_UID)), {
      score: 90,
      verdictsWithheld: false,
    });
    batch.set(doc(db, gradePath(STUDENT_UID)), {
      score: 90,
      isCorrect: { q1: true },
      grading: { q1: { points: 1 } },
      verdictsWithheld: false,
      attempt: 1,
      updatedAt: 1000,
    });
    batch.set(doc(db, gradePath(OTHER_STUDENT_UID)), {
      attempt: 0,
      updatedAt: 1000,
    });
    return batch.commit();
  };

  it('the teacher publishes a response and its grade doc in one batch', async () => {
    await assertSucceeds(publishBatch(asTeacher()));
  });

  it('a site admin publishes a response and its grade doc in one batch', async () => {
    await assertSucceeds(publishBatch(asAdmin()));
  });

  it('another teacher cannot slip a grade doc into a batch', async () => {
    await assertFails(publishBatch(asOtherTeacher()));
  });

  it('the teacher merge-clears the published fields, on an existing doc or a missing one', async () => {
    const db = asTeacher();
    const batch = writeBatch(db);
    for (const key of [STUDENT_UID, 'no-grade-yet'])
      batch.set(
        doc(db, gradePath(key)),
        {
          score: deleteField(),
          isCorrect: deleteField(),
          verdictsWithheld: deleteField(),
          updatedAt: 1000,
        },
        { merge: true }
      );
    await assertSucceeds(batch.commit());
  });

  it('the grader saves and clears one grading entry with the response', async () => {
    const db = asTeacher();
    for (const value of [{ points: 1 }, deleteField()]) {
      const batch = writeBatch(db);
      batch.update(
        doc(db, responsePath(STUDENT_UID)),
        new FieldPath('grading', 'q.1'),
        value
      );
      batch.set(
        doc(db, gradePath(STUDENT_UID)),
        { grading: { 'q.1': value }, attempt: 1, updatedAt: 1000 },
        { merge: true }
      );
      await assertSucceeds(batch.commit());
    }
  });

  it('deleting an assignment deletes grade docs, present or not, with their responses', async () => {
    const db = asTeacher();
    const batch = writeBatch(db);
    for (const key of [STUDENT_UID, OTHER_STUDENT_UID]) {
      batch.delete(doc(db, gradePath(key)));
      batch.delete(doc(db, responsePath(key)));
    }
    batch.delete(doc(db, gradePath('never-written')));
    await assertSucceeds(batch.commit());
  });
});

describe('video activity answer key keeps its rule in the shared match', () => {
  beforeEach(() => seed());

  it('the teacher and a sub monitor read the key; a student does not', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), KEY_PATH)));
    await assertSucceeds(getDoc(doc(asSub(), KEY_PATH)));
    await assertFails(getDoc(doc(asStudent(STUDENT_UID), KEY_PATH)));
    await assertFails(getDoc(doc(asOtherTeacher(), KEY_PATH)));
  });

  it('the teacher writes the key with any shape; a sub monitor and a student do not', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), KEY_PATH), { questions: [], studentUid: 'x' })
    );
    await assertFails(setDoc(doc(asSub(), KEY_PATH), { questions: [] }));
    await assertFails(
      setDoc(doc(asStudent(STUDENT_UID), KEY_PATH), { questions: [] })
    );
  });
});
