// Firestore security-rules tests for the Next Up widget's student-submitted
// queue-join requests (nextup_sessions/{sessionId}/entries/{entryId}).
//
// Contract under test:
//   - entries/{entryId}: any authed (incl. anonymous) user may create ONLY
//     while the parent session exists and is active, with exactly
//     {name, joinedAt}: name a non-empty string capped at 100 chars,
//     joinedAt an int. Read/delete stay teacher(path-prefix)/admin-only.
//
// Requires a running Firestore emulator. Invoke via: pnpm run test:rules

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
  doc,
  collection,
  getDoc,
  getDocs,
  query,
  where,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';

import { STUDENT_GOOGLE_EMAIL, seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-nextup-entries-test';
const TEACHER_UID = 'teacher-nextup';
const WIDGET_ID = 'widget-1';
const ACTIVE_SESSION_ID = `${TEACHER_UID}_${WIDGET_ID}`;
const INACTIVE_SESSION_ID = `${TEACHER_UID}_inactive`;
const STUDENT_UID = 'student-anon';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAnonStudent = (uid = STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      email: '',
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const TEACHER_EMAIL = 'teacher@orono.k12.mn.us';
const OTHER_TEACHER_EMAIL = 'other@orono.k12.mn.us';
const asGoogle = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = () => asGoogle(TEACHER_UID, TEACHER_EMAIL);
const asOtherTeacher = () => asGoogle('teacher-other', OTHER_TEACHER_EMAIL);
// A student's own district Google account: verified, no studentRole claim, no staff member doc (4xQ7U).
const asStudentGoogle = (uid = 'kid-google') =>
  asGoogle(uid, STUDENT_GOOGLE_EMAIL);

const asUnauthed = () => testEnv.unauthenticatedContext().firestore();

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
    await seedDistrictStaff(db, [TEACHER_EMAIL, OTHER_TEACHER_EMAIL]);
    await setDoc(doc(db, `nextup_sessions/${ACTIVE_SESSION_ID}`), {
      isActive: true,
      createdAt: 1000,
    });
    await setDoc(doc(db, `nextup_sessions/${INACTIVE_SESSION_ID}`), {
      isActive: false,
      createdAt: 1000,
    });
  });
});

const entriesRef = (
  db: ReturnType<typeof asAnonStudent>,
  sessionId = ACTIVE_SESSION_ID
) => collection(db, `nextup_sessions/${sessionId}/entries`);
// One entry per caller, keyed by uid (9A9X).
const myEntry = (
  db: ReturnType<typeof asAnonStudent>,
  uid: string,
  sessionId = ACTIVE_SESSION_ID
) => doc(db, `nextup_sessions/${sessionId}/entries/${uid}`);

describe('nextup entries — create', () => {
  it('control: an anon student joins the queue with a valid payload', async () => {
    await assertSucceeds(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 2000,
      })
    );
  });

  it('rejects a missing joinedAt (would be invisible to the teacher listener query)', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), { name: 'Alex' })
    );
  });

  it('rejects a non-int joinedAt', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 'not-a-number',
      })
    );
  });

  it('rejects a non-string name', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 123,
        joinedAt: 2000,
      })
    );
  });

  it('rejects an empty name', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: '',
        joinedAt: 2000,
      })
    );
  });

  it('rejects a name over 100 characters (Drive-export size cap)', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'x'.repeat(101),
        joinedAt: 2000,
      })
    );
  });

  it('allows a name at exactly the 100-character cap', async () => {
    await assertSucceeds(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'x'.repeat(100),
        joinedAt: 2000,
      })
    );
  });

  it('rejects extra fields beyond name/joinedAt', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 2000,
        teacherUid: TEACHER_UID,
      })
    );
  });

  it('rejects a join against an inactive session', async () => {
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID, INACTIVE_SESSION_ID), {
        name: 'Alex',
        joinedAt: 2000,
      })
    );
  });

  it('rejects a join against a non-existent session', async () => {
    await assertFails(
      setDoc(
        myEntry(asAnonStudent(), STUDENT_UID, `${TEACHER_UID}_does-not-exist`),
        {
          name: 'Alex',
          joinedAt: 2000,
        }
      )
    );
  });

  it('an unauthenticated caller cannot join the queue', async () => {
    await assertFails(
      setDoc(myEntry(asUnauthed(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 2000,
      })
    );
  });

  it('a non-anonymous teacher can still submit a valid entry (create has no role gate)', async () => {
    await assertSucceeds(
      setDoc(myEntry(asTeacher(), TEACHER_UID), { name: 'Sam', joinedAt: 2000 })
    );
  });
});

// Start, End and the midnight close are teacher-only transitions on the session doc.
describe('nextup session doc — reads and teacher-only transitions', () => {
  const sessionDoc = (db: ReturnType<typeof asAnonStudent>) =>
    doc(db, `nextup_sessions/${ACTIVE_SESSION_ID}`);

  it('a signed-in student can read the session to see if it is open', async () => {
    await assertSucceeds(getDoc(sessionDoc(asAnonStudent())));
  });

  it('an unauthenticated caller cannot read the session', async () => {
    await assertFails(getDoc(sessionDoc(asUnauthed())));
  });

  it('the owning teacher can start a session', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), `nextup_sessions/${TEACHER_UID}_widget-2`), {
        isActive: true,
        createdAt: 2000,
      })
    );
  });

  it('the owning teacher can close the session (End or the midnight close)', async () => {
    await assertSucceeds(
      updateDoc(sessionDoc(asTeacher()), { isActive: false })
    );
  });

  it('a student cannot close the session', async () => {
    await assertFails(
      updateDoc(sessionDoc(asAnonStudent()), { isActive: false })
    );
  });

  it('a student cannot reopen a closed session', async () => {
    await assertFails(
      updateDoc(
        doc(asAnonStudent(), `nextup_sessions/${INACTIVE_SESSION_ID}`),
        {
          isActive: true,
        }
      )
    );
  });

  it('another teacher cannot close or reopen the session', async () => {
    await assertFails(
      updateDoc(sessionDoc(asOtherTeacher()), { isActive: false })
    );
    await assertFails(
      updateDoc(
        doc(asOtherTeacher(), `nextup_sessions/${INACTIVE_SESSION_ID}`),
        { isActive: true }
      )
    );
  });

  it('a student cannot start a session under a teacher’s id', async () => {
    await assertFails(
      setDoc(doc(asAnonStudent(), `nextup_sessions/${TEACHER_UID}_widget-3`), {
        isActive: true,
        createdAt: 2000,
      })
    );
  });

  it('once closed, students can no longer join', async () => {
    await assertSucceeds(
      updateDoc(sessionDoc(asTeacher()), { isActive: false })
    );
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 3000,
      })
    );
  });
});

describe('nextup entries — reads and deletes', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `nextup_sessions/${ACTIVE_SESSION_ID}/entries/e1`),
        { name: 'Alex', joinedAt: 2000 }
      );
    });
  });

  const entryDoc = (db: ReturnType<typeof asAnonStudent>) =>
    doc(db, `nextup_sessions/${ACTIVE_SESSION_ID}/entries/e1`);

  it('the owning teacher can list and delete joins', async () => {
    await assertSucceeds(getDocs(entriesRef(asTeacher())));
    await assertSucceeds(deleteDoc(entryDoc(asTeacher())));
  });

  it('a student cannot read other students’ joins', async () => {
    await assertFails(getDocs(entriesRef(asAnonStudent())));
    await assertFails(getDoc(entryDoc(asAnonStudent())));
  });

  it('a student cannot delete a join', async () => {
    await assertFails(deleteDoc(entryDoc(asAnonStudent())));
  });

  it('another teacher cannot read or delete the joins', async () => {
    await assertFails(getDocs(entriesRef(asOtherTeacher())));
    await assertFails(deleteDoc(entryDoc(asOtherTeacher())));
  });
});

// The session id is the join link's secret (9A9X).
describe('nextup sessions — listing, writers and one entry per caller', () => {
  const asStudentRole = () =>
    testEnv
      .authenticatedContext('sso-kid', {
        studentRole: true,
        classIds: ['class-1'],
        firebase: { sign_in_provider: 'custom' },
      })
      .firestore();

  it('refuses a collection query to anonymous and student callers, with or without filters', async () => {
    for (const db of [asAnonStudent(), asStudentRole(), asOtherTeacher()]) {
      await assertFails(getDocs(collection(db, 'nextup_sessions')));
      await assertFails(
        getDocs(
          query(
            collection(db, 'nextup_sessions'),
            where('isActive', '==', true)
          )
        )
      );
    }
    await assertSucceeds(
      getDoc(doc(asAnonStudent(), `nextup_sessions/${ACTIVE_SESSION_ID}`))
    );
  });

  it('lets only the teacher write the session, with the expected fields', async () => {
    const mine = (db: ReturnType<typeof asTeacher>, uid: string) =>
      doc(db, `nextup_sessions/${uid}_widget-2`);
    // The shape settingsFields.tsx writes when a teacher starts a queue.
    const session = {
      id: 'widget-2',
      teacherUid: TEACHER_UID,
      sessionName: 'Period 1',
      activeDriveFileId: 'f1',
      isActive: true,
      createdAt: 1,
      lastUpdated: 1,
      boardId: 'board-1',
    };
    await assertSucceeds(setDoc(mine(asTeacher(), TEACHER_UID), session));
    await assertSucceeds(
      updateDoc(mine(asTeacher(), TEACHER_UID), {
        drainLease: { clientId: 't1', seq: 1 },
      })
    );
    await assertSucceeds(
      updateDoc(mine(asTeacher(), TEACHER_UID), { isActive: false })
    );
    await assertSucceeds(getDoc(mine(asTeacher(), TEACHER_UID)));
    await assertFails(
      setDoc(mine(asTeacher(), TEACHER_UID), { ...session, extra: 'x' })
    );
    await assertFails(
      setDoc(mine(asAnonStudent(), STUDENT_UID), {
        ...session,
        teacherUid: STUDENT_UID,
      })
    );
    await assertFails(
      setDoc(mine(asStudentRole(), 'sso-kid'), {
        ...session,
        teacherUid: 'sso-kid',
      })
    );
  });

  it('keeps one entry per caller at their own uid', async () => {
    await assertFails(
      setDoc(doc(entriesRef(asAnonStudent()), 'random-id'), {
        name: 'Alex',
        joinedAt: 2000,
      })
    );
    await assertSucceeds(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 2000,
      })
    );
    // "Join again with a different name" rewrites the caller's own entry.
    await assertSucceeds(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex again',
        joinedAt: 2001,
      })
    );
    await assertFails(
      setDoc(myEntry(asStudentRole(), STUDENT_UID), {
        name: 'Not Alex',
        joinedAt: 2002,
      })
    );
    await assertFails(
      setDoc(myEntry(asAnonStudent(), STUDENT_UID), {
        name: 'Alex',
        joinedAt: 2003,
        extra: 1,
      })
    );
    await assertFails(getDoc(myEntry(asAnonStudent(), STUDENT_UID)));
  });
});

// A student's district Google account is not staff, so it can't host a queue or read who joined (4xQ7U).
describe('nextup sessions — staff gate', () => {
  const KID = 'kid-google';
  const kidSession = `nextup_sessions/${KID}_w1`;
  const session = (teacherUid: string) => ({
    id: 'w1',
    teacherUid,
    sessionName: 'Period 1',
    activeDriveFileId: 'f1',
    isActive: true,
    createdAt: 1,
    lastUpdated: 1,
  });

  it('refuses a student district account creating a session under its own uid', async () => {
    await assertFails(setDoc(doc(asStudentGoogle(), kidSession), session(KID)));
  });

  it('refuses a student district account updating a session it already owns', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), kidSession), session(KID))
    );
    await assertFails(
      updateDoc(doc(asStudentGoogle(), kidSession), { sessionName: 'Fake' })
    );
  });

  it('refuses a student district account reading or deleting joins on its own session', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), kidSession), session(KID));
      await setDoc(
        doc(ctx.firestore(), `${kidSession}/entries/${STUDENT_UID}`),
        {
          name: 'Alex',
          joinedAt: 1,
        }
      );
    });
    await assertFails(
      getDocs(collection(asStudentGoogle(), `${kidSession}/entries`))
    );
    await assertFails(
      deleteDoc(doc(asStudentGoogle(), `${kidSession}/entries/${STUDENT_UID}`))
    );
  });

  it('pins teacherUid to the caller on create and update', async () => {
    const mine = doc(asTeacher(), `nextup_sessions/${TEACHER_UID}_w9`);
    await assertFails(setDoc(mine, session('teacher-other')));
    await assertSucceeds(setDoc(mine, session(TEACHER_UID)));
    await assertFails(updateDoc(mine, { teacherUid: 'teacher-other' }));
  });

  it('lets an admin with no member doc host their own queue and read its joins', async () => {
    const email = 'admin.only@example.org';
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `admins/${email}`), {})
    );
    const db = asGoogle('admin-uid', email);
    const ref = doc(db, 'nextup_sessions/admin-uid_w1');
    await assertSucceeds(setDoc(ref, session('admin-uid')));
    await assertSucceeds(updateDoc(ref, { isActive: false }));
    await assertSucceeds(
      getDocs(collection(db, 'nextup_sessions/admin-uid_w1/entries'))
    );
  });

  it('still lets a student join a staff queue', async () => {
    await assertSucceeds(
      setDoc(myEntry(asStudentGoogle(), 'kid-google'), {
        name: 'Alex',
        joinedAt: 2000,
      })
    );
  });
});
