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

const PROJECT_ID = 'spartboard-classroom-course-links';
const TEACHER = 'uid-teacher';
const OTHER = 'uid-other';
const MY_LINK = 'classroom_course_links/course-mine';
const THEIR_LINK = 'classroom_course_links/course-theirs';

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
const asAnonymous = () =>
  testEnv
    .authenticatedContext('uid-anon', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();
const asUnauth = () => testEnv.unauthenticatedContext().firestore();

const links = (db: ReturnType<typeof asUnauth>) =>
  collection(db, 'classroom_course_links');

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
    const db = ctx.firestore();
    await setDoc(doc(db, MY_LINK), {
      teacherUid: TEACHER,
      classlinkClassId: 'cl-1',
      rosterId: 'roster-1',
    });
    await setDoc(doc(db, THEIR_LINK), {
      teacherUid: OTHER,
      classlinkClassId: 'cl-2',
      rosterId: 'roster-2',
    });
  });
});

describe('classroom_course_links reads', () => {
  it('lets any signed-in caller get one course by id, for add-on discovery', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(TEACHER), MY_LINK)));
    await assertSucceeds(getDoc(doc(asTeacher(TEACHER), THEIR_LINK)));
    await assertSucceeds(getDoc(doc(asAnonymous(), MY_LINK)));
  });

  it('refuses a get without sign-in', async () => {
    await assertFails(getDoc(doc(asUnauth(), MY_LINK)));
  });

  it("lists a teacher's own links, as the assign dialog queries them", async () => {
    await assertSucceeds(
      getDocs(
        query(
          links(asTeacher(TEACHER)),
          where('teacherUid', '==', TEACHER),
          where('classlinkClassId', 'in', ['cl-1', 'cl-2'])
        )
      )
    );
  });

  it('refuses a list that is not scoped to the caller', async () => {
    await assertFails(getDocs(links(asTeacher(TEACHER))));
    await assertFails(
      getDocs(
        query(
          links(asTeacher(TEACHER)),
          where('classlinkClassId', 'in', ['cl-1', 'cl-2'])
        )
      )
    );
    await assertFails(
      getDocs(
        query(links(asTeacher(TEACHER)), where('teacherUid', '==', OTHER))
      )
    );
  });

  it('refuses a list from an anonymous or signed-out caller', async () => {
    await assertFails(getDocs(links(asAnonymous())));
    await assertFails(
      getDocs(query(links(asAnonymous()), where('teacherUid', '==', TEACHER)))
    );
    await assertFails(getDocs(links(asUnauth())));
  });
});

describe('classroom_course_links writes', () => {
  it('has no client write path, even for the link owner', async () => {
    const db = asTeacher(TEACHER);
    await assertFails(
      setDoc(doc(db, 'classroom_course_links/course-new'), {
        teacherUid: TEACHER,
        classlinkClassId: 'cl-3',
      })
    );
    await assertFails(updateDoc(doc(db, MY_LINK), { rosterId: 'roster-x' }));
    await assertFails(deleteDoc(doc(db, MY_LINK)));
    await assertFails(
      updateDoc(doc(asTeacher(OTHER), MY_LINK), { teacherUid: OTHER })
    );
  });
});
