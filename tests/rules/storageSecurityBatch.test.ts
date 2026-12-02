// Storage hardening (Claude Security storage batch): the read-aloud cache can't be listed (Q9PAC),
// and student media reads end at a View as token's exp (NHJU).
// Requires the Storage emulator. Invoke via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
  type RulesTestContext,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { getBytes, listAll, ref, uploadBytes } from 'firebase/storage';

const PROJECT_ID = 'spartboard-storage-security-batch';
const TEACHER = 'sb-teacher';
const STORAGE_RULES = fileURLToPath(
  new URL('../../storage.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const hostPort = (envValue: string | undefined, fallbackPort: number) => {
  const [host, port] = envValue ? envValue.split(':') : [];
  return {
    host: host || '127.0.0.1',
    port: port ? Number(port) : fallbackPort,
  };
};

// No email, so notDeactivated() needs no Firestore read and the path-owner branches are observable.
const withViewAs = (exp?: number): TokenOptions => ({
  firebase: { sign_in_provider: 'custom' },
  ...(exp === undefined ? {} : { viewAs: { sid: 's1', exp, ro: true } }),
});
const as = (uid: string, token: TokenOptions) =>
  testEnv.authenticatedContext(uid, token);
const anon = () =>
  testEnv.authenticatedContext('sb-anon', {
    firebase: { sign_in_provider: 'anonymous' },
  });
const student = () =>
  testEnv.authenticatedContext('sb-student', {
    studentRole: true,
    classIds: ['class-1'],
    firebase: { sign_in_provider: 'custom' },
  });

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules: readFileSync(STORAGE_RULES, 'utf8'),
      ...hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199),
    },
  });
});
afterAll(async () => {
  await testEnv?.cleanup();
});

let seq = 0;
beforeEach(() => {
  seq += 1;
});

const seedObject = (path: string, contentType = 'image/png') =>
  testEnv.withSecurityRulesDisabled(async (ctx: RulesTestContext) => {
    await uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), {
      contentType,
    });
  });

describe('the read-aloud cache (Q9PAC)', () => {
  it('lets a signed-in player get a known object but not list the cache', async () => {
    const path = `quiz_tts_cache/en-US-Neural2-F/hash-${seq}.mp3`;
    await seedObject(path, 'audio/mpeg');
    for (const ctx of [anon(), student()]) {
      await assertSucceeds(getBytes(ref(ctx.storage(), path)));
      await assertFails(
        listAll(ref(ctx.storage(), 'quiz_tts_cache/en-US-Neural2-F'))
      );
      await assertFails(listAll(ref(ctx.storage(), 'quiz_tts_cache')));
    }
  });
});

describe('student media reads end at View as exp (NHJU)', () => {
  const paths = () => [
    `activity_wall_photos/${TEACHER}_wall-${seq}/photo.png`,
    `project_uploads/${TEACHER}_proj-${seq}/g1/u1/file.png`,
  ];

  it('refuses an expired View as token on the teacher’s own media', async () => {
    const expired = as(TEACHER, withViewAs(Date.now() - 60_000));
    for (const path of paths()) {
      await seedObject(path);
      await assertFails(getBytes(ref(expired.storage(), path)));
    }
  });

  it('still lets a live View as token and the plain owner read', async () => {
    const live = as(TEACHER, withViewAs(Date.now() + 60_000));
    const owner = as(TEACHER, withViewAs());
    for (const path of paths()) {
      await seedObject(path);
      await assertSucceeds(getBytes(ref(live.storage(), path)));
      await assertSucceeds(getBytes(ref(owner.storage(), path)));
    }
  });

  it('gates every student media read on viewAsReadOk()', () => {
    const rules = readFileSync(STORAGE_RULES, 'utf8');
    const block = (from: string) => {
      const start = rules.indexOf(from);
      return rules.slice(start, rules.indexOf('allow read', start) + 120);
    };
    for (const from of [
      'match /activity_wall_photos/',
      'match /activity_wall_media/',
      'match /quiz_response_media/',
      'match /plc_norming_media/',
      'match /project_uploads/',
    ]) {
      expect(block(from)).toMatch(/allow read: if[^;]*viewAsReadOk\(\)/);
    }
  });
});
