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
  updateDoc,
  doc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-response-protection-test';
const SESSION_ID = 'session-protection';
const TEACHER_UID = 'teacher-uid-protection';
const ANON_UID = 'anon-protection-uid';
const STUDENT_UID = 'student-protection-uid';
const CLASS_ID = 'class-protection';

const PIN_KEY = 'pin-period_1-01';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAnonStudent = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      email: '',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: 'student@school.edu',
      studentRole: true,
      classIds: [CLASS_ID],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

beforeAll(async () => {
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const [hostPart, portPart] = emulatorHost ? emulatorHost.split(':') : [];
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
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `quiz_sessions/${SESSION_ID}`), {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'PROTECT',
      classId: CLASS_ID,
      classIds: [CLASS_ID],
    });
  });
});

const baseAnonCreate = () => ({
  studentUid: ANON_UID,
  pin: '01',
  classPeriod: 'period_1',
  joinedAt: 1000,
  score: null,
  answers: [],
  status: 'joined' as const,
  completedAttempts: 0,
  preSyncVersion: 0,
  tabSwitchWarnings: 0,
});

describe('quiz response CREATE — cron/teacher-only field forgery', () => {
  it('control: minimal valid CREATE succeeds (without lastWriteAt)', async () => {
    await assertSucceeds(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        baseAnonCreate()
      )
    );
  });

  it('CREATE with autoSubmitted: true is REJECTED', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { ...baseAnonCreate(), autoSubmitted: true }
      )
    );
  });

  it('CREATE with unlocked: true is REJECTED', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { ...baseAnonCreate(), unlocked: true }
      )
    );
  });

  it('CREATE with unlockedAt timestamp is REJECTED', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { ...baseAnonCreate(), unlockedAt: 1000 }
      )
    );
  });

  it('CREATE with forged grading payload is REJECTED', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        {
          ...baseAnonCreate(),
          grading: { q1: { pointsAwarded: 999, gradedBy: 'student' } },
        }
      )
    );
  });
});

describe('quiz response CREATE — lastWriteAt server-stamp enforcement', () => {
  it('CREATE with lastWriteAt: serverTimestamp() SUCCEEDS', async () => {
    await assertSucceeds(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { ...baseAnonCreate(), lastWriteAt: serverTimestamp() }
      )
    );
  });

  it('CREATE with lastWriteAt as a client Timestamp is REJECTED', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        {
          ...baseAnonCreate(),
          lastWriteAt: Timestamp.fromMillis(Date.now() + 1000 * 60 * 60 * 24),
        }
      )
    );
  });

  it('CREATE with lastWriteAt: Date.now() (number) is REJECTED', async () => {
    await assertFails(
      setDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { ...baseAnonCreate(), lastWriteAt: Date.now() }
      )
    );
  });
});

describe('quiz response UPDATE — lastWriteAt server-stamp enforcement', () => {
  async function seedResponse(
    opts: { studentUid?: string; key?: string } = {}
  ) {
    const key = opts.key ?? PIN_KEY;
    const studentUid = opts.studentUid ?? ANON_UID;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `quiz_sessions/${SESSION_ID}/responses/${key}`), {
        studentUid,
        pin: '01',
        classPeriod: 'period_1',
        classId: CLASS_ID,
        classIds: [CLASS_ID],
        joinedAt: 1000,
        score: null,
        answers: [],
        status: 'in-progress',
        completedAttempts: 0,
        preSyncVersion: 0,
        tabSwitchWarnings: 0,
        lastWriteAt: Timestamp.fromMillis(1000),
      });
    });
  }

  it('UPDATE touching lastWriteAt with serverTimestamp() SUCCEEDS', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        {
          status: 'in-progress',
          answers: [{ questionId: 'q1', status: 'submitted' }],
          lastWriteAt: serverTimestamp(),
        }
      )
    );
  });

  it('UPDATE with lastWriteAt: Date.now() (number) is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        {
          status: 'in-progress',
          answers: [{ questionId: 'q1', status: 'submitted' }],
          lastWriteAt: Date.now(),
        }
      )
    );
  });

  it('UPDATE with lastWriteAt as a forged future Timestamp is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        {
          status: 'in-progress',
          answers: [{ questionId: 'q1', status: 'submitted' }],
          lastWriteAt: Timestamp.fromMillis(Date.now() + 1000 * 60 * 60 * 24),
        }
      )
    );
  });

  it('UPDATE that does NOT touch lastWriteAt SUCCEEDS without supplying it', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { tabSwitchWarnings: 1 }
      )
    );
  });
});

describe('quiz response UPDATE — teacher refreshes lastWriteAt on student-owned response', () => {
  const asTeacher = () =>
    testEnv
      .authenticatedContext(TEACHER_UID, {
        email: 'teacher@school.edu',
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

  async function seedStudentResponse() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`),
        {
          studentUid: ANON_UID,
          pin: '01',
          classPeriod: 'period_1',
          classId: CLASS_ID,
          classIds: [CLASS_ID],
          joinedAt: 1000,
          score: null,
          answers: [],
          status: 'in-progress',
          completedAttempts: 0,
          preSyncVersion: 0,
          tabSwitchWarnings: 0,
          lastWriteAt: Timestamp.fromMillis(1000),
        }
      );
    });
  }

  it('teacher UPDATE of lastWriteAt: serverTimestamp() on a student-owned response SUCCEEDS', async () => {
    await seedStudentResponse();
    await assertSucceeds(
      updateDoc(
        doc(asTeacher(), `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`),
        { lastWriteAt: serverTimestamp() }
      )
    );
  });
});

describe('quiz response UPDATE — handRaisedAt raise-hand field', () => {
  const asTeacher = () =>
    testEnv
      .authenticatedContext(TEACHER_UID, {
        email: 'teacher@school.edu',
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

  async function seedResponse(handRaisedAt: unknown = null) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`),
        {
          studentUid: ANON_UID,
          pin: '01',
          classPeriod: 'period_1',
          classId: CLASS_ID,
          classIds: [CLASS_ID],
          joinedAt: 1000,
          score: null,
          answers: [],
          status: 'in-progress',
          completedAttempts: 0,
          preSyncVersion: 0,
          tabSwitchWarnings: 0,
          lastWriteAt: Timestamp.fromMillis(1000),
          handRaisedAt,
        }
      );
    });
  }

  it('student raise with serverTimestamp() SUCCEEDS', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { handRaisedAt: serverTimestamp() }
      )
    );
  });

  it('student raise with a client Timestamp is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { handRaisedAt: Timestamp.fromMillis(Date.now() - 60_000) }
      )
    );
  });

  it('student lowering their own hand (null) SUCCEEDS', async () => {
    await seedResponse(Timestamp.fromMillis(1000));
    await assertSucceeds(
      updateDoc(
        doc(
          asAnonStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`
        ),
        { handRaisedAt: null }
      )
    );
  });

  it('teacher clearing a student hand (null) SUCCEEDS', async () => {
    await seedResponse(Timestamp.fromMillis(1000));
    await assertSucceeds(
      updateDoc(
        doc(asTeacher(), `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`),
        { handRaisedAt: null }
      )
    );
  });
});

describe('quiz response UPDATE — stimulus telemetry size cap', () => {
  async function seedResponse() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`),
        {
          studentUid: ANON_UID,
          pin: '01',
          classPeriod: 'period_1',
          classId: CLASS_ID,
          classIds: [CLASS_ID],
          joinedAt: 1000,
          score: null,
          answers: [],
          status: 'in-progress',
          completedAttempts: 0,
          preSyncVersion: 0,
          tabSwitchWarnings: 0,
          lastWriteAt: Timestamp.fromMillis(1000),
        }
      );
    });
  }

  const junkMap = (size: number) =>
    Object.fromEntries(
      Array.from({ length: size }, (_, i) => [`a0:stim-${i}`, 1])
    );

  const studentResponse = () =>
    doc(asAnonStudent(), `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`);

  it('a realistic play-counter write SUCCEEDS', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(studentResponse(), { stimulusPlays: { 'a0:stim-1': 1 } })
    );
  });

  it('stimulusPlays at exactly the 200-key cap SUCCEEDS', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(studentResponse(), { stimulusPlays: junkMap(200) })
    );
  });

  it('stimulusPlays over the 200-key cap is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(studentResponse(), { stimulusPlays: junkMap(201) })
    );
  });

  it('stimulusErrors over the 100-key cap is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(studentResponse(), { stimulusErrors: junkMap(101) })
    );
  });

  it('a non-map stimulusPlays is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(studentResponse(), { stimulusPlays: 'not-a-map' })
    );
  });
});

describe('quiz response UPDATE — recordingNoticeAckedAt type check', () => {
  async function seedResponse() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`),
        {
          studentUid: ANON_UID,
          pin: '01',
          classPeriod: 'period_1',
          classId: CLASS_ID,
          classIds: [CLASS_ID],
          joinedAt: 1000,
          score: null,
          answers: [],
          status: 'in-progress',
          completedAttempts: 0,
          preSyncVersion: 0,
          tabSwitchWarnings: 0,
          lastWriteAt: Timestamp.fromMillis(1000),
        }
      );
    });
  }

  const studentResponse = () =>
    doc(asAnonStudent(), `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`);

  it('a realistic Date.now() recordingNoticeAckedAt write SUCCEEDS', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(studentResponse(), { recordingNoticeAckedAt: Date.now() })
    );
  });

  it('a non-numeric recordingNoticeAckedAt is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(studentResponse(), {
        recordingNoticeAckedAt: 'not-a-timestamp',
      })
    );
  });

  it('an oversized junk map recordingNoticeAckedAt is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(studentResponse(), {
        recordingNoticeAckedAt: { junk: 'x'.repeat(500000) },
      })
    );
  });

  it('a zero or negative recordingNoticeAckedAt sentinel is REJECTED', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(studentResponse(), { recordingNoticeAckedAt: 0 })
    );
    await assertFails(
      updateDoc(studentResponse(), { recordingNoticeAckedAt: -1 })
    );
  });
});

describe('quiz response UPDATE — unlocked self-elevation', () => {
  async function seedSsoResponse() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`),
        {
          studentUid: STUDENT_UID,
          classPeriod: 'period_1',
          classId: CLASS_ID,
          classIds: [CLASS_ID],
          joinedAt: 1000,
          score: null,
          answers: [],
          status: 'completed',
          completedAttempts: 1,
          preSyncVersion: 0,
          tabSwitchWarnings: 0,
        }
      );
    });
  }

  it('UPDATE setting unlocked: true is REJECTED', async () => {
    await seedSsoResponse();
    await assertFails(
      updateDoc(
        doc(
          asStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`
        ),
        { unlocked: true }
      )
    );
  });

  it('UPDATE setting unlocked: false SUCCEEDS (positive control)', async () => {
    await seedSsoResponse();
    await assertSucceeds(
      updateDoc(
        doc(
          asStudent(),
          `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`
        ),
        { unlocked: false }
      )
    );
  });
});
