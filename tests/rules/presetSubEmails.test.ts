// preset_sub_emails/{buildingId}: a site admin edits any building, a building admin only their own (Uc9us).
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
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-preset-sub-emails';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

const SUPER = 'super@orono.k12.mn.us';
const DOMAIN = 'domain@orono.k12.mn.us';
const LEGACY_ADMIN = 'legacy.admin@example.org';
const BLDG_HIGH = 'high.admin@orono.k12.mn.us';
const BLDG_LEGACY_ID = 'legacy.bldg@orono.k12.mn.us';
const TEACHER = 'teacher@orono.k12.mn.us';

let testEnv: RulesTestEnvironment;

const as = (email: string, extra: Record<string, unknown> = {}) =>
  testEnv
    .authenticatedContext(`uid-${email}`, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...extra,
    })
    .firestore();

const preset = (emails: unknown = ['ohssub@orono.k12.mn.us']) => ({
  emails,
  updatedAt: 1,
  updatedBy: 'uid',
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
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const synced = (email: string, roleId: string, buildingIds: string[]) =>
      Promise.all([
        setDoc(doc(db, `admins/${email}`), {
          source: 'organizationMembersSync',
          orgId: 'orono',
          roleId,
        }),
        setDoc(doc(db, `organizations/orono/members/${email}`), {
          email,
          orgId: 'orono',
          roleId,
          buildingIds,
          status: 'active',
        }),
      ]);
    await synced(SUPER, 'super_admin', []);
    await synced(DOMAIN, 'domain_admin', []);
    await synced(BLDG_HIGH, 'building_admin', ['high']);
    await synced(BLDG_LEGACY_ID, 'building_admin', ['orono-middle-school']);
    await setDoc(doc(db, `admins/${LEGACY_ADMIN}`), {});
    await setDoc(doc(db, `organizations/orono/members/${TEACHER}`), {
      email: TEACHER,
      orgId: 'orono',
      roleId: 'teacher',
      buildingIds: ['high'],
      status: 'active',
    });
    await setDoc(doc(db, 'preset_sub_emails/high'), preset());
    await setDoc(doc(db, 'preset_sub_emails/middle'), preset());
  });
});

describe('preset_sub_emails — who writes', () => {
  it.each([SUPER, DOMAIN, LEGACY_ADMIN])(
    '%s, a site admin, writes any building',
    async (email) => {
      const db = as(email);
      for (const b of ['high', 'middle', 'schumann']) {
        await assertSucceeds(
          setDoc(doc(db, `preset_sub_emails/${b}`), preset(), { merge: true })
        );
      }
      await assertSucceeds(deleteDoc(doc(db, 'preset_sub_emails/middle')));
    }
  );

  it('a building admin writes their own building', async () => {
    const ref = doc(as(BLDG_HIGH), 'preset_sub_emails/high');
    await assertSucceeds(setDoc(ref, preset(), { merge: true }));
    await assertSucceeds(deleteDoc(ref));
  });

  it('a building admin with a legacy building id on their member doc writes that building', async () => {
    await assertSucceeds(
      setDoc(doc(as(BLDG_LEGACY_ID), 'preset_sub_emails/middle'), preset(), {
        merge: true,
      })
    );
  });

  it('a building admin of high is refused create, update and delete on another building', async () => {
    const db = as(BLDG_HIGH);
    await assertFails(setDoc(doc(db, 'preset_sub_emails/schumann'), preset()));
    await assertFails(
      setDoc(doc(db, 'preset_sub_emails/middle'), preset(), { merge: true })
    );
    await assertFails(deleteDoc(doc(db, 'preset_sub_emails/middle')));
  });

  it('a deactivated building admin is refused on their own building', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(
        doc(ctx.firestore(), `organizations/orono/members/${BLDG_HIGH}`),
        { status: 'inactive' },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(doc(as(BLDG_HIGH), 'preset_sub_emails/high'), preset(), {
        merge: true,
      })
    );
  });

  it('a teacher is refused', async () => {
    await assertFails(
      setDoc(doc(as(TEACHER), 'preset_sub_emails/high'), preset(), {
        merge: true,
      })
    );
  });

  it('a super admin in a View as tab is refused', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'view_as_sessions/sid-1'), {})
    );
    const db = as(SUPER, {
      viewAs: { by: SUPER, sid: 'sid-1', ro: false, exp: Date.now() + 60_000 },
    });
    await assertFails(
      setDoc(doc(db, 'preset_sub_emails/high'), preset(), { merge: true })
    );
  });

  it('any signed-in caller reads a preset list', async () => {
    await assertSucceeds(getDoc(doc(as(TEACHER), 'preset_sub_emails/high')));
  });
});

describe('preset_sub_emails — shape', () => {
  const write = (data: Record<string, unknown>) =>
    setDoc(doc(as(SUPER), 'preset_sub_emails/schumann'), data);

  it('accepts an empty list and a list of district addresses', async () => {
    await assertSucceeds(write(preset([])));
    await assertSucceeds(
      write(preset(['a@orono.k12.mn.us', 'b.sub@orono.k12.mn.us']))
    );
  });

  it('refuses a non-district address anywhere in the list', async () => {
    await assertFails(write(preset(['spy@gmail.com'])));
    await assertFails(write(preset(['a@orono.k12.mn.us', 'spy@gmail.com'])));
    await assertFails(write(preset(['spy@orono.k12.mn.us.evil.com'])));
  });

  it('refuses a non-list, a non-string entry, an oversized list and extra fields', async () => {
    await assertFails(write(preset('a@orono.k12.mn.us')));
    await assertFails(write(preset([1])));
    await assertFails(
      write(
        preset(Array.from({ length: 51 }, (_, i) => `s${i}@orono.k12.mn.us`))
      )
    );
    await assertFails(write({ ...preset(), note: 'x' }));
  });
});
