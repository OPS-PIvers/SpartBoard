// Storage rules for Playground Sketch pictures: only admins read, write or delete them.
// The emulator cannot resolve firestore.exists(), so the admin allow branch is pinned by source.
//
// Requires the Firestore and Storage emulators. Invoke via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  type RulesTestEnvironment,
  type RulesTestContext,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  deleteObject,
  getBytes,
  listAll,
  ref,
  uploadBytes,
} from 'firebase/storage';

const PROJECT_ID = 'spartboard-playground-picture-rules-test';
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

const google = (email: string): TokenOptions => ({
  email,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
});

const asTeacher = () =>
  testEnv.authenticatedContext(
    'teacher-uid',
    google('teacher@orono.k12.mn.us')
  );
const asStudent = () =>
  testEnv.authenticatedContext('student-uid', {
    ...google('kid@orono.k12.mn.us'),
    studentRole: true,
  });
const asSignedOut = () => testEnv.unauthenticatedContext();

let seq = 0;
const seedPicture = async (): Promise<string> => {
  seq += 1;
  const path = `playground_sketches/sketch-${seq}/picture.png`;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(), path), new Uint8Array(64), {
      contentType: 'image/png',
    });
  });
  return path;
};
const upload = (ctx: RulesTestContext, path: string) =>
  uploadBytes(ref(ctx.storage(), path), new Uint8Array(64), {
    contentType: 'image/png',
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

describe('playground_sketches/** storage', () => {
  const others = () => [asTeacher(), asStudent(), asSignedOut()];

  it('no one but an admin can read a picture', async () => {
    const path = await seedPicture();
    for (const ctx of others())
      await assertFails(getBytes(ref(ctx.storage(), path)));
  });

  it('no one but an admin can upload or replace a picture', async () => {
    const existing = await seedPicture();
    for (const ctx of others()) {
      await assertFails(upload(ctx, existing));
      await assertFails(
        upload(ctx, `playground_sketches/new-${seq}/picture.png`)
      );
    }
  });

  it('no one but an admin deletes a picture, and no one lists them', async () => {
    const path = await seedPicture();
    for (const ctx of others()) {
      await assertFails(listAll(ref(ctx.storage(), 'playground_sketches')));
      await assertFails(deleteObject(ref(ctx.storage(), path)));
    }
  });

  it('the admin branch reads and writes only picture.png PNGs up to 5 MB, deletes only picture.png and never lists', () => {
    const rules = readFileSync(STORAGE_RULES, 'utf8');
    const from = rules.indexOf(
      'match /playground_sketches/{sketchId}/{fileName}'
    );
    const block = rules.slice(from, rules.indexOf('\n    }', from));
    expect(block).toContain('allow get: if isAdmin();');
    expect(block).toMatch(/allow create, update: if isAdmin\(\) &&/);
    expect(block).toContain("fileName == 'picture.png'");
    expect(block).toContain('request.resource.size <= 5 * 1024 * 1024');
    expect(block).toContain("request.resource.contentType == 'image/png'");
    expect(block).toContain(
      "allow delete: if isAdmin() && fileName == 'picture.png';"
    );
    expect(block.replace(/allow delete:[^;]*;/, '')).not.toMatch(
      /delete|list|read|write/
    );
  });
});
