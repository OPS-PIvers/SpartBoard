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
  doc,
  getDoc,
  getDocs,
  deleteField,
  FieldPath,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-grade-docs-test';
const SESSION_ID = 'session-grades';
const TEACHER_UID = 'teacher-uid-grades';
const OTHER_TEACHER_UID = 'other-teacher-uid-grades';
const SUB_UID = 'sub-uid-grades';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const STUDENT_UID = 'student-uid-grades';
const OTHER_STUDENT_UID = 'other-student-uid-grades';
const PIN_UID = 'anon-pin-uid-grades';
const PIN_KEY = 'pin-period_1-01';
const OTHER_PIN_KEY = 'pin-period_1-02';
const SESSION_PATH = `quiz_sessions/${SESSION_ID}`;
const gradePath = (key: string) => `${SESSION_PATH}/grades/${key}`;
const responsePath = (key: string) => `${SESSION_PATH}/responses/${key}`;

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

const grade = { score: 80, scorePoints: 8, isCorrect: { q1: true } };

const seed = async (
  session: Record<string, unknown> = {},
  override: Record<string, unknown> | null = null
) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, SESSION_PATH), {
      teacherUid: TEACHER_UID,
      status: 'ended',
      code: 'GRADES',
      classIds: [],
      subMonitorUids: [SUB_UID],
      subMonitorUntil: Date.now() + 3_600_000,
      ...session,
    });
    const response = (studentUid: string) => ({
      studentUid,
      status: 'completed',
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

describe('quiz grade docs: staff reads', () => {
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
});

describe('quiz grade docs: student reads', () => {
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

  it('showScoreOnSubmit alone does not publish the grade doc', async () => {
    await seed({ showScoreOnSubmit: true });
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
});

describe('quiz grade docs: writes', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-only' }));

  it('the session teacher creates, updates and deletes one', async () => {
    const db = asTeacher();
    await assertSucceeds(
      setDoc(doc(db, gradePath('new-key')), {
        score: 90,
        scorePoints: 9,
        isCorrect: { q1: true },
        grading: { q1: { points: 1 } },
        comments: { q1: 'Nice work' },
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
});

describe('quiz grade docs: the teacher-side batch shapes', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-and-responses' }));

  const publishBatch = (db: ReturnType<typeof asTeacher>) => {
    const batch = writeBatch(db);
    batch.update(doc(db, responsePath(STUDENT_UID)), {
      score: 90,
      scorePoints: 9,
    });
    batch.set(doc(db, gradePath(STUDENT_UID)), {
      score: 90,
      scorePoints: 9,
      isCorrect: { q1: true },
      grading: { q1: { points: 1 } },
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
    batch.update(doc(db, responsePath(STUDENT_UID)), {
      resultsOverride: { mode: 'hidden', publishedAt: 1000 },
    });
    for (const key of [STUDENT_UID, 'no-grade-yet'])
      batch.set(
        doc(db, gradePath(key)),
        { isCorrect: deleteField(), grading: deleteField(), updatedAt: 1000 },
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
      batch.delete(doc(db, `${responsePath(key)}/live/state`));
      batch.delete(doc(db, responsePath(key)));
    }
    batch.delete(doc(db, gradePath('never-written')));
    await assertSucceeds(batch.commit());
  });
});

describe('the shared subcollection rule stays scoped', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-only' }));

  it('attemptScores stays read-only and staff-only', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `${SESSION_PATH}/attemptScores/${STUDENT_UID}`),
        { '1': 80 }
      );
    });
    const path = `${SESSION_PATH}/attemptScores/${STUDENT_UID}`;
    await assertSucceeds(getDoc(doc(asTeacher(), path)));
    await assertFails(getDoc(doc(asStudent(STUDENT_UID), path)));
    await assertFails(setDoc(doc(asTeacher(), path), { '1': 90 }));
  });

  it('live stays teacher-written and admins cannot write it', async () => {
    const path = `${SESSION_PATH}/live/names`;
    await assertSucceeds(setDoc(doc(asTeacher(), path), { names: {} }));
    await assertFails(setDoc(doc(asAdmin(), path), { names: {} }));
  });

  it('an unlisted subcollection gets nothing from it', async () => {
    const path = `${SESSION_PATH}/somethingElse/x`;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), { a: 1 });
    });
    await assertFails(getDoc(doc(asTeacher(), path)));
    await assertFails(getDoc(doc(asAdmin(), path)));
    await assertFails(
      setDoc(doc(asTeacher(), `${SESSION_PATH}/somethingElse/x`), { a: 1 })
    );
  });
});
