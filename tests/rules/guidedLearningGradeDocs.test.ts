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
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-gl-grade-docs-test';
const SESSION_ID = 'gl-session-grades';
const TEACHER_UID = 'teacher-uid-gl-grades';
const OTHER_TEACHER_UID = 'other-teacher-uid-gl-grades';
const SUB_UID = 'sub-uid-gl-grades';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const STUDENT_UID = 'student-uid-gl-grades';
const OTHER_STUDENT_UID = 'other-student-uid-gl-grades';
const PIN_UID = 'anon-pin-uid-gl-grades';
const SESSION_PATH = `guided_learning_sessions/${SESSION_ID}`;
const gradePath = (key: string) => `${SESSION_PATH}/grades/${key}`;
const responsePath = (key: string) => `${SESSION_PATH}/responses/${key}`;
const VIEW_PATH = `${SESSION_PATH}/views/v1`;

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
const DOMAIN_ADMIN_EMAIL = 'domain-admin@orono.k12.mn.us';
const asDomainAdmin = () => staff('domain-admin-uid', DOMAIN_ADMIN_EMAIL);
const VIEW_AS_SID = 'view-as-sid-gl-grades';
const asViewAsTeacher = (ro: boolean) =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@orono.k12.mn.us',
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'custom' },
      viewAs: {
        by: ADMIN_EMAIL,
        sid: VIEW_AS_SID,
        ro,
        adminTarget: false,
        exp: Date.now() + 30 * 60 * 1000,
      },
    })
    .firestore();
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

const grade = { score: 80, attempt: 1, updatedAt: 1000 };

const seed = async (
  session: Record<string, unknown> = {},
  override: Record<string, unknown> | null = null
) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, `admins/${DOMAIN_ADMIN_EMAIL}`), {
      source: 'organizationMembersSync',
      orgId: 'orono',
      roleId: 'domain_admin',
    });
    await setDoc(doc(db, `view_as_sessions/${VIEW_AS_SID}`), {
      by: ADMIN_EMAIL,
      targetUid: TEACHER_UID,
      endedAt: null,
    });
    await setDoc(doc(db, SESSION_PATH), {
      id: SESSION_ID,
      setId: 'set-1',
      teacherUid: TEACHER_UID,
      status: 'active',
      assignmentMode: 'submissions',
      createdAt: 1,
      classIds: [],
      subMonitorUids: [SUB_UID],
      subMonitorUntil: Date.now() + 3_600_000,
      ...session,
    });
    const response = (uid: string) => ({
      sessionId: SESSION_ID,
      studentAnonymousId: uid,
      answers: [],
      startedAt: 1,
      completedAt: 1000,
      score: null,
      ...(override ? { resultsOverride: override } : {}),
    });
    for (const uid of [STUDENT_UID, OTHER_STUDENT_UID, PIN_UID]) {
      await setDoc(doc(db, responsePath(uid)), response(uid));
      await setDoc(doc(db, gradePath(uid)), grade);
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

describe('guided learning grade docs: staff reads', () => {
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

describe('guided learning grade docs: student reads', () => {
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

  it('a PIN joiner reads their own grade doc and is denied on someone else’s', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await assertSucceeds(getDoc(doc(asPinStudent(), gradePath(PIN_UID))));
    await assertFails(getDoc(doc(asPinStudent(), gradePath(STUDENT_UID))));
  });

  it('a response whose student id names someone else is denied to the reader', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), responsePath(STUDENT_UID)), {
        studentAnonymousId: OTHER_STUDENT_UID,
      });
    });
    await assertFails(
      getDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)))
    );
  });

  it('a grade doc with no response behind it is denied to a student', async () => {
    await seed({ scoreVisibility: 'score-only' });
    await assertFails(
      getDoc(doc(asStudent('no-response-uid'), gradePath('no-response-uid')))
    );
  });
});

describe('guided learning grade docs: writes', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-only' }));

  it('the session teacher creates, updates and deletes one', async () => {
    const db = asTeacher();
    await assertSucceeds(
      setDoc(doc(db, gradePath('new-key')), {
        score: 90,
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
        studentAnonymousId: STUDENT_UID,
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), gradePath(STUDENT_UID)), {
        isCorrect: { q1: true },
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), gradePath(STUDENT_UID)), {
        grading: { q1: { points: 1 } },
      })
    );
  });

  it('students, a sub monitor and another teacher cannot write', async () => {
    await assertFails(
      updateDoc(doc(asStudent(STUDENT_UID), gradePath(STUDENT_UID)), {
        score: 100,
      })
    );
    await assertFails(
      setDoc(doc(asPinStudent(), gradePath(PIN_UID)), { score: 100 })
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

  it('a sub monitor cannot delete one', async () => {
    await assertFails(deleteDoc(doc(asSub(), gradePath(STUDENT_UID))));
  });

  it('a district admin reads and writes in their own district only', async () => {
    await assertSucceeds(getDoc(doc(asDomainAdmin(), gradePath(STUDENT_UID))));
    await testEnv.clearFirestore();
    await seed({ scoreVisibility: 'score-only', orgId: 'other-district' });
    await assertFails(getDoc(doc(asDomainAdmin(), gradePath(STUDENT_UID))));
    await assertFails(
      updateDoc(doc(asDomainAdmin(), gradePath(STUDENT_UID)), { score: 70 })
    );
    await assertFails(
      setDoc(doc(asDomainAdmin(), gradePath('new-key')), { score: 70 })
    );
  });

  it('a read-only View as tab of the teacher cannot write one; an unlocked tab can', async () => {
    await assertSucceeds(
      updateDoc(doc(asViewAsTeacher(false), gradePath(STUDENT_UID)), {
        score: 90,
      })
    );
    await assertFails(
      updateDoc(doc(asViewAsTeacher(true), gradePath(STUDENT_UID)), {
        score: 100,
      })
    );
    await assertFails(
      setDoc(doc(asViewAsTeacher(true), gradePath('new-key')), { score: 100 })
    );
    await assertFails(
      deleteDoc(doc(asViewAsTeacher(true), gradePath(STUDENT_UID)))
    );
  });

  it('other session subcollections are not opened by the shared match', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), `${SESSION_PATH}/notes/x`), { score: 1 })
    );
    await assertFails(getDoc(doc(asTeacher(), `${SESSION_PATH}/notes/x`)));
  });
});

describe('guided learning grade docs: the teacher-side batch shapes', () => {
  beforeEach(() => seed({ scoreVisibility: 'score-only' }));

  it('the teacher publishes a response and its grade doc in one batch', async () => {
    const db = asTeacher();
    const batch = writeBatch(db);
    batch.update(doc(db, responsePath(STUDENT_UID)), { score: 90 });
    batch.set(doc(db, gradePath(STUDENT_UID)), {
      score: 90,
      attempt: 1,
      updatedAt: 1000,
    });
    await assertSucceeds(batch.commit());
  });

  it('another teacher cannot slip a grade doc into a batch', async () => {
    const db = asOtherTeacher();
    const batch = writeBatch(db);
    batch.set(doc(db, gradePath(STUDENT_UID)), { score: 90 });
    await assertFails(batch.commit());
  });

  it('the teacher merge-clears the score, on an existing doc or a missing one', async () => {
    const db = asTeacher();
    const batch = writeBatch(db);
    for (const key of [STUDENT_UID, 'no-grade-yet'])
      batch.set(
        doc(db, gradePath(key)),
        { score: deleteField(), updatedAt: 1000 },
        { merge: true }
      );
    await assertSucceeds(batch.commit());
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

describe('guided learning views keep their rule in the shared match', () => {
  it('the teacher reads views; a sub monitor, a student and another teacher do not', async () => {
    await seed({ assignmentMode: 'view-only' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), VIEW_PATH), { viewedAt: 1 });
    });
    await assertSucceeds(getDoc(doc(asTeacher(), VIEW_PATH)));
    await assertSucceeds(getDoc(doc(asAdmin(), VIEW_PATH)));
    await assertFails(getDoc(doc(asSub(), VIEW_PATH)));
    await assertFails(getDoc(doc(asStudent(STUDENT_UID), VIEW_PATH)));
    await assertFails(getDoc(doc(asOtherTeacher(), VIEW_PATH)));
  });

  it('a viewer records a view on a view-only session only', async () => {
    await seed({ assignmentMode: 'view-only' });
    await assertSucceeds(
      addDoc(collection(asPinStudent(), `${SESSION_PATH}/views`), {
        viewedAt: serverTimestamp(),
      })
    );
    await assertFails(
      addDoc(collection(asPinStudent(), `${SESSION_PATH}/views`), {
        viewedAt: serverTimestamp(),
        extra: 1,
      })
    );
    await testEnv.clearFirestore();
    await seed();
    await assertFails(
      addDoc(collection(asPinStudent(), `${SESSION_PATH}/views`), {
        viewedAt: serverTimestamp(),
      })
    );
  });

  it('a view shape cannot be written as a grade, nor a grade as a view', async () => {
    await seed({ assignmentMode: 'view-only' });
    await assertFails(
      setDoc(doc(asPinStudent(), gradePath('x')), {
        viewedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(asStudent(STUDENT_UID), gradePath('x')), {
        viewedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(asTeacher(), `${SESSION_PATH}/views/x`), { score: 1 })
    );
  });

  it('a view cannot be updated or deleted, even by the teacher', async () => {
    await seed({ assignmentMode: 'view-only' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), VIEW_PATH), { viewedAt: 1 });
    });
    await assertFails(
      updateDoc(doc(asTeacher(), VIEW_PATH), { viewedAt: serverTimestamp() })
    );
    await assertFails(deleteDoc(doc(asTeacher(), VIEW_PATH)));
  });
});
