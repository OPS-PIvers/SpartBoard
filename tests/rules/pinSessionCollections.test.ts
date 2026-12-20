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
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-pin-session-collections';
const TEACHER_UID = 'teacher-psc';
const OTHER_TEACHER_UID = 'other-teacher-psc';
const STUDENT_UID = 'student-psc';
const OTHER_UID = 'other-student-psc';
const ANON_UID = 'anon-psc';
const CLASS_A = 'class-a';
const OPEN = 'open-session';
const CLOSED = 'closed-session';
const OTHER_SESSION = 'other-session';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const teacher = (uid = TEACHER_UID) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@school.edu`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const pinStudent = (uid = STUDENT_UID, pinSessionId = OPEN) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      classIds: [CLASS_A],
      pinLogin: true,
      pinSessionId,
      auth_time: Math.floor(Date.now() / 1000),
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const ssoStudent = (uid = STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      classIds: [CLASS_A],
      sso: true,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const anon = (uid = ANON_UID) =>
  testEnv
    .authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } })
    .firestore();

const signedOut = () => testEnv.unauthenticatedContext().firestore();

const openPeriod = {
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
};
const closedPeriod = { ...openPeriod, state: 'closed' };

const sessionBase = (periodAccess: Record<string, unknown>) => ({
  teacherUid: TEACHER_UID,
  status: 'active',
  accessMode: 'assignment',
  classIds: [CLASS_A],
  classId: CLASS_A,
  periodAccess,
});

const KINDS = {
  quiz: { coll: 'quiz_sessions' },
  video: { coll: 'video_activity_sessions' },
} as const;

async function seedPinKind(coll: string) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const sessions: [string, Record<string, unknown>][] = [
      [OPEN, { [CLASS_A]: openPeriod }],
      [CLOSED, { [CLASS_A]: closedPeriod }],
      [OTHER_SESSION, { [CLASS_A]: openPeriod }],
    ];
    for (const [id, periods] of sessions) {
      await setDoc(doc(db, `${coll}/${id}`), {
        ...sessionBase(periods),
        ...(coll === 'video_activity_sessions' ? { mode: 'submissions' } : {}),
      });
      await setDoc(doc(db, `${coll}/${id}/content/questions`), {
        publicQuestions: [],
      });
      for (const uid of [STUDENT_UID, OTHER_UID]) {
        await setDoc(doc(db, `${coll}/${id}/responses/${uid}`), {
          studentUid: uid,
          classId: CLASS_A,
          joinedAt: 1000,
          answers: [],
          status: 'joined',
        });
      }
      await setDoc(doc(db, `${coll}/${id}/seats/${STUDENT_UID}`), {
        responseKey: STUDENT_UID,
      });
      await setDoc(doc(db, `${coll}/${id}/seats/${OTHER_UID}`), {
        responseKey: OTHER_UID,
      });
    }
  });
}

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

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await seedDistrictStaff(ctx.firestore(), [
      `${TEACHER_UID}@school.edu`,
      `${OTHER_TEACHER_UID}@school.edu`,
    ]);
  });
});

describe.each(Object.entries(KINDS))(
  '%s session: seats and content for a PIN token',
  (_name, { coll }) => {
    beforeEach(() => seedPinKind(coll));

    const seat = (sid: string, uid: string) => `${coll}/${sid}/seats/${uid}`;
    const content = (sid: string) => `${coll}/${sid}/content/questions`;

    it('reads its own seat in the session it was proven for', async () => {
      await assertSucceeds(getDoc(doc(pinStudent(), seat(OPEN, STUDENT_UID))));
    });

    it("cannot read another student's seat", async () => {
      await assertFails(getDoc(doc(pinStudent(), seat(OPEN, OTHER_UID))));
    });

    it('cannot read its own seat in a session it was not proven for', async () => {
      await assertFails(
        getDoc(doc(pinStudent(), seat(OTHER_SESSION, STUDENT_UID)))
      );
    });

    it('cannot read a seat with a wrong PIN uid on the token', async () => {
      await assertFails(
        getDoc(doc(pinStudent(OTHER_UID), seat(OPEN, STUDENT_UID)))
      );
    });

    it('takes its own seat in its session and refuses it in another', async () => {
      await testEnv.withSecurityRulesDisabled((ctx) =>
        deleteDoc(doc(ctx.firestore(), seat(OPEN, STUDENT_UID)))
      );
      await assertFails(
        setDoc(doc(pinStudent(), seat(OTHER_SESSION, STUDENT_UID)), {
          responseKey: STUDENT_UID,
        })
      );
      await assertSucceeds(
        setDoc(doc(pinStudent(), seat(OPEN, STUDENT_UID)), {
          responseKey: STUDENT_UID,
        })
      );
    });

    it("refuses a seat on another student's response or under another uid", async () => {
      await assertFails(
        setDoc(doc(pinStudent(), seat(OPEN, STUDENT_UID)), {
          responseKey: OTHER_UID,
        })
      );
      await assertFails(
        setDoc(doc(pinStudent(), seat(OPEN, OTHER_UID)), {
          responseKey: OTHER_UID,
        })
      );
    });

    it('refuses extra fields on a seat', async () => {
      await assertFails(
        setDoc(doc(pinStudent(), seat(OPEN, STUDENT_UID)), {
          responseKey: STUDENT_UID,
          classId: CLASS_A,
        })
      );
    });

    it('reads content once its seated period is open', async () => {
      await assertSucceeds(getDoc(doc(pinStudent(), content(OPEN))));
    });

    it('is refused content while its seated period is closed', async () => {
      await assertFails(
        getDoc(doc(pinStudent(STUDENT_UID, CLOSED), content(CLOSED)))
      );
    });

    it('is refused content in a session it was not proven for', async () => {
      await assertFails(getDoc(doc(pinStudent(), content(OTHER_SESSION))));
    });

    it('is refused content with no seat', async () => {
      await testEnv.withSecurityRulesDisabled((ctx) =>
        deleteDoc(doc(ctx.firestore(), seat(OPEN, STUDENT_UID)))
      );
      await assertFails(getDoc(doc(pinStudent(), content(OPEN))));
    });

    it('never writes content', async () => {
      await assertFails(
        setDoc(doc(pinStudent(), content(OPEN)), { publicQuestions: [] })
      );
    });

    it('lets the session teacher read and write content, not another teacher', async () => {
      await assertSucceeds(getDoc(doc(teacher(), content(OPEN))));
      await assertSucceeds(
        setDoc(doc(teacher(), content(OPEN)), { publicQuestions: [] })
      );
      await assertFails(getDoc(doc(teacher(OTHER_TEACHER_UID), content(OPEN))));
      await assertFails(
        setDoc(doc(teacher(OTHER_TEACHER_UID), content(OPEN)), {
          publicQuestions: [],
        })
      );
    });

    it('denies a signed-out caller a seat and content', async () => {
      await assertFails(getDoc(doc(signedOut(), seat(OPEN, STUDENT_UID))));
      await assertFails(getDoc(doc(signedOut(), content(OPEN))));
    });
  }
);

const SEAT_ONLY_KINDS = {
  'mini-app': 'mini_app_sessions',
  'guided learning': 'guided_learning_sessions',
  flashcards: 'flashcard_sessions',
} as const;

describe.each(Object.entries(SEAT_ONLY_KINDS))(
  '%s session: seats and content stay off the PIN token',
  (_name, coll) => {
    const seat = (sid: string, uid: string) => `${coll}/${sid}/seats/${uid}`;
    const content = (sid: string) => `${coll}/${sid}/content/payload`;

    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const sessions: [string, Record<string, unknown>][] = [
          [OPEN, { [CLASS_A]: openPeriod }],
          [CLOSED, { [CLASS_A]: closedPeriod }],
        ];
        for (const [id, periods] of sessions) {
          await setDoc(doc(db, `${coll}/${id}`), {
            ...sessionBase(periods),
            mode: 'submissions',
            assignmentMode: 'submissions',
            submissionsEnabled: true,
            cardsInContent: true,
            cards: [],
          });
          await setDoc(doc(db, content(id)), { payload: [] });
          await setDoc(doc(db, seat(id, STUDENT_UID)), { classId: CLASS_A });
          await setDoc(doc(db, seat(id, OTHER_UID)), { classId: CLASS_A });
        }
      });
    });

    it('lets a student read their own seat and content in an open period', async () => {
      await assertSucceeds(getDoc(doc(ssoStudent(), seat(OPEN, STUDENT_UID))));
      await assertSucceeds(getDoc(doc(ssoStudent(), content(OPEN))));
    });

    it("refuses another student's seat", async () => {
      await assertFails(getDoc(doc(ssoStudent(), seat(OPEN, OTHER_UID))));
    });

    it('hides content from a student seated in a closed period', async () => {
      await assertFails(getDoc(doc(ssoStudent(), content(CLOSED))));
    });

    it('refuses a PIN token its seat and content, even in an open period', async () => {
      await assertFails(getDoc(doc(pinStudent(), seat(OPEN, STUDENT_UID))));
      await assertFails(getDoc(doc(pinStudent(), content(OPEN))));
    });

    it('refuses a PIN token a seat write', async () => {
      await assertFails(
        setDoc(doc(pinStudent(), seat(OPEN, STUDENT_UID)), {
          classId: CLASS_A,
        })
      );
    });

    it('never lets a student write content', async () => {
      await assertFails(
        setDoc(doc(ssoStudent(), content(OPEN)), { payload: [] })
      );
    });

    it('lets the session teacher read content, not another teacher', async () => {
      await assertSucceeds(getDoc(doc(teacher(), content(CLOSED))));
      await assertFails(
        getDoc(doc(teacher(OTHER_TEACHER_UID), content(CLOSED)))
      );
    });

    it('denies a signed-out caller a seat and content', async () => {
      await assertFails(getDoc(doc(signedOut(), seat(OPEN, STUDENT_UID))));
      await assertFails(getDoc(doc(signedOut(), content(OPEN))));
    });
  }
);

describe('live_session_codes', () => {
  const CODE = 'ABC123';

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `live_session_codes/${CODE}`), {
        teacherUid: TEACHER_UID,
        createdAt: 1,
      });
    });
  });

  it('resolves for an anonymous joiner and a PIN student', async () => {
    await assertSucceeds(getDoc(doc(anon(), `live_session_codes/${CODE}`)));
    await assertSucceeds(
      getDoc(doc(pinStudent(), `live_session_codes/${CODE}`))
    );
  });

  it('denies a signed-out caller', async () => {
    await assertFails(getDoc(doc(signedOut(), `live_session_codes/${CODE}`)));
  });

  it('denies listing the codes to everyone, owner included', async () => {
    await assertFails(getDocs(collection(anon(), 'live_session_codes')));
    await assertFails(getDocs(collection(teacher(), 'live_session_codes')));
  });

  it('denies a student creating, changing or deleting a code', async () => {
    await assertFails(
      setDoc(doc(anon(), 'live_session_codes/ZZZ999'), {
        teacherUid: ANON_UID,
        createdAt: 1,
      })
    );
    await assertFails(
      updateDoc(doc(anon(), `live_session_codes/${CODE}`), {
        teacherUid: ANON_UID,
      })
    );
    await assertFails(deleteDoc(doc(anon(), `live_session_codes/${CODE}`)));
    await assertFails(
      deleteDoc(doc(pinStudent(), `live_session_codes/${CODE}`))
    );
  });

  it('denies the owner rewriting a code in place', async () => {
    await assertFails(
      updateDoc(doc(teacher(), `live_session_codes/${CODE}`), {
        teacherUid: OTHER_TEACHER_UID,
      })
    );
  });
});

describe('users/{uid}/rosters/{id}/pin_index', () => {
  const path = `users/${TEACHER_UID}/rosters/roster-1/pin_index/p1`;

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), {
        pseudonym: STUDENT_UID,
        orgId: 'classlink-org-sourced-id',
      });
    });
  });

  it('lets the roster owner read it', async () => {
    await assertSucceeds(getDoc(doc(teacher(), path)));
  });

  it('denies another teacher', async () => {
    await assertFails(getDoc(doc(teacher(OTHER_TEACHER_UID), path)));
  });

  it('denies an anonymous, PIN or SSO student and a signed-out caller', async () => {
    await assertFails(getDoc(doc(anon(), path)));
    await assertFails(getDoc(doc(pinStudent(), path)));
    await assertFails(getDoc(doc(ssoStudent(), path)));
    await assertFails(getDoc(doc(signedOut(), path)));
  });

  it('denies listing it to another teacher or a student', async () => {
    const dir = `users/${TEACHER_UID}/rosters/roster-1/pin_index`;
    await assertFails(getDocs(collection(teacher(OTHER_TEACHER_UID), dir)));
    await assertFails(getDocs(collection(pinStudent(), dir)));
  });

  it('gives no client a write path, the owner included', async () => {
    await assertFails(
      setDoc(doc(teacher(), `${path}-new`), { pseudonym: STUDENT_UID })
    );
    await assertFails(
      updateDoc(doc(teacher(), path), { pseudonym: OTHER_UID })
    );
    await assertFails(deleteDoc(doc(teacher(), path)));
    await assertFails(
      setDoc(doc(pinStudent(), `${path}-new`), { pseudonym: STUDENT_UID })
    );
  });
});
