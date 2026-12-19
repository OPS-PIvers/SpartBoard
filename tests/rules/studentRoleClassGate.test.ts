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
  setDoc,
  getDoc,
  getDocs,
  collection,
  deleteDoc,
  updateDoc,
  doc,
  query,
  where,
  writeBatch,
  serverTimestamp,
  type CollectionReference,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-student-gate-test';
const SESSION_A = 'session-class-a';
const SESSION_B = 'session-class-b';
const CLASS_A = 'class-A';
const CLASS_B = 'class-B';
const TEACHER_UID = 'teacher-uid-1';
const STUDENT_A_UID = 'student-a-uid';
const STUDENT_EMPTY_UID = 'student-empty-uid';
const ADMIN_EMAIL = 'admin@example.com';
const ANON_UID = 'anon-pin-uid';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asStudentA = () =>
  testEnv
    .authenticatedContext(STUDENT_A_UID, {
      email: '',
      studentRole: true,
      classIds: [CLASS_A],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asStudentEmpty = () =>
  testEnv
    .authenticatedContext(STUDENT_EMPTY_UID, {
      email: '',
      studentRole: true,
      classIds: [],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asAnonStudent = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      email: '',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asAnonStudentBareToken = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asUnauth = () => testEnv.unauthenticatedContext().firestore();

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

function sessionDoc(classId: string) {
  return {
    teacherUid: TEACHER_UID,
    classIds: [classId],
    classId,
    status: 'active',
  };
}

function vaFields(sessionId: string, classId: string) {
  return {
    id: sessionId,
    activityId: 'act-1',
    activityTitle: 'Test',
    youtubeUrl: 'https://youtu.be/x',
    questions: [],
    settings: {},
    allowedPins: [],
    createdAt: 1000,
    assignmentName: 'Assignment',
    classIds: [classId],
    classId,
    teacherUid: TEACHER_UID,
    status: 'active',
  };
}

type SeedOptions = { withResponses?: boolean };

async function seedSessions(cols: string[], opts: SeedOptions = {}) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { email: ADMIN_EMAIL });

    for (const col of cols) {
      const isVa = col === 'video_activity_sessions';
      await setDoc(
        doc(db, `${col}/${SESSION_A}`),
        isVa ? vaFields(SESSION_A, CLASS_A) : sessionDoc(CLASS_A)
      );
      await setDoc(
        doc(db, `${col}/${SESSION_B}`),
        isVa ? vaFields(SESSION_B, CLASS_B) : sessionDoc(CLASS_B)
      );

      if (opts.withResponses) {
        if (col === 'quiz_sessions') {
          await setDoc(
            doc(db, `${col}/${SESSION_A}/responses/${STUDENT_A_UID}`),
            {
              studentUid: STUDENT_A_UID,
              pin: '9999',
              joinedAt: 1000,
              score: null,
              answers: [],
              status: 'active',
              tabSwitchWarnings: 0,
            }
          );
        } else if (col === 'video_activity_sessions') {
          await setDoc(
            doc(db, `${col}/${SESSION_A}/responses/${STUDENT_A_UID}`),
            {
              studentUid: STUDENT_A_UID,
              pin: '9999',
              name: 'Student A',
              joinedAt: 1000,
              score: null,
              completedAt: null,
              answers: [],
            }
          );
        } else if (col === 'guided_learning_sessions') {
          await setDoc(
            doc(db, `${col}/${SESSION_A}/responses/${STUDENT_A_UID}`),
            {
              studentAnonymousId: STUDENT_A_UID,
              sessionId: SESSION_A,
              startedAt: 1000,
              score: null,
              answers: [],
            }
          );
        }
      }
    }
  });
}

const ALL_SESSION_COLS = [
  'quiz_sessions',
  'video_activity_sessions',
  'guided_learning_sessions',
  'mini_app_sessions',
  'activity_wall_sessions',
];

describe('session reads — authenticated access (class gate moved to writes)', () => {
  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedSessions(ALL_SESSION_COLS);
  });

  for (const col of ALL_SESSION_COLS) {
    describe(col, () => {
      it('student with matching classId can read session-A', async () => {
        await assertSucceeds(getDoc(doc(asStudentA(), `${col}/${SESSION_A}`)));
      });

      it('student can read session-B (out-of-class metadata is no longer gated at reads; write rules enforce the class gate)', async () => {
        await assertSucceeds(getDoc(doc(asStudentA(), `${col}/${SESSION_B}`)));
      });

      it('student with empty classIds can still read session metadata', async () => {
        await assertSucceeds(
          getDoc(doc(asStudentEmpty(), `${col}/${SESSION_A}`))
        );
        await assertSucceeds(
          getDoc(doc(asStudentEmpty(), `${col}/${SESSION_B}`))
        );
      });

      it('teacher (no studentRole claim) can read any session', async () => {
        await assertSucceeds(getDoc(doc(asTeacher(), `${col}/${SESSION_A}`)));
        await assertSucceeds(getDoc(doc(asTeacher(), `${col}/${SESSION_B}`)));
      });

      it('anonymous PIN student can read any session', async () => {
        await assertSucceeds(
          getDoc(doc(asAnonStudent(), `${col}/${SESSION_A}`))
        );
        await assertSucceeds(
          getDoc(doc(asAnonStudent(), `${col}/${SESSION_B}`))
        );
      });

      it('unauthenticated caller cannot read', async () => {
        await assertFails(getDoc(doc(asUnauth(), `${col}/${SESSION_A}`)));
      });
    });
  }
});

describe('quiz_sessions/responses — student-role gate', () => {
  const respPath = (session: string) =>
    `quiz_sessions/${session}/responses/${STUDENT_A_UID}`;
  const baseResp = (pin = '1234', score: null | number = null) => ({
    studentUid: STUDENT_A_UID,
    pin,
    joinedAt: 1000,
    score,
    answers: [],
    status: 'joined',
    tabSwitchWarnings: 0,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedSessions(['quiz_sessions'], { withResponses: true });
  });

  it('student in class-A can create response on session-A', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), respPath(SESSION_A)));
    });
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), {
        ...baseResp(),
        joinedAt: 2000,
        pin: '',
      })
    );
  });

  it('student in class-A cannot create response on session-B', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_B)), {
        ...baseResp(),
        joinedAt: 2000,
      })
    );
  });

  it('student in class-A can read own response on session-A', async () => {
    await assertSucceeds(getDoc(doc(asStudentA(), respPath(SESSION_A))));
  });

  it('student in class-A cannot read response on session-B', async () => {
    await assertFails(getDoc(doc(asStudentA(), respPath(SESSION_B))));
  });

  it('teacher can read any response', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), respPath(SESSION_A))));
  });

  it('student can update allowed fields on session-A response', async () => {
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), {
        ...baseResp('9999'),
        answers: [{ q: 0, a: 'B' }],
        status: 'in-progress',
        submittedAt: Date.now(),
      })
    );
  });

  it('student cannot mutate immutable pin field', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), baseResp('CHANGED'))
    );
  });

  it('student cannot set score field', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), baseResp('9999', 100))
    );
  });

  it('student in class-A cannot update response on session-B', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_B)), baseResp('9999'))
    );
  });

  it('student-role user can create response on untargeted session (no classId)', async () => {
    const UNTARGETED = 'session-untargeted';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `quiz_sessions/${UNTARGETED}`), {
        teacherUid: TEACHER_UID,
        status: 'active',
      });
    });
    await assertSucceeds(
      setDoc(
        doc(
          asStudentA(),
          `quiz_sessions/${UNTARGETED}/responses/${STUDENT_A_UID}`
        ),
        { ...baseResp(), joinedAt: 2000, pin: '' }
      )
    );
  });

  it('a classId-only quiz session is treated as untargeted (legacy gate removed)', async () => {
    const LEGACY = 'session-legacy-classid';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `quiz_sessions/${LEGACY}`), {
        teacherUid: TEACHER_UID,
        classId: CLASS_B,
        status: 'active',
      });
    });
    const legacyResp = `quiz_sessions/${LEGACY}/responses/${STUDENT_A_UID}`;
    await assertSucceeds(
      setDoc(doc(asStudentA(), legacyResp), {
        ...baseResp(),
        joinedAt: 2000,
        pin: '',
      })
    );
    await assertSucceeds(getDoc(doc(asStudentA(), legacyResp)));
  });

  describe('answer history', () => {
    const LEGACY = 'session-legacy-history';
    const histPath = (session: string) => `${respPath(session)}/history/h1`;

    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, `quiz_sessions/${LEGACY}`), {
          teacherUid: TEACHER_UID,
          classId: CLASS_B,
          status: 'active',
        });
        for (const s of [SESSION_A, SESSION_B, LEGACY]) {
          await setDoc(doc(db, respPath(s)), baseResp());
          await setDoc(doc(db, histPath(s)), {
            questionId: 'q1',
            answer: 'A',
            answeredAt: 1000,
            status: 'draft',
            snapshotAt: 1000,
          });
        }
      });
    });

    it('lets the owning student in the session class read it', async () => {
      await assertSucceeds(getDoc(doc(asStudentA(), histPath(SESSION_A))));
    });

    it('hides it from the owning student once out of the session class', async () => {
      await assertFails(getDoc(doc(asStudentA(), histPath(SESSION_B))));
    });

    it('treats a classId-only session as untargeted, like the parent read', async () => {
      await assertSucceeds(getDoc(doc(asStudentA(), histPath(LEGACY))));
    });

    it('still lets the session teacher read it', async () => {
      await assertSucceeds(getDoc(doc(asTeacher(), histPath(SESSION_B))));
    });

    it('still lets a site admin read it', async () => {
      const asAdmin = testEnv
        .authenticatedContext('admin-uid', {
          email: ADMIN_EMAIL,
          email_verified: true,
          studentRole: false,
          classIds: [],
          firebase: { sign_in_provider: 'google.com' },
        })
        .firestore();
      await assertSucceeds(getDoc(doc(asAdmin, histPath(SESSION_B))));
    });

    it('lets an anonymous PIN owner read their own history', async () => {
      const anonHist = `quiz_sessions/${SESSION_A}/responses/pin-p1-5678/history/h1`;
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, `quiz_sessions/${SESSION_A}/responses/pin-p1-5678`),
          { ...baseResp('5678'), studentUid: ANON_UID }
        );
        await setDoc(doc(db, anonHist), {
          questionId: 'q1',
          answer: 'A',
          answeredAt: 1000,
          status: 'draft',
          snapshotAt: 1000,
        });
      });
      await assertSucceeds(getDoc(doc(asAnonStudent(), anonHist)));
    });

    it('denies a different student in the same class', async () => {
      const asClassmate = testEnv
        .authenticatedContext('student-c-uid', {
          email: '',
          studentRole: true,
          classIds: [CLASS_A],
          firebase: { sign_in_provider: 'custom' },
        })
        .firestore();
      await assertFails(getDoc(doc(asClassmate, histPath(SESSION_A))));
    });

    const newHist = () => ({
      questionId: 'q1',
      answer: 'B',
      answeredAt: 2000,
      status: 'draft',
      snapshotAt: serverTimestamp(),
    });

    it('lets the owning student in the session class create it', async () => {
      await assertSucceeds(
        setDoc(
          doc(asStudentA(), `${respPath(SESSION_A)}/history/h2`),
          newHist()
        )
      );
    });

    it('refuses a create from the owning student once out of the session class', async () => {
      await assertFails(
        setDoc(
          doc(asStudentA(), `${respPath(SESSION_B)}/history/h2`),
          newHist()
        )
      );
    });

    it('still lets the owner create under a classId-only session', async () => {
      await assertSucceeds(
        setDoc(doc(asStudentA(), `${respPath(LEGACY)}/history/h2`), newHist())
      );
    });

    it('lets an anonymous PIN owner create their own history', async () => {
      const anonResp = `quiz_sessions/${SESSION_A}/responses/pin-p1-5678`;
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), anonResp), {
          ...baseResp('5678'),
          studentUid: ANON_UID,
        });
      });
      await assertSucceeds(
        setDoc(
          doc(asAnonStudentBareToken(), `${anonResp}/history/h2`),
          newHist()
        )
      );
    });
  });

  it('anonymous PIN student can create response without studentRole restriction', async () => {
    await assertSucceeds(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_A}/responses/pin-p1-5678`
        ),
        {
          studentUid: ANON_UID,
          pin: '5678',
          classPeriod: 'p1',
          joinedAt: 2000,
          score: null,
          answers: [],
          status: 'joined',
          tabSwitchWarnings: 0,
        }
      )
    );
  });

  it('anonymous PIN student cannot create response with arbitrary key shape', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_A}/responses/victim-arbitrary-key`
        ),
        {
          studentUid: ANON_UID,
          pin: '5678',
          classPeriod: 'p1',
          joinedAt: 2000,
          score: null,
          answers: [],
          status: 'active',
          tabSwitchWarnings: 0,
        }
      )
    );
  });

  it('studentRole user cannot create response under a pin-scheme key', async () => {
    await assertFails(
      setDoc(
        doc(asStudentA(), `quiz_sessions/${SESSION_A}/responses/pin-p1-1234`),
        { ...baseResp(), joinedAt: 2000 }
      )
    );
  });

  it('anonymous PIN student with bare token (no custom claims) can create + get + update response', async () => {
    const responseRef = doc(
      asAnonStudentBareToken(),
      `quiz_sessions/${SESSION_A}/responses/pin-p1-5678`
    );

    await assertFails(getDoc(responseRef));

    await assertSucceeds(
      setDoc(responseRef, {
        studentUid: ANON_UID,
        pin: '5678',
        classPeriod: 'p1',
        joinedAt: 2000,
        score: null,
        answers: [],
        status: 'joined',
        tabSwitchWarnings: 0,
        completedAttempts: 0,
      })
    );
    await assertSucceeds(getDoc(responseRef));

    await assertSucceeds(
      setDoc(responseRef, {
        studentUid: ANON_UID,
        pin: '5678',
        classPeriod: 'p1',
        joinedAt: 2000,
        score: null,
        answers: [{ questionId: 'q1', value: 'B' }],
        status: 'in-progress',
        submittedAt: Date.now(),
        tabSwitchWarnings: 0,
        completedAttempts: 0,
      })
    );
  });
});

describe('video_activity_sessions/responses — student-role gate', () => {
  const col = 'video_activity_sessions';
  const respPath = (session: string) =>
    `${col}/${session}/responses/${STUDENT_A_UID}`;
  const baseResp = (pin = '1234') => ({
    studentUid: STUDENT_A_UID,
    pin,
    name: 'Student A',
    joinedAt: 1000,
    score: null,
    completedAt: null,
    answers: [],
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedSessions([col], { withResponses: true });
  });

  it('student in class-A can create response on session-A', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), respPath(SESSION_A)));
    });
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), {
        ...baseResp(),
        joinedAt: 2000,
        pin: '',
      })
    );
  });

  it('student in class-A cannot create response on session-B', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_B)), {
        ...baseResp(),
        joinedAt: 2000,
      })
    );
  });

  it('student in class-A can read own response on session-A', async () => {
    await assertSucceeds(getDoc(doc(asStudentA(), respPath(SESSION_A))));
  });

  it('student in class-A cannot read response on session-B', async () => {
    await assertFails(getDoc(doc(asStudentA(), respPath(SESSION_B))));
  });

  it('teacher can read responses on any session', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), respPath(SESSION_A))));
  });

  it('student can update allowed fields on session-A response', async () => {
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), {
        ...baseResp('9999'),
        completedAt: Date.now(),
        completedAttempts: 1,
        answers: [{ q: 0, a: 'A' }],
      })
    );
  });

  it('student in class-A cannot update response on session-B', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_B)), baseResp('9999'))
    );
  });

  it('anonymous PIN student can create response under pin-{period}-{pin} key', async () => {
    const period = 'period_1';
    const pin = '5678';
    const responseKey = `pin-${period}-${pin}`;
    await assertSucceeds(
      setDoc(
        doc(asAnonStudent(), `${col}/${SESSION_A}/responses/${responseKey}`),
        {
          studentUid: ANON_UID,
          pin,
          classPeriod: period,
          joinedAt: 2000,
          score: null,
          completedAt: null,
          answers: [],
          completedAttempts: 0,
          tabSwitchWarnings: 0,
        }
      )
    );
  });

  it('anonymous PIN student cannot create response under arbitrary key shape', async () => {
    await assertFails(
      setDoc(
        doc(asAnonStudent(), `${col}/${SESSION_A}/responses/${ANON_UID}`),
        {
          studentUid: ANON_UID,
          pin: '5678',
          classPeriod: 'period_1',
          joinedAt: 2000,
          score: null,
          completedAt: null,
          answers: [],
          completedAttempts: 0,
          tabSwitchWarnings: 0,
        }
      )
    );
  });

  it('denies a response create that plants session fields', async () => {
    const join = {
      studentUid: ANON_UID,
      pin: '5678',
      classPeriod: 'period_1',
      joinedAt: 2000,
      score: null,
      completedAt: null,
      answers: [],
      completedAttempts: 0,
      tabSwitchWarnings: 0,
    };
    const anonRef = doc(
      asAnonStudent(),
      `${col}/${SESSION_A}/responses/pin-period_1-5678`
    );
    await assertFails(setDoc(anonRef, { ...join, teacherUid: TEACHER_UID }));
    await assertFails(setDoc(anonRef, { ...join, rosterIds: ['roster-1'] }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), respPath(SESSION_A)));
    });
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), {
        ...baseResp(),
        teacherUid: TEACHER_UID,
        rosterIds: ['roster-1'],
      })
    );
    await assertSucceeds(setDoc(anonRef, join));
  });

  it('studentRole user cannot create response under pin-scheme key', async () => {
    const responseKey = 'pin-period_1-9999';
    await assertFails(
      setDoc(
        doc(asStudentA(), `${col}/${SESSION_A}/responses/${responseKey}`),
        {
          studentUid: STUDENT_A_UID,
          pin: '9999',
          classPeriod: 'period_1',
          joinedAt: 2000,
          score: null,
          completedAt: null,
          answers: [],
          completedAttempts: 0,
          tabSwitchWarnings: 0,
        }
      )
    );
  });

  it('student cannot decrement completedAttempts on update', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), respPath(SESSION_A)), {
        studentUid: STUDENT_A_UID,
        pin: '9999',
        name: 'Student A',
        joinedAt: 1000,
        score: null,
        completedAt: null,
        answers: [],
        completedAttempts: 2,
        tabSwitchWarnings: 0,
      });
    });
    await assertFails(
      updateDoc(doc(asStudentA(), respPath(SESSION_A)), {
        completedAttempts: 1,
      })
    );
  });

  it('student cannot decrement tabSwitchWarnings on update', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), respPath(SESSION_A)), {
        studentUid: STUDENT_A_UID,
        pin: '9999',
        name: 'Student A',
        joinedAt: 1000,
        score: null,
        completedAt: null,
        answers: [],
        completedAttempts: 0,
        tabSwitchWarnings: 3,
      });
    });
    await assertFails(
      updateDoc(doc(asStudentA(), respPath(SESSION_A)), {
        tabSwitchWarnings: 1,
      })
    );
  });
});

describe('guided_learning_sessions/responses — student-role gate', () => {
  const col = 'guided_learning_sessions';
  const respPath = (session: string) =>
    `${col}/${session}/responses/${STUDENT_A_UID}`;
  const baseResp = (session = SESSION_A) => ({
    studentAnonymousId: STUDENT_A_UID,
    sessionId: session,
    startedAt: 1000,
    score: null,
    answers: [],
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedSessions([col], { withResponses: true });
  });

  it('student in class-A can create response on session-A', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), respPath(SESSION_A)));
    });
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), baseResp())
    );
  });

  it('student in class-A cannot create response on session-B', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_B)), baseResp(SESSION_B))
    );
  });

  it('student in class-A can read own response on session-A', async () => {
    await assertSucceeds(getDoc(doc(asStudentA(), respPath(SESSION_A))));
  });

  it('student in class-A cannot read response on session-B', async () => {
    await assertFails(getDoc(doc(asStudentA(), respPath(SESSION_B))));
  });

  it('teacher can read responses on any session', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), respPath(SESSION_A))));
  });

  it('student can update allowed fields on session-A response', async () => {
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath(SESSION_A)), {
        ...baseResp(),
        answers: [{ q: 0, a: 'B' }],
        completedAt: Date.now(),
      })
    );
  });

  it('student in class-A cannot update response on session-B', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), respPath(SESSION_B)), baseResp(SESSION_B))
    );
  });

  it('anonymous PIN student can create response without studentRole restriction', async () => {
    await assertSucceeds(
      setDoc(
        doc(asAnonStudent(), `${col}/${SESSION_A}/responses/${ANON_UID}`),
        {
          studentAnonymousId: ANON_UID,
          sessionId: SESSION_A,
          score: null,
          answers: [],
        }
      )
    );
  });
});

const addWallSub = (c: CollectionReference, d: Record<string, unknown>) =>
  setDoc(doc(c, 'sub-1'), d);

describe('activity_wall_sessions/submissions — student-role gate', () => {
  const col = 'activity_wall_sessions';
  const subCol = (session: string) =>
    collection(asStudentA(), `${col}/${session}/submissions`);
  const validSub = () => ({
    id: 'sub-1',
    content: 'Hello world',
    submittedAt: Date.now(),
    status: 'approved' as const,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedSessions([col]);
  });

  it('student in class-A can submit to session-A', async () => {
    await assertSucceeds(addWallSub(subCol(SESSION_A), validSub()));
  });

  it('student in class-A cannot submit to session-B (wrong class)', async () => {
    await assertFails(addWallSub(subCol(SESSION_B), validSub()));
  });

  it('student with empty classIds cannot submit to any session', async () => {
    await assertFails(
      addWallSub(
        collection(asStudentEmpty(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });

  it('anonymous PIN student can submit without studentRole restriction', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asAnonStudent(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });

  it('teacher (non-anonymous) can submit (no studentRole block)', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asTeacher(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });

  it('unauthenticated caller cannot submit', async () => {
    await assertFails(
      addWallSub(
        collection(asUnauth(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });
});

describe('activity_wall_sessions/submissions — classIds list gate', () => {
  const col = 'activity_wall_sessions';
  const LEGACY_SESSION = 'session-legacy';
  const validSub = () => ({
    id: 'sub-1',
    content: 'Hello world',
    submittedAt: Date.now(),
    status: 'approved' as const,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { email: ADMIN_EMAIL });
      await setDoc(doc(db, `${col}/${SESSION_A}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
      });
      await setDoc(doc(db, `${col}/${SESSION_B}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_B],
        status: 'active',
      });
      await setDoc(doc(db, `${col}/${LEGACY_SESSION}`), {
        teacherUid: TEACHER_UID,
        classId: CLASS_B,
        status: 'active',
      });
    });
  });

  it('a classId-only wall session is treated as untargeted (legacy gate removed)', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asStudentA(), `${col}/${LEGACY_SESSION}/submissions`),
        validSub()
      )
    );
  });

  it('a classId-only padlet wall lets another class read approved posts', async () => {
    const PADLET = 'session-legacy-padlet';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `${col}/${PADLET}`), {
        teacherUid: TEACHER_UID,
        classId: CLASS_B,
        layout: 'wall',
        status: 'active',
      });
      await setDoc(doc(db, `${col}/${PADLET}/submissions/sub-x`), {
        ...validSub(),
        id: 'sub-x',
        authorUid: 'someone-else',
      });
    });
    await assertSucceeds(
      getDocs(
        query(
          collection(asStudentA(), `${col}/${PADLET}/submissions`),
          where('status', '==', 'approved')
        )
      )
    );
  });

  it('student in class-A can submit to a classIds-list session-A', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asStudentA(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });

  it('student in class-A cannot submit to a classIds-list session-B (wrong class)', async () => {
    await assertFails(
      addWallSub(
        collection(asStudentA(), `${col}/${SESSION_B}/submissions`),
        validSub()
      )
    );
  });

  it('student with empty classIds cannot submit to a classIds-list session', async () => {
    await assertFails(
      addWallSub(
        collection(asStudentEmpty(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });

  it('anonymous PIN student can still submit to a classIds-list session', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asAnonStudent(), `${col}/${SESSION_A}/submissions`),
        validSub()
      )
    );
  });
});

describe('activity_wall_sessions/submissions — moderation status gate', () => {
  const col = 'activity_wall_sessions';
  const MODERATED_SESSION = 'session-moderated';
  const OPEN_SESSION = 'session-open';
  const subFor = (status: 'approved' | 'pending') => ({
    id: 'sub-1',
    content: 'Hello world',
    submittedAt: Date.now(),
    status,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `${col}/${MODERATED_SESSION}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
        moderationEnabled: true,
      });
      await setDoc(doc(db, `${col}/${OPEN_SESSION}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
        moderationEnabled: false,
      });
    });
  });

  it('cannot self-approve a submission when moderation is enabled', async () => {
    await assertFails(
      addWallSub(
        collection(asStudentA(), `${col}/${MODERATED_SESSION}/submissions`),
        subFor('approved')
      )
    );
  });

  it('can submit as pending when moderation is enabled', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asStudentA(), `${col}/${MODERATED_SESSION}/submissions`),
        subFor('pending')
      )
    );
  });

  it('auto-approves when moderation is disabled', async () => {
    await assertSucceeds(
      addWallSub(
        collection(asStudentA(), `${col}/${OPEN_SESSION}/submissions`),
        subFor('approved')
      )
    );
  });

  it('cannot submit as pending when moderation is disabled', async () => {
    await assertFails(
      addWallSub(
        collection(asStudentA(), `${col}/${OPEN_SESSION}/submissions`),
        subFor('pending')
      )
    );
  });
});

describe('activity_wall_sessions/submissions — field-injection whitelist', () => {
  const col = 'activity_wall_sessions';
  const OPEN_SESSION = `${TEACHER_UID}_field-test-session`;
  const validSub = {
    id: 'sub-1',
    activityId: 'activity-1',
    content: 'Hello world',
    submittedAt: Date.now(),
    status: 'approved',
  };

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `${col}/${OPEN_SESSION}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
        moderationEnabled: false,
      });
    });
  });

  it('rejects a create carrying an unwhitelisted extra field', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), `${col}/${OPEN_SESSION}/submissions/sub-1`), {
        ...validSub,
        junk: 'x'.repeat(50),
      })
    );
  });

  it('accepts a create with exactly the whitelisted fields', async () => {
    await assertSucceeds(
      setDoc(
        doc(asStudentA(), `${col}/${OPEN_SESSION}/submissions/sub-1`),
        validSub
      )
    );
  });

  it("rejects the teacher's update carrying an unwhitelisted extra field", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `${col}/${OPEN_SESSION}/submissions/sub-1`),
        validSub
      );
    });
    await assertFails(
      updateDoc(doc(asTeacher(), `${col}/${OPEN_SESSION}/submissions/sub-1`), {
        status: 'approved',
        junk: 'x'.repeat(50),
      })
    );
  });

  it("accepts the teacher's update touching only whitelisted fields", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `${col}/${OPEN_SESSION}/submissions/sub-1`),
        validSub
      );
    });
    await assertSucceeds(
      updateDoc(doc(asTeacher(), `${col}/${OPEN_SESSION}/submissions/sub-1`), {
        status: 'approved',
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), `${col}/${OPEN_SESSION}/submissions/sub-1`), {
        archiveStatus: 'failed',
      })
    );
  });

  it("accepts the teacher's update on a doc carrying every field the deleted archiveActivityWallPhoto callable left behind", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `${col}/${OPEN_SESSION}/submissions/sub-1`),
        {
          ...validSub,
          content: 'https://lh3.googleusercontent.com/d/abc123',
          archiveStatus: 'archived',
          driveFileId: 'abc123',
          archivedAt: 2000,
        }
      );
    });
    await assertSucceeds(
      updateDoc(doc(asTeacher(), `${col}/${OPEN_SESSION}/submissions/sub-1`), {
        status: 'approved',
      })
    );
  });
});

describe('mini_app_sessions/submissions — student-role gate', () => {
  const col = 'mini_app_sessions';
  const subPath = (session: string, uid: string) =>
    `${col}/${session}/submissions/${uid}`;
  const validSub = (uid: string) => ({
    submittedAt: 1000,
    studentUid: uid,
    payload: { score: 42, answers: [1, 2, 3] } as Record<string, unknown>,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `${col}/${SESSION_A}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
        submissionsEnabled: true,
      });
      await setDoc(doc(db, `${col}/${SESSION_B}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_B],
        status: 'active',
        submissionsEnabled: true,
      });
    });
  });

  it('student in class-A can submit to session-A under their own pseudonym', async () => {
    await assertSucceeds(
      setDoc(
        doc(asStudentA(), subPath(SESSION_A, STUDENT_A_UID)),
        validSub(STUDENT_A_UID)
      )
    );
  });

  it('student in class-A cannot submit to session-B (wrong class)', async () => {
    await assertFails(
      setDoc(
        doc(asStudentA(), subPath(SESSION_B, STUDENT_A_UID)),
        validSub(STUDENT_A_UID)
      )
    );
  });

  it('student with empty classIds cannot submit to any session', async () => {
    await assertFails(
      setDoc(
        doc(asStudentEmpty(), subPath(SESSION_A, STUDENT_EMPTY_UID)),
        validSub(STUDENT_EMPTY_UID)
      )
    );
  });

  it('anonymous PIN student can submit under their own auth uid', async () => {
    await assertSucceeds(
      setDoc(
        doc(asAnonStudent(), subPath(SESSION_A, ANON_UID)),
        validSub(ANON_UID)
      )
    );
  });

  it('anonymous PIN student cannot submit under a different uid', async () => {
    await assertFails(
      setDoc(
        doc(asAnonStudent(), subPath(SESSION_A, 'some-other-uid')),
        validSub('some-other-uid')
      )
    );
  });

  it('unauthenticated caller cannot submit', async () => {
    await assertFails(
      setDoc(doc(asUnauth(), subPath(SESSION_A, 'x')), validSub('x'))
    );
  });

  it('submission with extra keys is rejected', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), subPath(SESSION_A, STUDENT_A_UID)), {
        ...validSub(STUDENT_A_UID),
        sneaky: 'extra-field',
      })
    );
  });

  it('submission with non-map payload is rejected', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), subPath(SESSION_A, STUDENT_A_UID)), {
        submittedAt: 1000,
        studentUid: STUDENT_A_UID,
        payload: 'just-a-string',
      })
    );
  });

  it('submission with non-int submittedAt is rejected', async () => {
    await assertFails(
      setDoc(doc(asStudentA(), subPath(SESSION_A, STUDENT_A_UID)), {
        submittedAt: 'not-a-number',
        studentUid: STUDENT_A_UID,
        payload: { score: 1 },
      })
    );
  });

  it('submission to ended session is rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${col}/${SESSION_A}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'ended',
        submissionsEnabled: true,
      });
    });
    await assertFails(
      setDoc(
        doc(asStudentA(), subPath(SESSION_A, STUDENT_A_UID)),
        validSub(STUDENT_A_UID)
      )
    );
  });

  it('student can read own submission; cannot read another student uid', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), subPath(SESSION_A, STUDENT_A_UID)),
        validSub(STUDENT_A_UID)
      );
      await setDoc(
        doc(ctx.firestore(), subPath(SESSION_A, 'other-uid')),
        validSub('other-uid')
      );
    });
    await assertSucceeds(
      getDoc(doc(asStudentA(), subPath(SESSION_A, STUDENT_A_UID)))
    );
    await assertFails(
      getDoc(doc(asStudentA(), subPath(SESSION_A, 'other-uid')))
    );
  });

  it('teacher can read any submission on their session', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), subPath(SESSION_A, 'anyone')),
        validSub('anyone')
      );
    });
    await assertSucceeds(
      getDoc(doc(asTeacher(), subPath(SESSION_A, 'anyone')))
    );
  });
});

describe('quiz_sessions — end-to-end lifecycle', () => {
  const SESSION_ID = 'lifecycle-session';
  const JOIN_CODE = 'TESTCD';
  const STUDENT_B_UID = 'student-b-uid';

  const asStudentB = () =>
    testEnv
      .authenticatedContext(STUDENT_B_UID, {
        studentRole: true,
        classIds: [CLASS_B],
      })
      .firestore();

  const baseSessionShape = {
    id: SESSION_ID,
    assignmentId: SESSION_ID,
    teacherUid: TEACHER_UID,
    classIds: [CLASS_A],
    classId: CLASS_A,
    code: JOIN_CODE,
    sessionMode: 'teacher',
    currentQuestionIndex: -1,
    startedAt: null,
    endedAt: null,
    totalQuestions: 2,
    publicQuestions: [],
  };

  const baseStudentResp = (uid: string, pin: string) => ({
    studentUid: uid,
    pin,
    joinedAt: 1000,
    score: null,
    answers: [] as unknown[],
    status: 'joined',
    tabSwitchWarnings: 0,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  it('teacher claim → create → get → resume → advance — no permission-denied', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      seedDistrictStaff(ctx.firestore(), ['teacher@school.edu'])
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `quiz_join_codes/${JOIN_CODE}`))
    );

    const db = asTeacher();
    const batch = writeBatch(db);
    batch.set(doc(db, `quiz_join_codes/${JOIN_CODE}`), {
      teacherUid: TEACHER_UID,
      createdAt: 1000,
    });
    batch.set(doc(db, `quiz_sessions/${SESSION_ID}`), {
      ...baseSessionShape,
      status: 'paused',
    });
    await assertSucceeds(batch.commit());

    await assertSucceeds(
      getDoc(doc(asTeacher(), `quiz_sessions/${SESSION_ID}`))
    );

    await assertSucceeds(
      setDoc(
        doc(asTeacher(), `quiz_sessions/${SESSION_ID}`),
        { status: 'waiting' },
        { merge: true }
      )
    );

    await assertSucceeds(
      setDoc(
        doc(asTeacher(), `quiz_sessions/${SESSION_ID}`),
        { status: 'active', currentQuestionIndex: 0, startedAt: 1000 },
        { merge: true }
      )
    );
  });

  it('studentRole in-class: discovery → get → create response → submit answers', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `quiz_sessions/${SESSION_ID}`), {
        ...baseSessionShape,
        status: 'active',
      });
    });

    await assertSucceeds(
      getDocs(
        query(
          collection(asStudentA(), 'quiz_sessions'),
          where('classId', 'in', [CLASS_A])
        )
      )
    );

    await assertSucceeds(
      getDoc(doc(asStudentA(), `quiz_sessions/${SESSION_ID}`))
    );

    const respPath = `quiz_sessions/${SESSION_ID}/responses/${STUDENT_A_UID}`;
    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath), baseStudentResp(STUDENT_A_UID, ''))
    );

    await assertSucceeds(
      setDoc(doc(asStudentA(), respPath), {
        ...baseStudentResp(STUDENT_A_UID, ''),
        answers: [{ questionId: 'q1', answer: 'A' }],
        status: 'in-progress',
        submittedAt: Date.now(),
      })
    );
  });

  it('studentRole out-of-class: can read session metadata but cannot submit', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `quiz_sessions/${SESSION_ID}`), {
        ...baseSessionShape,
        status: 'active',
      });
    });

    await assertSucceeds(
      getDoc(doc(asStudentB(), `quiz_sessions/${SESSION_ID}`))
    );

    const respPath = `quiz_sessions/${SESSION_ID}/responses/${STUDENT_B_UID}`;
    await assertFails(
      setDoc(
        doc(asStudentB(), respPath),
        baseStudentResp(STUDENT_B_UID, '5555')
      )
    );

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), respPath),
        baseStudentResp(STUDENT_B_UID, '5555')
      );
    });
    await assertFails(
      setDoc(doc(asStudentB(), respPath), {
        ...baseStudentResp(STUDENT_B_UID, '5555'),
        answers: [{ questionId: 'q1', answer: 'A' }],
        status: 'in-progress',
        submittedAt: 2000,
      })
    );
  });

  it('studentRole cannot read another student response', async () => {
    const otherUid = 'student-other-uid';
    const otherRespPath = `quiz_sessions/${SESSION_ID}/responses/${otherUid}`;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `quiz_sessions/${SESSION_ID}`), {
        ...baseSessionShape,
        status: 'active',
      });
      await setDoc(
        doc(ctx.firestore(), otherRespPath),
        baseStudentResp(otherUid, '7777')
      );
    });

    await assertFails(getDoc(doc(asStudentA(), otherRespPath)));
  });

  it('teacher reads all responses (list) and finalizes a score', async () => {
    const respPath = `quiz_sessions/${SESSION_ID}/responses/${STUDENT_A_UID}`;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `quiz_sessions/${SESSION_ID}`), {
        ...baseSessionShape,
        status: 'ended',
      });
      await setDoc(doc(ctx.firestore(), respPath), {
        ...baseStudentResp(STUDENT_A_UID, '1234'),
        answers: [{ questionId: 'q1', answer: 'A' }],
        status: 'in-progress',
        submittedAt: 2000,
      });
    });

    await assertSucceeds(
      getDocs(collection(asTeacher(), `quiz_sessions/${SESSION_ID}/responses`))
    );

    await assertSucceeds(
      setDoc(doc(asTeacher(), respPath), { score: 85 }, { merge: true })
    );
  });
});

describe('PR #1391 regression — teacher create + single-doc read on all session collections', () => {
  const SESSION_ID = 'pr1391-regression';

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled((ctx) =>
      seedDistrictStaff(ctx.firestore(), ['teacher@school.edu'])
    );
  });

  it('quiz_sessions: teacher create → single-doc get succeeds', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), `quiz_sessions/${SESSION_ID}`), {
        teacherUid: TEACHER_UID,
        classId: CLASS_A,
        status: 'paused',
      })
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `quiz_sessions/${SESSION_ID}`))
    );
  });

  it('video_activity_sessions: teacher create → single-doc get succeeds', async () => {
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), `video_activity_sessions/${SESSION_ID}`),
        vaFields(SESSION_ID, CLASS_A)
      )
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `video_activity_sessions/${SESSION_ID}`))
    );
  });

  it('guided_learning_sessions: teacher create → single-doc get succeeds', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), `guided_learning_sessions/${SESSION_ID}`), {
        teacherUid: TEACHER_UID,
        classId: CLASS_A,
        status: 'active',
      })
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `guided_learning_sessions/${SESSION_ID}`))
    );
  });

  it('mini_app_sessions: teacher create → single-doc get succeeds', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), `mini_app_sessions/${SESSION_ID}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
        assignmentName: 'Mini',
        submissionsEnabled: true,
      })
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `mini_app_sessions/${SESSION_ID}`))
    );
  });

  it('activity_wall_sessions: teacher create → single-doc get succeeds', async () => {
    const awSessionId = `${TEACHER_UID}_activity-x`;
    await assertSucceeds(
      setDoc(doc(asTeacher(), `activity_wall_sessions/${awSessionId}`), {
        teacherUid: TEACHER_UID,
        classIds: [CLASS_A],
        status: 'active',
      })
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `activity_wall_sessions/${awSessionId}`))
    );
  });
});
