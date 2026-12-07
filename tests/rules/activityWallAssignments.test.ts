// Activity Wall assignments: the teacher's own assignment rows and the wall a single class gets.
//
// Requires a running Firestore emulator. Invoke via:
//   pnpm run test:rules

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
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-aw-assignments';
const TEACHER = 'teacher-uid';
const OTHER_TEACHER = 'other-teacher-uid';
const WALL = 'wall-1';
const ASSIGNMENT = 'assign-1';
const CLASS_SESSION = `${TEACHER}_${WALL}__${ASSIGNMENT}`;
const ASSIGNMENT_PATH = `users/${TEACHER}/activity_wall_assignments/${ASSIGNMENT}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asTeacher = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudent = (uid: string, classIds: string[]) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      classIds,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asAnonymous = () =>
  testEnv
    .authenticatedContext('anon-uid', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const assignment = {
  id: ASSIGNMENT,
  teacherUid: TEACHER,
  activityId: WALL,
  title: 'Exit ticket',
  wallMode: 'per-class',
  sessionId: CLASS_SESSION,
  status: 'active',
  createdAt: 1_000_000,
  rosterIds: ['roster-a'],
  classIds: ['class-a'],
  periodNames: ['Period 1'],
  className: 'Period 1',
};

const classSession = {
  id: CLASS_SESSION,
  activityId: WALL,
  teacherUid: TEACHER,
  title: 'Exit ticket',
  prompt: 'What did you learn?',
  mode: 'text',
  layout: 'wall',
  moderationEnabled: false,
  identificationMode: 'name',
  allowGuests: false,
  acceptingResponses: true,
  studentsCanSeePosts: true,
  classIds: ['class-a'],
  rosterIds: ['roster-a'],
  updatedAt: 1_000_000,
};

const post = (uid: string) => ({
  id: `${uid}__0`,
  activityId: WALL,
  type: 'text',
  content: 'My answer',
  submittedAt: 1_000_000,
  status: 'approved',
  authorUid: uid,
  participantLabel: 'Ann',
});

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
  await testEnv.withSecurityRulesDisabled((ctx) =>
    seedDistrictStaff(
      ctx.firestore(),
      [TEACHER, OTHER_TEACHER].map((uid) => `${uid}@orono.k12.mn.us`)
    )
  );
});

const seed = async (path: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), path), data)
  );

describe('activity wall assignment rows', () => {
  it('the owner creates, reads, lists, updates and deletes their rows', async () => {
    const db = asTeacher(TEACHER);
    await assertSucceeds(setDoc(doc(db, ASSIGNMENT_PATH), assignment));
    await assertSucceeds(getDoc(doc(db, ASSIGNMENT_PATH)));
    await assertSucceeds(
      getDocs(
        query(
          collection(db, `users/${TEACHER}/activity_wall_assignments`),
          where('activityId', '==', WALL)
        )
      )
    );
    await assertSucceeds(
      updateDoc(doc(db, ASSIGNMENT_PATH), { status: 'inactive' })
    );
    await assertSucceeds(deleteDoc(doc(db, ASSIGNMENT_PATH)));
  });

  it('another teacher cannot read or write the rows', async () => {
    await seed(ASSIGNMENT_PATH, assignment);
    const db = asTeacher(OTHER_TEACHER);
    await assertFails(getDoc(doc(db, ASSIGNMENT_PATH)));
    await assertFails(
      getDocs(collection(db, `users/${TEACHER}/activity_wall_assignments`))
    );
    await assertFails(
      updateDoc(doc(db, ASSIGNMENT_PATH), { status: 'inactive' })
    );
    await assertFails(
      setDoc(
        doc(db, `users/${TEACHER}/activity_wall_assignments/forged`),
        assignment
      )
    );
  });

  it('students and anonymous users cannot read or write the rows', async () => {
    await seed(ASSIGNMENT_PATH, assignment);
    for (const db of [asStudent('stu-a', ['class-a']), asAnonymous()]) {
      await assertFails(getDoc(doc(db, ASSIGNMENT_PATH)));
      await assertFails(
        updateDoc(doc(db, ASSIGNMENT_PATH), { status: 'inactive' })
      );
    }
  });

  it('a student cannot write a row under their own uid as a teacher would', async () => {
    const db = asStudent('stu-a', ['class-a']);
    await assertFails(
      setDoc(doc(db, `users/stu-a/activity_wall_assignments/x`), assignment)
    );
  });
});

describe('a wall for one class', () => {
  it('the owner creates and closes the class wall session', async () => {
    const db = asTeacher(TEACHER);
    await assertSucceeds(
      setDoc(doc(db, `activity_wall_sessions/${CLASS_SESSION}`), classSession)
    );
    await assertSucceeds(
      updateDoc(doc(db, `activity_wall_sessions/${CLASS_SESSION}`), {
        acceptingResponses: false,
      })
    );
  });

  it('another teacher cannot write the class wall session', async () => {
    await seed(`activity_wall_sessions/${CLASS_SESSION}`, classSession);
    await assertFails(
      updateDoc(
        doc(
          asTeacher(OTHER_TEACHER),
          `activity_wall_sessions/${CLASS_SESSION}`
        ),
        { acceptingResponses: false }
      )
    );
  });

  it('a student in the class finds, reads and posts to the wall', async () => {
    await seed(`activity_wall_sessions/${CLASS_SESSION}`, classSession);
    const db = asStudent('stu-a', ['class-a']);
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'activity_wall_sessions'),
          where('classIds', 'array-contains-any', ['class-a'])
        )
      )
    );
    await assertSucceeds(
      getDoc(doc(db, `activity_wall_sessions/${CLASS_SESSION}`))
    );
    await assertSucceeds(
      setDoc(
        doc(db, `activity_wall_sessions/${CLASS_SESSION}/submissions/stu-a__0`),
        post('stu-a')
      )
    );
  });

  it('a student in another class cannot post to the wall', async () => {
    await seed(`activity_wall_sessions/${CLASS_SESSION}`, classSession);
    const db = asStudent('stu-b', ['class-b']);
    await assertFails(
      setDoc(
        doc(db, `activity_wall_sessions/${CLASS_SESSION}/submissions/stu-b__0`),
        post('stu-b')
      )
    );
  });

  it('a closed class wall takes no new posts', async () => {
    await seed(`activity_wall_sessions/${CLASS_SESSION}`, {
      ...classSession,
      acceptingResponses: false,
    });
    await assertFails(
      setDoc(
        doc(
          asStudent('stu-a', ['class-a']),
          `activity_wall_sessions/${CLASS_SESSION}/submissions/stu-a__0`
        ),
        post('stu-a')
      )
    );
  });
});
