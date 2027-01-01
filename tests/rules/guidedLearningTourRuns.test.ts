import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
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
  where,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'admin@example.com';
const RUNS = 'building_guided_learning_tours/s1/runs';

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext('admin-uid', {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = (uid = 'teacher-uid') =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asAnonStudent = () =>
  testEnv
    .authenticatedContext('anon-student-uid', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();
const asStudentRole = () =>
  testEnv
    .authenticatedContext('sso-student-uid', {
      email: 'kid@example.com',
      email_verified: true,
      studentRole: true,
      classIds: ['class-1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const asSignedOut = () => testEnv.unauthenticatedContext().firestore();

const run = {
  v: 9,
  startedAt: 1,
  furthest: 2,
  done: false,
  exit: 2,
  misses: ['step-a'],
};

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
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, `${RUNS}/other-uid`), run);
    await setDoc(doc(db, `${RUNS}/teacher-uid`), run);
  });
});

describe('tour runs reads', () => {
  it('lets an admin read and list runs', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), `${RUNS}/other-uid`)));
    await assertSucceeds(getDocs(collection(asAdmin(), RUNS)));
    await assertSucceeds(
      getDocs(query(collection(asAdmin(), RUNS), where('admin', '==', true)))
    );
  });

  it('keeps runs write-only for teachers, their own included', async () => {
    await assertFails(getDoc(doc(asTeacher(), `${RUNS}/teacher-uid`)));
    await assertFails(getDoc(doc(asTeacher(), `${RUNS}/other-uid`)));
    await assertFails(getDocs(collection(asTeacher(), RUNS)));
  });

  it('denies students and signed-out users', async () => {
    for (const db of [asAnonStudent(), asStudentRole(), asSignedOut()]) {
      await assertFails(getDoc(doc(db, `${RUNS}/other-uid`)));
      await assertFails(getDocs(collection(db, RUNS)));
    }
  });
});

describe('tour runs writes', () => {
  it('lets a teacher create and overwrite their own run', async () => {
    const db = asTeacher('new-uid');
    await assertSucceeds(setDoc(doc(db, `${RUNS}/new-uid`), run));
    await assertSucceeds(
      setDoc(doc(db, `${RUNS}/new-uid`), {
        v: 9,
        startedAt: 1,
        furthest: 3,
        done: true,
        misses: [],
      })
    );
  });

  it("denies writing another teacher's run and deleting runs", async () => {
    await assertFails(setDoc(doc(asTeacher(), `${RUNS}/other-uid`), run));
    await assertFails(deleteDoc(doc(asTeacher(), `${RUNS}/teacher-uid`)));
  });

  it('keeps the doc bounded', async () => {
    const db = asTeacher();
    const ref = doc(db, `${RUNS}/teacher-uid`);
    await assertFails(setDoc(ref, { ...run, note: 'extra' }));
    await assertFails(setDoc(ref, { ...run, furthest: '2' }));
    await assertFails(setDoc(ref, { ...run, furthest: 501 }));
    await assertFails(setDoc(ref, { ...run, furthest: -1 }));
    await assertFails(setDoc(ref, { ...run, v: '9' }));
    await assertFails(setDoc(ref, { ...run, startedAt: 'now' }));
    await assertFails(setDoc(ref, { ...run, done: 'yes' }));
    await assertFails(setDoc(ref, { ...run, exit: '2' }));
    await assertFails(setDoc(ref, { ...run, misses: 'step-a' }));
    await assertSucceeds(setDoc(ref, { ...run, furthest: 500 }));
    await assertFails(
      setDoc(ref, {
        ...run,
        misses: Array.from({ length: 51 }, (_, i) => `s${i}`),
      })
    );
    const { misses: _misses, ...noMisses } = run;
    await assertFails(setDoc(ref, noMisses));
  });

  it('accepts a web tour run with surface and weak matches', async () => {
    const ref = doc(asTeacher(), `${RUNS}/teacher-uid`);
    await assertSucceeds(
      setDoc(ref, { ...run, surface: 'web', weak: ['step-a:text'] })
    );
    await assertSucceeds(setDoc(ref, { ...run, surface: 'web', weak: [] }));
    await assertFails(setDoc(ref, { ...run, surface: 'spartboard' }));
    await assertFails(setDoc(ref, { ...run, surface: 1 }));
    await assertFails(setDoc(ref, { ...run, surface: 'web', weak: 'step-a' }));
    await assertFails(
      setDoc(ref, {
        ...run,
        surface: 'web',
        weak: Array.from({ length: 51 }, (_, i) => `s${i}:css`),
      })
    );
  });

  it('accepts suggested fixes by step, bounded, on a web run (C14)', async () => {
    const ref = doc(asTeacher(), `${RUNS}/teacher-uid`);
    const fix = { role: 'button', name: 'Save', css: 'button.save' };
    await assertSucceeds(
      setDoc(ref, {
        ...run,
        surface: 'web',
        weak: [],
        fixes: { 'step-a': fix },
      })
    );
    await assertSucceeds(setDoc(ref, { ...run, surface: 'web', fixes: {} }));
    await assertFails(setDoc(ref, { ...run, surface: 'web', fixes: [fix] }));
    await assertFails(
      setDoc(ref, {
        ...run,
        surface: 'web',
        fixes: Object.fromEntries(
          Array.from({ length: 51 }, (_, i) => [`s${i}`, fix])
        ),
      })
    );
  });

  it('lets only an admin mark their own run as an admin run', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), `${RUNS}/teacher-uid`), { ...run, admin: true })
    );
    await assertSucceeds(
      setDoc(doc(asAdmin(), `${RUNS}/admin-uid`), {
        ...run,
        surface: 'web',
        admin: true,
      })
    );
    await assertFails(
      setDoc(doc(asAdmin(), `${RUNS}/admin-uid`), { ...run, admin: false })
    );
  });

  it("takes fix pictures only on an admin's own run (AB-699)", async () => {
    const picture = { path: 'web_tour_pictures/s1/a.jpg', w: 4, h: 2 };
    const withPicture = {
      ...run,
      surface: 'web',
      weak: [],
      fixes: { 'step-a': { role: 'button' } },
      pictures: { 'step-a': picture },
    };
    const own = doc(asAdmin(), `${RUNS}/admin-uid`);
    const teachers = doc(asTeacher(), `${RUNS}/teacher-uid`);
    await assertSucceeds(setDoc(own, { ...withPicture, admin: true }));
    await assertFails(setDoc(own, withPicture));
    await assertFails(setDoc(teachers, withPicture));
    await assertFails(setDoc(teachers, { ...withPicture, admin: true }));
    await assertFails(setDoc(teachers, { ...run, pictures: {} }));
    await assertFails(
      setDoc(doc(asAdmin(), `${RUNS}/teacher-uid`), {
        ...withPicture,
        admin: true,
      })
    );
    await assertFails(
      setDoc(own, { ...withPicture, admin: true, pictures: [picture] })
    );
    await assertFails(
      setDoc(own, {
        ...withPicture,
        admin: true,
        pictures: Object.fromEntries(
          Array.from({ length: 51 }, (_, i) => [`s${i}`, picture])
        ),
      })
    );
  });

  it('lets an admin read a web tour run', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${RUNS}/web-uid`), {
        ...run,
        surface: 'web',
        weak: ['step-a:css'],
      });
    });
    await assertSucceeds(getDoc(doc(asAdmin(), `${RUNS}/web-uid`)));
    await assertFails(getDoc(doc(asTeacher('web-uid'), `${RUNS}/web-uid`)));
  });

  it('denies students and signed-out users', async () => {
    await assertFails(
      setDoc(doc(asAnonStudent(), `${RUNS}/anon-student-uid`), run)
    );
    await assertFails(
      setDoc(doc(asStudentRole(), `${RUNS}/sso-student-uid`), run)
    );
    await assertFails(setDoc(doc(asSignedOut(), `${RUNS}/anyone`), run));
  });

  it('lets an admin log their own run, like any teacher', async () => {
    await assertSucceeds(setDoc(doc(asAdmin(), `${RUNS}/admin-uid`), run));
  });
});

const COUNTS = 'building_guided_learning_tours/s1/stats/counts';

describe('tour play counts', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), COUNTS), { plays: 3, finished: 1 });
    });
  });

  it('lets only an admin read the counts', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), COUNTS)));
    for (const db of [
      asTeacher(),
      asAnonStudent(),
      asStudentRole(),
      asSignedOut(),
    ]) {
      await assertFails(getDoc(doc(db, COUNTS)));
    }
  });

  it('lets nobody write the counts, admins included', async () => {
    for (const db of [asAdmin(), asTeacher(), asAnonStudent(), asSignedOut()]) {
      await assertFails(setDoc(doc(db, COUNTS), { plays: 99 }));
      await assertFails(deleteDoc(doc(db, COUNTS)));
      await assertFails(
        setDoc(doc(db, 'building_guided_learning_tours/s1/stats/other'), {
          plays: 1,
        })
      );
    }
  });
});
