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
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-sub-monitor-test';
const TEACHER_UID = 'teacher-uid-1';
const SUB_UID = 'sub-uid-1';
const OTHER_SUB_UID = 'sub-uid-2';
const STUDENT_UID = 'student-uid-1';

const LAUNCHED = 'session-sub-launched';
const EXPIRED = 'session-share-expired';
const TEACHERS_OWN = 'session-teacher-own';

const PAST = 1_000_000_000_000;
const FUTURE = 4_000_000_000_000;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asSub = (uid: string = SUB_UID) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@orono.k12.mn.us',
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

function monitorFields(sessionId: string): Record<string, unknown> {
  if (sessionId === LAUNCHED) {
    return {
      subMonitorUids: [SUB_UID],
      subMonitorUntil: FUTURE,
      launchedBy: {
        uid: SUB_UID,
        email: 'sub-uid-1@orono.k12.mn.us',
        shareId: 'share-1',
      },
    };
  }
  if (sessionId === EXPIRED) {
    return { subMonitorUids: [SUB_UID], subMonitorUntil: PAST };
  }
  return {};
}

const SESSIONS = [LAUNCHED, EXPIRED, TEACHERS_OWN];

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

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await seedDistrictStaff(db, ['teacher@orono.k12.mn.us']);
    await setDoc(doc(db, 'shared_collections/share-1'), {
      hostUid: TEACHER_UID,
      intendedMode: 'substitute',
      expiresAt: FUTURE,
      subEmails: ['sub-uid-1@orono.k12.mn.us'],
    });
    await setDoc(doc(db, 'admin_settings/sub_launch_as_teacher'), {
      enabled: true,
    });
    for (const id of SESSIONS) {
      const base = {
        id,
        teacherUid: TEACHER_UID,
        status: 'active',
        classIds: [],
        createdAt: PAST,
        ...monitorFields(id),
      };

      await setDoc(doc(db, `quiz_sessions/${id}`), { ...base, quizId: 'q1' });
      await setDoc(doc(db, `quiz_sessions/${id}/responses/${STUDENT_UID}`), {
        studentUid: STUDENT_UID,
        score: 3,
      });

      await setDoc(doc(db, `video_activity_sessions/${id}`), {
        ...base,
        activityId: 'va1',
      });
      await setDoc(
        doc(db, `video_activity_sessions/${id}/responses/${STUDENT_UID}`),
        { studentUid: STUDENT_UID, score: 3 }
      );
      await setDoc(doc(db, `video_activity_sessions/${id}/key/answers`), {
        questions: [{ id: 'v1', correctAnswer: 'Light' }],
      });

      await setDoc(doc(db, `guided_learning_sessions/${id}`), {
        ...base,
        setId: 'gl1',
      });
      await setDoc(
        doc(db, `guided_learning_sessions/${id}/responses/${STUDENT_UID}`),
        { studentAnonymousId: STUDENT_UID, sessionId: id, score: 3 }
      );
      await setDoc(
        doc(db, `guided_learning_sessions/${id}/progress/${STUDENT_UID}`),
        { stepIndex: 2 }
      );

      await setDoc(doc(db, `flashcard_sessions/${id}`), {
        ...base,
        setId: 'fc1',
        kind: 'check',
        cards: [{ term: 'a', definition: 'b' }],
      });
      await setDoc(
        doc(db, `flashcard_sessions/${id}/progress/${STUDENT_UID}`),
        { classId: 'class-A', round: 1 }
      );
    }
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

const READS: {
  kind: string;
  read: (db: ReturnType<typeof asSub>, sessionId: string) => Promise<unknown>;
}[] = [
  {
    kind: 'quiz responses',
    read: (db, id) =>
      getDoc(doc(db, `quiz_sessions/${id}/responses/${STUDENT_UID}`)),
  },
  {
    kind: 'video activity responses',
    read: (db, id) =>
      getDoc(doc(db, `video_activity_sessions/${id}/responses/${STUDENT_UID}`)),
  },
  {
    kind: 'video activity answer key',
    read: (db, id) =>
      getDoc(doc(db, `video_activity_sessions/${id}/key/answers`)),
  },
  {
    kind: 'guided learning responses',
    read: (db, id) =>
      getDoc(
        doc(db, `guided_learning_sessions/${id}/responses/${STUDENT_UID}`)
      ),
  },
  {
    kind: 'guided learning progress',
    read: (db, id) =>
      getDoc(doc(db, `guided_learning_sessions/${id}/progress/${STUDENT_UID}`)),
  },
  {
    kind: 'guided learning progress list',
    read: (db, id) =>
      getDocs(collection(db, `guided_learning_sessions/${id}/progress`)),
  },
  {
    kind: 'flashcard session',
    read: (db, id) => getDoc(doc(db, `flashcard_sessions/${id}`)),
  },
  {
    kind: 'flashcard progress',
    read: (db, id) =>
      getDoc(doc(db, `flashcard_sessions/${id}/progress/${STUDENT_UID}`)),
  },
  {
    kind: 'flashcard progress list',
    read: (db, id) =>
      getDocs(collection(db, `flashcard_sessions/${id}/progress`)),
  },
];

describe('admin_settings/sub_launch_as_teacher', () => {
  it('is readable by a signed-in caller and writable only by a super admin', async () => {
    const ref = (db: ReturnType<typeof asSub>) =>
      doc(db, 'admin_settings/sub_launch_as_teacher');
    await assertSucceeds(getDoc(ref(asSub())));
    await assertFails(setDoc(ref(asSub()), { enabled: true }));
  });
});

describe('the monitor stamp is not a client’s to write', () => {
  const OWNED = [
    'quiz_sessions',
    'video_activity_sessions',
    'guided_learning_sessions',
    'flashcard_sessions',
  ];

  for (const collectionName of OWNED) {
    describe(collectionName, () => {
      it('refuses a teacher granting a third party a read of their session', async () => {
        const db = asTeacher();
        await assertFails(
          updateDoc(doc(db, `${collectionName}/${TEACHERS_OWN}`), {
            subMonitorUids: ['someone-else'],
            subMonitorUntil: FUTURE,
          })
        );
      });

      it('refuses a teacher extending a stamp the callable wrote', async () => {
        const db = asTeacher();
        await assertFails(
          updateDoc(doc(db, `${collectionName}/${LAUNCHED}`), {
            subMonitorUntil: FUTURE + 86_400_000,
          })
        );
      });

      it('refuses a create that carries the stamp', async () => {
        const db = asTeacher();
        await assertFails(
          setDoc(doc(db, `${collectionName}/forged-${collectionName}`), {
            id: `forged-${collectionName}`,
            teacherUid: TEACHER_UID,
            status: 'active',
            kind: 'check',
            cards: [{ term: 'a', definition: 'b' }],
            classIds: [],
            subMonitorUids: [SUB_UID],
            subMonitorUntil: FUTURE,
          })
        );
      });

      it('still lets the teacher change the rest of the session', async () => {
        const db = asTeacher();
        await assertSucceeds(
          updateDoc(doc(db, `${collectionName}/${LAUNCHED}`), {
            status:
              collectionName === 'flashcard_sessions' ||
              collectionName === 'video_activity_sessions'
                ? 'ended'
                : 'paused',
          })
        );
      });
    });
  }
});

describe('isSubMonitor read branch', () => {
  for (const { kind, read } of READS) {
    describe(kind, () => {
      it('lets the sub who launched the run read it', async () => {
        await assertSucceeds(read(asSub(), LAUNCHED));
      });

      it('denies the same sub once the share has expired', async () => {
        await assertFails(read(asSub(), EXPIRED));
      });

      it('denies another sub named on the same share', async () => {
        await assertFails(read(asSub(OTHER_SUB_UID), LAUNCHED));
      });

      it('denies any sub on a run the teacher started themselves', async () => {
        await assertFails(read(asSub(), TEACHERS_OWN));
      });

      it('leaves the teacher’s own read working', async () => {
        await assertSucceeds(read(asTeacher(), TEACHERS_OWN));
      });
    });
  }
});
