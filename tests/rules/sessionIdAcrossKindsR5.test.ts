// A quiz session and a Video Activity session never share an id, so a PIN token can't cross kinds (Claude Security 4m1d).
// Requires a running Firestore emulator: pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-session-id-across-kinds';
const VICTIM = 'r5-victim';
const ATTACKER = 'r5-attacker';
const VICTIM_EMAIL = 'r5-victim@orono.k12.mn.us';
const ATTACKER_EMAIL = 'r5-attacker@orono.k12.mn.us';
const ID = 'shared-id-1';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let env: RulesTestEnvironment;

const teacher = (uid: string, email: string) =>
  env
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const quiz = (uid: string) => ({
  teacherUid: uid,
  status: 'waiting',
  classIds: [],
});
const video = (uid: string) => ({
  id: ID,
  activityId: 'act-1',
  teacherUid: uid,
  createdAt: 1000,
  status: 'active',
  classIds: [],
});

beforeAll(async () => {
  const [h, p] = (process.env.FIRESTORE_EMULATOR_HOST ?? '').split(':');
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: h || '127.0.0.1',
      port: p ? Number(p) : 8080,
    },
  });
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    await seedDistrictStaff(c.firestore(), [VICTIM_EMAIL, ATTACKER_EMAIL]);
  });
});

const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), path), data);
  });

describe('a session id names one kind (4m1d)', () => {
  it('refuses a Video Activity session at a quiz session’s id', async () => {
    await seed(`quiz_sessions/${ID}`, quiz(VICTIM));
    const db = teacher(ATTACKER, ATTACKER_EMAIL);
    await assertFails(
      setDoc(doc(db, `video_activity_sessions/${ID}`), video(ATTACKER))
    );
    await assertSucceeds(getDoc(doc(db, `quiz_sessions/${ID}`)));
  });

  it('refuses a quiz session at a Video Activity session’s id', async () => {
    await seed(`video_activity_sessions/${ID}`, video(VICTIM));
    const db = teacher(ATTACKER, ATTACKER_EMAIL);
    await assertFails(setDoc(doc(db, `quiz_sessions/${ID}`), quiz(ATTACKER)));
  });

  it('still creates and reads either kind at a fresh id', async () => {
    const db = teacher(VICTIM, VICTIM_EMAIL);
    await assertSucceeds(setDoc(doc(db, `quiz_sessions/${ID}`), quiz(VICTIM)));
    await assertSucceeds(getDoc(doc(db, `quiz_sessions/${ID}`)));
    await assertSucceeds(
      setDoc(doc(db, 'video_activity_sessions/other-id'), {
        ...video(VICTIM),
        id: 'other-id',
      })
    );
    await assertSucceeds(getDoc(doc(db, 'video_activity_sessions/other-id')));
  });
});
