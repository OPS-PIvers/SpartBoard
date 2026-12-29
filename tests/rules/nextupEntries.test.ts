import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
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
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-nextup';
const WIDGET_ID = 'widget-1';
const ACTIVE_SESSION_ID = `${TEACHER_UID}_${WIDGET_ID}`;
const INACTIVE_SESSION_ID = `${TEACHER_UID}_inactive`;
const STUDENT_UID = 'student-anon';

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
const asStudentGoogle = (uid = 'kid-google') =>
  asGoogle(uid, STUDENT_GOOGLE_EMAIL);

const asUnauthed = () => testEnv.unauthenticatedContext().firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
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
const myEntry = (
  db: ReturnType<typeof asAnonStudent>,
  uid: string,
  sessionId = ACTIVE_SESSION_ID
) => doc(db, `nextup_sessions/${sessionId}/entries/${uid}`);

describe('nextup entries — create', () => {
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

describe('nextup session doc — reads and teacher-only transitions', () => {
  const sessionDoc = (db: ReturnType<typeof asAnonStudent>) =>
    doc(db, `nextup_sessions/${ACTIVE_SESSION_ID}`);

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

describe('nextup entries — who may join which queue', () => {
  const CLASS_QUEUE = `${TEACHER_UID}_class`;
  const LAKEVIEW_QUEUE = `${TEACHER_UID}_lakeview`;
  const LAKEVIEW_CLASS_QUEUE = `${TEACHER_UID}_lakeview-class`;
  const PREVIEW_UID = 'sso-preview';
  const HOUR = 3_600_000;

  const asStudent = (uid: string, claims: Record<string, unknown>) =>
    testEnv
      .authenticatedContext(uid, {
        studentRole: true,
        firebase: { sign_in_provider: 'custom' },
        ...claims,
      })
      .firestore();
  const member = () =>
    asStudent('sso-in', { orgId: 'orono', classIds: ['class-1', 'class-9'] });
  const outsider = () =>
    asStudent('sso-out', { orgId: 'orono', classIds: ['class-2'] });
  const lakeviewStudent = () =>
    asStudent('lv-kid', { orgId: 'lakeview', classIds: ['lakeview:class-1'] });
  const preview = (ro: boolean, exp = Date.now() + HOUR) =>
    asStudent(PREVIEW_UID, {
      orgId: 'orono',
      classIds: ['class-1'],
      viewAs: { sid: 'preview-1', by: TEACHER_UID, ro, exp },
    });

  const join = (
    db: ReturnType<typeof asAnonStudent>,
    uid: string,
    sessionId: string,
    stamp: Record<string, unknown> = {}
  ) =>
    setDoc(myEntry(db, uid, sessionId), {
      name: 'Alex',
      joinedAt: 2000,
      ...stamp,
    });

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const base = {
        teacherUid: TEACHER_UID,
        isActive: true,
        createdAt: 1000,
      };
      await setDoc(doc(db, `nextup_sessions/${CLASS_QUEUE}`), {
        ...base,
        classIds: ['class-1'],
      });
      await setDoc(doc(db, `nextup_sessions/${LAKEVIEW_QUEUE}`), {
        ...base,
        orgId: 'lakeview',
      });
      await setDoc(doc(db, `nextup_sessions/${LAKEVIEW_CLASS_QUEUE}`), {
        ...base,
        orgId: 'lakeview',
        classIds: ['lakeview:class-1'],
      });
      await setDoc(doc(db, 'view_as_sessions/preview-1'), {
        teacherUid: TEACHER_UID,
      });
    });
  });

  it('lets a signed-in member join and rejoin a queue that names their class', async () => {
    await assertSucceeds(join(member(), 'sso-in', CLASS_QUEUE));
    await assertSucceeds(
      setDoc(myEntry(member(), 'sso-in', CLASS_QUEUE), {
        name: 'Alex S.',
        joinedAt: 2001,
      })
    );
  });

  it('refuses a student outside the class', async () => {
    await assertFails(join(outsider(), 'sso-out', CLASS_QUEUE));
    await assertFails(
      join(asStudent('sso-none', { orgId: 'orono' }), 'sso-none', CLASS_QUEUE)
    );
  });

  it('refuses a caller who cannot show a class when the queue names one', async () => {
    await assertFails(join(asAnonStudent(), STUDENT_UID, CLASS_QUEUE));
    await assertFails(join(asStudentGoogle(), 'kid-google', CLASS_QUEUE));
  });

  it('refuses writing or changing another student’s entry, even from the same class', async () => {
    await assertFails(join(member(), 'sso-classmate', CLASS_QUEUE));
    await assertSucceeds(
      join(
        asStudent('sso-classmate', { orgId: 'orono', classIds: ['class-1'] }),
        'sso-classmate',
        CLASS_QUEUE
      )
    );
    await assertFails(
      updateDoc(myEntry(member(), 'sso-classmate', CLASS_QUEUE), {
        name: 'Changed',
      })
    );
    await assertFails(
      deleteDoc(myEntry(member(), 'sso-classmate', CLASS_QUEUE))
    );
  });

  it('keeps a queue that names no class open to everyone with the link', async () => {
    await assertSucceeds(join(asAnonStudent(), STUDENT_UID, ACTIVE_SESSION_ID));
    await assertSucceeds(join(outsider(), 'sso-out', ACTIVE_SESSION_ID));
    await assertSucceeds(
      join(asStudentGoogle(), 'kid-google', ACTIVE_SESSION_ID)
    );
    await assertSucceeds(
      join(asOtherTeacher(), 'teacher-other', ACTIVE_SESSION_ID)
    );
    await assertSucceeds(join(asTeacher(), TEACHER_UID, ACTIVE_SESSION_ID));
  });

  it('treats an empty class list as naming no class', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(
        doc(ctx.firestore(), `nextup_sessions/${CLASS_QUEUE}`),
        { classIds: [] },
        { merge: true }
      )
    );
    await assertSucceeds(join(outsider(), 'sso-out', CLASS_QUEUE));
    await assertSucceeds(join(asAnonStudent(), STUDENT_UID, CLASS_QUEUE));
  });

  it('refuses a signed-in student of another district, and still takes anonymous joins', async () => {
    const lakeview = { orgId: 'lakeview' };
    await assertFails(join(outsider(), 'sso-out', LAKEVIEW_QUEUE, lakeview));
    await assertFails(join(lakeviewStudent(), 'lv-kid', ACTIVE_SESSION_ID));
    await assertSucceeds(
      join(lakeviewStudent(), 'lv-kid', LAKEVIEW_QUEUE, lakeview)
    );
    await assertSucceeds(
      join(asAnonStudent(), STUDENT_UID, LAKEVIEW_QUEUE, lakeview)
    );
  });

  it('lets a signed-in student whose token names no district join', async () => {
    const student = () => asStudent('lti-kid', { classIds: ['schoology:1'] });
    await assertSucceeds(join(student(), 'lti-kid', ACTIVE_SESSION_ID));
    await assertSucceeds(
      join(student(), 'lti-kid', LAKEVIEW_QUEUE, { orgId: 'lakeview' })
    );
  });

  it('matches district-qualified class ids outside Orono', async () => {
    const lakeview = { orgId: 'lakeview' };
    await assertSucceeds(
      join(lakeviewStudent(), 'lv-kid', LAKEVIEW_CLASS_QUEUE, lakeview)
    );
    await assertFails(
      join(
        asStudent('lv-out', {
          orgId: 'lakeview',
          classIds: ['lakeview:class-2'],
        }),
        'lv-out',
        LAKEVIEW_CLASS_QUEUE,
        lakeview
      )
    );
  });

  it('lets an unlocked View as preview join, and refuses a read-only or expired one', async () => {
    for (const queue of [ACTIVE_SESSION_ID, CLASS_QUEUE]) {
      await assertFails(join(preview(true), PREVIEW_UID, queue));
      await assertFails(
        join(preview(false, Date.now() - HOUR), PREVIEW_UID, queue)
      );
      await assertSucceeds(join(preview(false), PREVIEW_UID, queue));
    }
  });

  it('lets only the owner name the classes on a queue', async () => {
    const ref = (db: ReturnType<typeof asAnonStudent>) =>
      doc(db, `nextup_sessions/${ACTIVE_SESSION_ID}`);
    await assertFails(updateDoc(ref(asOtherTeacher()), { classIds: [] }));
    await assertFails(updateDoc(ref(member()), { classIds: ['class-1'] }));
    await assertSucceeds(
      updateDoc(ref(asTeacher()), { classIds: ['class-1'] })
    );
    await assertFails(join(outsider(), 'sso-out', ACTIVE_SESSION_ID));
    await assertSucceeds(join(member(), 'sso-in', ACTIVE_SESSION_ID));
  });
});
