// View as sub: a super admin's View as tab on /subs, signed in as a sub with a read-only `viewAs` claim.
// It reads exactly what that sub reads and writes nothing until unlocked. Run via `pnpm run test:rules`.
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
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-view-as-sub-portal';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);
const TEACHER_UID = 'teacher-uid';
const TEACHER_EMAIL = 'teacher@orono.k12.mn.us';
const SUB_UID = 'sub-uid';
const SUB_EMAIL = 'sub@orono.k12.mn.us';
const OTHER_SUB_UID = 'other-sub-uid';
const OTHER_SUB_EMAIL = 'other.sub@orono.k12.mn.us';
const BOSS_EMAIL = 'boss@orono.k12.mn.us';
const SID = 'view-as-sub-session';
const HOUR = 60 * 60 * 1000;

let testEnv: RulesTestEnvironment;
type Db = ReturnType<
  ReturnType<RulesTestEnvironment['authenticatedContext']>['firestore']
>;

const claim = (over: Record<string, unknown> = {}) => ({
  by: BOSS_EMAIL,
  sid: SID,
  ro: true,
  adminTarget: false,
  exp: Date.now() + 30 * 60 * 1000,
  ...over,
});

const signIn = (
  uid: string,
  email: string,
  viewAs?: Record<string, unknown>
): Db =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: viewAs ? 'custom' : 'google.com' },
      ...(viewAs ? { viewAs } : {}),
    })
    .firestore();

const asSubViewAs = (over: Record<string, unknown> = {}) =>
  signIn(SUB_UID, SUB_EMAIL, claim(over));
const asOtherSubViewAs = () => signIn(OTHER_SUB_UID, OTHER_SUB_EMAIL, claim());

const subShare = (extra: Record<string, unknown> = {}) => ({
  hostUid: TEACHER_UID,
  hostDisplayName: 'Ms. Rivera',
  intendedMode: 'substitute',
  buildingId: 'schumann',
  expiresAt: Date.now() + 24 * HOUR,
  boardIds: ['b1'],
  collection: { name: 'Monday plans' },
  subEmails: [SUB_EMAIL],
  ...extra,
});

const directory = (db: Db) =>
  getDocs(
    query(
      collection(db, 'shared_collections'),
      where('intendedMode', '==', 'substitute'),
      where('buildingId', '==', 'schumann'),
      where('expiresAt', '>', Date.now())
    )
  );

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
    await seedDistrictStaff(db, [TEACHER_EMAIL, SUB_EMAIL, OTHER_SUB_EMAIL]);
    await setDoc(doc(db, `view_as_sessions/${SID}`), {
      by: BOSS_EMAIL,
      targetEmail: SUB_EMAIL,
      targetUid: SUB_UID,
    });
    await setDoc(doc(db, 'shared_collections/open'), subShare());
    await setDoc(doc(db, 'shared_collections/open/boards/b1'), {
      name: 'Period 1',
    });
    await setDoc(doc(db, 'shared_collections/open/keys/k1'), {
      answers: [],
    });
    await setDoc(
      doc(db, 'shared_collections/later'),
      subShare({ availableFrom: Date.now() + 48 * HOUR })
    );
  });
});

describe('View as sub: reads match what the sub reads', () => {
  it('lists the building directory', async () => {
    await assertSucceeds(directory(asSubViewAs()));
  });

  it('opens an open share and its boards', async () => {
    await assertSucceeds(getDoc(doc(asSubViewAs(), 'shared_collections/open')));
    await assertSucceeds(
      getDoc(doc(asSubViewAs(), 'shared_collections/open/boards/b1'))
    );
  });

  it('reads answer keys only on a share that names the sub', async () => {
    await assertSucceeds(
      getDoc(doc(asSubViewAs(), 'shared_collections/open/keys/k1'))
    );
    await assertFails(
      getDoc(doc(asOtherSubViewAs(), 'shared_collections/open/keys/k1'))
    );
  });

  it('cannot open a share before its first day', async () => {
    await assertFails(getDoc(doc(asSubViewAs(), 'shared_collections/later')));
  });

  it('reads nothing once the claim has expired', async () => {
    const expired = () => asSubViewAs({ exp: Date.now() - 60 * 1000 });
    await assertFails(getDoc(doc(expired(), 'shared_collections/open')));
    await assertFails(
      getDoc(doc(expired(), 'shared_collections/open/boards/b1'))
    );
    await assertFails(directory(expired()));
  });
});

describe('View as sub: writes need an unlocked, live session', () => {
  const ownShare = () =>
    subShare({ hostUid: SUB_UID, hostDisplayName: 'Sub', subEmails: [] });

  it('a read-only tab cannot publish a share as the sub', async () => {
    await assertFails(
      setDoc(doc(asSubViewAs(), 'shared_collections/mine'), ownShare())
    );
  });

  it('a read-only tab cannot end or edit the teacher share', async () => {
    await assertFails(
      updateDoc(doc(asSubViewAs(), 'shared_collections/open'), {
        expiresAt: Date.now() - 1000,
      })
    );
    await assertFails(
      setDoc(doc(asSubViewAs(), 'shared_collections/open/boards/b1'), {
        name: 'Changed',
      })
    );
  });

  it('an unlocked tab writes what the sub could write, and no more', async () => {
    await assertSucceeds(
      setDoc(
        doc(asSubViewAs({ ro: false }), 'shared_collections/mine'),
        ownShare()
      )
    );
    await assertFails(
      updateDoc(doc(asSubViewAs({ ro: false }), 'shared_collections/open'), {
        expiresAt: Date.now() - 1000,
      })
    );
  });

  it('an ended session cannot write even when unlocked', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `view_as_sessions/${SID}`), {
        endedAt: Date.now(),
      });
    });
    await assertFails(
      setDoc(
        doc(asSubViewAs({ ro: false }), 'shared_collections/mine'),
        ownShare()
      )
    );
  });

  it('an expired unlocked claim cannot write', async () => {
    await assertFails(
      setDoc(
        doc(
          asSubViewAs({ ro: false, exp: Date.now() - 60 * 1000 }),
          'shared_collections/mine'
        ),
        ownShare()
      )
    );
  });
});
