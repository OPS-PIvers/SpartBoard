import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'mapk-teacher';
const VICTIM_UID = 'mapk-victim';
const VICTIM_ARCHIVE_ID = 'victim-archive';
const VICTIM_QUIZ_SESSION_ID = 'victim-quiz';

let testEnv: RulesTestEnvironment;

const asTeacher = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const session = (extra: Record<string, unknown> = {}) => ({
  teacherUid: TEACHER_UID,
  appId: 'app-1',
  appTitle: 'Fractions',
  assignmentName: 'Fractions',
  status: 'active',
  mode: 'submissions',
  submissionsEnabled: true,
  createdAt: Date.now(),
  ...extra,
});

const create = (id: string, extra: Record<string, unknown> = {}) =>
  setDoc(
    doc(asTeacher(TEACHER_UID), `mini_app_sessions/${id}`),
    session(extra)
  );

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
    await seedDistrictStaff(db, [
      `${TEACHER_UID}@example.com`,
      `${VICTIM_UID}@example.com`,
    ]);
    await setDoc(
      doc(db, `users/${VICTIM_UID}/miniapp_assignments/${VICTIM_ARCHIVE_ID}`),
      { id: VICTIM_ARCHIVE_ID, sessionId: 'victim-mini' }
    );
    await setDoc(
      doc(db, 'mini_app_sessions/victim-mini'),
      session({ teacherUid: VICTIM_UID, assignmentId: VICTIM_ARCHIVE_ID })
    );
    await setDoc(doc(db, `quiz_sessions/${VICTIM_QUIZ_SESSION_ID}`), {
      teacherUid: VICTIM_UID,
      status: 'active',
    });
  });
});

describe('mini_app_sessions create: assignmentId names the session itself', () => {
  it('allows an assigned session whose assignmentId is its own id', async () => {
    await assertSucceeds(create('own-1', { assignmentId: 'own-1' }));
  });

  it('allows an assigned session written with its content and answer key', async () => {
    const db = asTeacher(TEACHER_UID);
    await assertSucceeds(
      writeBatch(db)
        .set(
          doc(db, 'mini_app_sessions/own-2'),
          session({ assignmentId: 'own-2', resultsVersion: 2 })
        )
        .set(doc(db, 'mini_app_sessions/own-2/content/app'), {
          appHtml: '<p>Hi</p>',
        })
        .set(doc(db, 'mini_app_sessions/own-2/private/key'), { answers: {} })
        .commit()
    );
  });

  it('allows a QR share with no assignmentId', async () => {
    await assertSucceeds(
      create('qr-1', { mode: 'view-only', submissionsEnabled: false })
    );
  });

  it('still lets the owner edit an older session whose two ids differ', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacher(VICTIM_UID), 'mini_app_sessions/victim-mini'), {
        assignmentName: 'Renamed',
      })
    );
  });

  it("refuses another teacher's archive id", async () => {
    await assertFails(create('plant-1', { assignmentId: VICTIM_ARCHIVE_ID }));
  });

  it("refuses another teacher's session id", async () => {
    await assertFails(
      create('plant-2', { assignmentId: VICTIM_QUIZ_SESSION_ID })
    );
    await assertFails(create('plant-3', { assignmentId: 'victim-mini' }));
  });

  it("refuses an archive id the creator holds that is not the session's own", async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(
        doc(
          ctx.firestore(),
          `users/${TEACHER_UID}/miniapp_assignments/${VICTIM_ARCHIVE_ID}`
        ),
        { id: VICTIM_ARCHIVE_ID, sessionId: 'plant-4' }
      )
    );
    await assertFails(create('plant-4', { assignmentId: VICTIM_ARCHIVE_ID }));
  });

  it('refuses an assignmentId that is not a string', async () => {
    await assertFails(create('plant-5', { assignmentId: null }));
    await assertFails(create('plant-6', { assignmentId: ['plant-6'] }));
  });
});
