// Rules for super admin "View as" (docs/plans/shipped/ADMIN_VIEW_AS.md D7, D16).
// A view-as tab is signed in as its target with a server-minted `viewAs`
// claim. It reads until exp and writes only while unlocked; admin powers
// never write from it. Requires the emulators; run via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import { storageRulesWithTestStaff } from './storageStaffGate';
import { seedDistrictStaff } from './districtStaffSeed';

// The emulator's own project (test:rules --project): Storage rules read Firestore only there, so only this suite may use it.
const PROJECT_ID = 'demo-spartboard-rules';
const TEACHER_UID = 'jane-uid';
const TEACHER_EMAIL = 'jane@orono.k12.mn.us';
const ADMIN_UID = 'admin-target-uid';
const ADMIN_EMAIL = 'principal@orono.k12.mn.us';
const BOSS_UID = 'boss-uid';
const BOSS_EMAIL = 'boss@orono.k12.mn.us';
const SID = 'session-1';

const FIRESTORE_RULES = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);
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

const FUTURE = () => Date.now() + 30 * 60 * 1000;
const PAST = () => Date.now() - 60 * 1000;

const token = (
  email: string,
  viewAs?: Record<string, unknown>
): TokenOptions => ({
  email,
  email_verified: true,
  studentRole: false,
  // Stands in for the staff lookup storageRulesWithTestStaff swaps out of userFileUpload.
  testStaff: true,
  classIds: [],
  firebase: { sign_in_provider: viewAs ? 'custom' : 'google.com' },
  ...(viewAs ? { viewAs } : {}),
});

const claim = (over: Record<string, unknown> = {}) => ({
  by: BOSS_EMAIL,
  sid: SID,
  ro: true,
  adminTarget: false,
  exp: FUTURE(),
  ...over,
});

const asTeacher = () =>
  testEnv.authenticatedContext(TEACHER_UID, token(TEACHER_EMAIL));
const asViewAs = (over: Record<string, unknown> = {}) =>
  testEnv.authenticatedContext(TEACHER_UID, token(TEACHER_EMAIL, claim(over)));
const asViewAsAdmin = (over: Record<string, unknown> = {}) =>
  testEnv.authenticatedContext(
    ADMIN_UID,
    token(ADMIN_EMAIL, claim({ adminTarget: true, ...over }))
  );
const asAdmin = () =>
  testEnv.authenticatedContext(ADMIN_UID, token(ADMIN_EMAIL));
const asBoss = () => testEnv.authenticatedContext(BOSS_UID, token(BOSS_EMAIL));

const savedWidget = (uid = TEACHER_UID) => `users/${uid}/saved_widgets/w1`;

beforeAll(async () => {
  if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== PROJECT_ID)
    throw new Error(`Run the emulators with --project ${PROJECT_ID}.`);
  const fs = hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8080);
  const st = hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199);
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(FIRESTORE_RULES, 'utf8'), ...fs },
    storage: {
      rules: storageRulesWithTestStaff(readFileSync(STORAGE_RULES, 'utf8')),
      ...st,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { roleId: 'domain_admin' });
    await setDoc(doc(db, `admins/${BOSS_EMAIL}`), { roleId: 'super_admin' });
    await setDoc(doc(db, `organizations/orono/members/${BOSS_EMAIL}`), {
      roleId: 'super_admin',
      status: 'active',
    });
    await setDoc(doc(db, savedWidget()), { type: 'clock' });
    await setDoc(doc(db, `users/${TEACHER_UID}`), { lastLogin: 1 });
    await setDoc(doc(db, `users/${TEACHER_UID}/dashboards/b1`), { name: 'B' });
    await setDoc(doc(db, 'admin_settings/view_as'), { enabled: true });
    await setDoc(doc(db, `view_as_sessions/${SID}`), {
      by: BOSS_EMAIL,
      targetUid: TEACHER_UID,
      endedAt: null,
    });
    await setDoc(doc(db, 'admin_audit_log/existing'), { action: 'x' });
  });
});

describe('users/{uid}/** under a view-as token', () => {
  it('leaves the real teacher reading and writing as before', async () => {
    const db = asTeacher().firestore();
    await assertSucceeds(getDoc(doc(db, savedWidget())));
    await assertSucceeds(setDoc(doc(db, savedWidget()), { type: 'timer' }));
    await assertSucceeds(setDoc(doc(db, `users/${TEACHER_UID}`), { a: 1 }));
  });

  it('read-only: reads the target, writes nothing', async () => {
    const db = asViewAs().firestore();
    await assertSucceeds(getDoc(doc(db, savedWidget())));
    await assertSucceeds(
      getDocs(collection(db, `users/${TEACHER_UID}/dashboards`))
    );
    await assertSucceeds(getDoc(doc(db, `users/${TEACHER_UID}`)));
    await assertFails(setDoc(doc(db, savedWidget()), { type: 'timer' }));
    await assertFails(deleteDoc(doc(db, savedWidget())));
    await assertFails(
      setDoc(doc(db, `users/${TEACHER_UID}/dashboards/b1`), { name: 'X' })
    );
    await assertFails(
      setDoc(doc(db, `users/${TEACHER_UID}`), { lastLogin: 2 })
    );
    await assertFails(
      setDoc(doc(db, `users/${TEACHER_UID}/userProfile/profile`), { a: 1 })
    );
  });

  it('a claim with no ro field reads as read-only', async () => {
    const db = testEnv
      .authenticatedContext(
        TEACHER_UID,
        token(TEACHER_EMAIL, { by: BOSS_EMAIL, sid: SID, exp: FUTURE() })
      )
      .firestore();
    await assertSucceeds(getDoc(doc(db, savedWidget())));
    await assertFails(setDoc(doc(db, savedWidget()), { type: 'timer' }));
  });

  it('unlocked and live: writes the target', async () => {
    const db = asViewAs({ ro: false }).firestore();
    await assertSucceeds(setDoc(doc(db, savedWidget()), { type: 'timer' }));
    await assertSucceeds(setDoc(doc(db, `users/${TEACHER_UID}`), { a: 1 }));
  });

  it('expired: neither reads nor writes, even unlocked', async () => {
    const db = asViewAs({ ro: false, exp: PAST() }).firestore();
    await assertFails(getDoc(doc(db, savedWidget())));
    await assertFails(getDoc(doc(db, `users/${TEACHER_UID}`)));
    await assertFails(setDoc(doc(db, savedWidget()), { type: 'timer' }));
  });

  it('ended: neither reads nor writes before exp, even unlocked', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `view_as_sessions/${SID}`), {
        by: BOSS_EMAIL,
        targetUid: TEACHER_UID,
        endedAt: serverTimestamp(),
      });
    });
    for (const db of [
      asViewAs().firestore(),
      asViewAs({ ro: false }).firestore(),
    ]) {
      await assertFails(getDoc(doc(db, savedWidget())));
      await assertFails(
        getDocs(collection(db, `users/${TEACHER_UID}/dashboards`))
      );
      await assertFails(setDoc(doc(db, savedWidget()), { type: 'timer' }));
    }
    await assertSucceeds(getDoc(doc(asTeacher().firestore(), savedWidget())));
  });

  it('a missing session doc reads as ended', async () => {
    const db = asViewAs({ sid: 'no-such-session' }).firestore();
    await assertFails(getDoc(doc(db, savedWidget())));
  });

  it('read-only cannot start or end a live session or drop its students', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await seedDistrictStaff(ctx.firestore(), [TEACHER_EMAIL]);
      await setDoc(doc(ctx.firestore(), `sessions/${TEACHER_UID}/students/k`), {
        pin: '1',
        status: 'active',
        joinedAt: 1,
        lastActive: 1,
      });
      await setDoc(doc(ctx.firestore(), `sessions/${TEACHER_UID}`), {
        isActive: false,
        code: 'LIVE12',
        frozen: false,
      });
    });
    const ro = asViewAs().firestore();
    await assertFails(
      setDoc(
        doc(ro, `sessions/${TEACHER_UID}`),
        { isActive: true },
        { merge: true }
      )
    );
    await assertFails(deleteDoc(doc(ro, `sessions/${TEACHER_UID}/students/k`)));
    await assertFails(
      setDoc(
        doc(ro, `sessions/${TEACHER_UID}/students/k`),
        { status: 'frozen' },
        { merge: true }
      )
    );
    const unlocked = asViewAs({ ro: false }).firestore();
    await assertSucceeds(
      setDoc(
        doc(unlocked, `sessions/${TEACHER_UID}`),
        { isActive: true },
        { merge: true }
      )
    );
  });

  it('never reaches another user', async () => {
    const db = asViewAs({ ro: false }).firestore();
    await assertFails(getDoc(doc(db, savedWidget('someone-else'))));
  });
});

describe('top-level collections keyed on the caller uid', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'shared_boards/share-1'), {
        originalAuthor: 'someone-else',
        participants: {},
        intendedMode: 'synced',
      });
      await setDoc(doc(ctx.firestore(), 'shared_boards/share-mine'), {
        originalAuthor: TEACHER_UID,
        participants: {},
      });
      // Joining a board share takes a staff account.
      await seedDistrictStaff(ctx.firestore(), [TEACHER_EMAIL]);
    });
  });
  const join = (ctx: ReturnType<typeof asViewAs>) =>
    setDoc(
      doc(ctx.firestore(), 'shared_boards/share-1'),
      { participants: { [TEACHER_UID]: true } },
      { merge: true }
    );
  const rename = (ctx: ReturnType<typeof asViewAs>) =>
    updateDoc(doc(ctx.firestore(), 'shared_boards/share-mine'), {
      name: 'Renamed',
    });

  it('read-only cannot join, rename or delete its own share', async () => {
    await assertFails(join(asViewAs()));
    await assertFails(rename(asViewAs()));
    await assertFails(
      deleteDoc(doc(asViewAs().firestore(), 'shared_boards/share-mine'))
    );
  });

  it('the real teacher and an unlocked tab can write their own share', async () => {
    // Joining goes through shareMembershipV1, never a client write.
    await assertFails(join(asTeacher()));
    await assertSucceeds(rename(asTeacher()));
    await assertSucceeds(rename(asViewAs({ ro: false })));
    await assertSucceeds(
      deleteDoc(
        doc(asViewAs({ ro: false }).firestore(), 'shared_boards/share-mine')
      )
    );
  });
});

describe('admin powers under a view-as token', () => {
  it('a real admin still writes admin settings', async () => {
    const db = asAdmin().firestore();
    await assertSucceeds(
      setDoc(doc(db, 'admin_settings/app_settings'), { a: 1 })
    );
  });

  it('only a super admin flips the view-as switch', async () => {
    await assertFails(
      setDoc(doc(asAdmin().firestore(), 'admin_settings/view_as'), {
        enabled: true,
      })
    );
    await assertSucceeds(
      setDoc(doc(asBoss().firestore(), 'admin_settings/view_as'), {
        enabled: false,
      })
    );
  });

  it('an admin target reads admin settings but cannot write them', async () => {
    const db = asViewAsAdmin().firestore();
    await assertSucceeds(getDoc(doc(db, 'admin_settings/view_as')));
    await assertFails(
      setDoc(doc(db, 'admin_settings/app_settings'), { enabled: false })
    );
  });

  it('an admin target cannot write admin settings even if the claim says unlocked', async () => {
    const db = asViewAsAdmin({ ro: false }).firestore();
    await assertFails(
      setDoc(doc(db, 'admin_settings/app_settings'), { enabled: false })
    );
  });

  it('an ended admin target cannot read admin settings', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `view_as_sessions/${SID}`), {
        endedAt: serverTimestamp(),
      });
    });
    await assertFails(
      getDoc(doc(asViewAsAdmin().firestore(), 'admin_settings/view_as'))
    );
  });

  it('an expired admin target cannot read admin settings', async () => {
    const db = asViewAsAdmin({ exp: PAST() }).firestore();
    await assertFails(getDoc(doc(db, 'admin_settings/view_as')));
  });

  it('a super admin target cannot change org members', async () => {
    const db = testEnv
      .authenticatedContext(
        BOSS_UID,
        token(BOSS_EMAIL, claim({ adminTarget: true, ro: false }))
      )
      .firestore();
    await assertFails(
      setDoc(doc(db, `organizations/orono/members/${TEACHER_EMAIL}`), {
        roleId: 'super_admin',
      })
    );
  });
});

describe('org admin roles under a view-as token', () => {
  it('a domain admin target cannot use its org admin write powers', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `organizations/orono/members/${TEACHER_EMAIL}`),
        {
          roleId: 'domain_admin',
          buildingIds: ['high'],
          status: 'active',
        }
      );
    });
    const testClass = 'organizations/orono/testClasses/mock-1';
    await assertSucceeds(
      setDoc(doc(asTeacher().firestore(), testClass), { name: 'Mock' })
    );
    await assertFails(
      setDoc(doc(asViewAs({ ro: false }).firestore(), testClass), {
        name: 'Mock 2',
      })
    );
  });

  it('a building admin target reads org analytics only while the session is live', async () => {
    const analytics = 'organizations/orono/analytics/latest';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `organizations/orono/members/${TEACHER_EMAIL}`), {
        roleId: 'building_admin',
        buildingIds: ['high'],
        status: 'active',
      });
      await setDoc(doc(db, analytics), { users: 1 });
    });
    await assertSucceeds(getDoc(doc(asTeacher().firestore(), analytics)));
    await assertSucceeds(
      getDoc(doc(asViewAs({ adminTarget: true }).firestore(), analytics))
    );
    await assertFails(
      getDoc(
        doc(asViewAs({ adminTarget: true, exp: PAST() }).firestore(), analytics)
      )
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `view_as_sessions/${SID}`), {
        endedAt: serverTimestamp(),
      });
    });
    await assertFails(
      getDoc(doc(asViewAs({ adminTarget: true }).firestore(), analytics))
    );
  });
});

describe('view_as_sessions', () => {
  it('super admins read; teachers and plain admins do not', async () => {
    await assertSucceeds(
      getDoc(doc(asBoss().firestore(), `view_as_sessions/${SID}`))
    );
    await assertSucceeds(
      getDocs(collection(asBoss().firestore(), 'view_as_sessions'))
    );
    await assertFails(
      getDoc(doc(asTeacher().firestore(), `view_as_sessions/${SID}`))
    );
    await assertFails(
      getDoc(doc(asAdmin().firestore(), `view_as_sessions/${SID}`))
    );
    await assertFails(
      getDoc(doc(asViewAs().firestore(), `view_as_sessions/${SID}`))
    );
  });

  it('nobody writes from a client, super admins included', async () => {
    await assertFails(
      setDoc(doc(asBoss().firestore(), 'view_as_sessions/s2'), {
        by: BOSS_EMAIL,
      })
    );
    await assertFails(
      setDoc(doc(asBoss().firestore(), `view_as_sessions/${SID}`), {
        unlocked: true,
      })
    );
    await assertFails(
      deleteDoc(doc(asBoss().firestore(), `view_as_sessions/${SID}`))
    );
    await assertFails(
      setDoc(
        doc(asViewAs({ ro: false }).firestore(), `view_as_sessions/${SID}`),
        { unlocked: true }
      )
    );
  });
});

describe('admin_audit_log from a view-as tab', () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    action: 'view_as_save',
    sid: SID,
    email: BOSS_EMAIL,
    targetEmail: TEACHER_EMAIL,
    targetUid: TEACHER_UID,
    path: `users/${TEACHER_UID}/userProfile/profile`,
    before: { a: 1 },
    after: { a: 2 },
    timestamp: serverTimestamp(),
    ...over,
  });
  const log = (ctx: ReturnType<typeof asViewAs>) =>
    collection(ctx.firestore(), 'admin_audit_log');

  it('an unlocked tab logs its own save, approval and outward action', async () => {
    for (const action of [
      'view_as_save',
      'view_as_approve',
      'view_as_outward',
    ]) {
      await assertSucceeds(
        addDoc(log(asViewAs({ ro: false })), entry({ action }))
      );
    }
  });

  it('refuses a read-only or expired tab', async () => {
    await assertFails(addDoc(log(asViewAs()), entry()));
    await assertFails(
      addDoc(log(asViewAs({ ro: false, exp: PAST() })), entry())
    );
  });

  it('refuses lifecycle entries, which only the server writes', async () => {
    for (const action of [
      'view_as_start',
      'view_as_unlock',
      'view_as_end',
      'view_as_revert',
      'user_account_deleted',
    ]) {
      await assertFails(
        addDoc(log(asViewAs({ ro: false })), entry({ action }))
      );
    }
  });

  it('refuses an entry whose identity does not match the claim', async () => {
    const tab = asViewAs({ ro: false });
    await assertFails(addDoc(log(tab), entry({ sid: 'other' })));
    await assertFails(
      addDoc(log(tab), entry({ email: 'someone@orono.k12.mn.us' }))
    );
    await assertFails(addDoc(log(tab), entry({ targetUid: 'other-uid' })));
    await assertFails(
      addDoc(log(tab), entry({ targetEmail: 'x@orono.k12.mn.us' }))
    );
    await assertFails(addDoc(log(tab), entry({ timestamp: 5 })));
    await assertFails(addDoc(log(tab), entry({ extra: true })));
  });

  it('a teacher without the claim cannot log, and view-as tabs cannot read or edit the log', async () => {
    await assertFails(addDoc(log(asTeacher()), entry()));
    await assertFails(
      getDoc(
        doc(asViewAs({ ro: false }).firestore(), 'admin_audit_log/existing')
      )
    );
    await assertFails(
      setDoc(
        doc(asViewAs({ ro: false }).firestore(), 'admin_audit_log/existing'),
        { action: 'y' }
      )
    );
  });

  it('admins still read and append the log', async () => {
    await assertSucceeds(
      getDoc(doc(asAdmin().firestore(), 'admin_audit_log/existing'))
    );
    await assertSucceeds(
      addDoc(collection(asAdmin().firestore(), 'admin_audit_log'), {
        action: 'settings_changed',
      })
    );
  });
});

describe('storage under a view-as token', () => {
  const path = `users/${TEACHER_UID}/stickers/a.png`;
  const put = (ctx: ReturnType<typeof asViewAs>) =>
    uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), {
      contentType: 'image/png',
    });

  it('the real teacher uploads', async () => {
    await assertSucceeds(put(asTeacher()));
  });

  it('read-only reads but cannot upload; unlocked uploads; expired cannot', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), {
        contentType: 'image/png',
      });
    });
    await assertSucceeds(getBytes(ref(asViewAs().storage(), path)));
    await assertFails(put(asViewAs()));
    await assertSucceeds(put(asViewAs({ ro: false })));
    await assertFails(put(asViewAs({ ro: false, exp: PAST() })));
    await assertFails(getBytes(ref(asViewAs({ exp: PAST() }).storage(), path)));
  });

  // The view-as guard sits ahead of the admin lookup, so admin powers never write.
  it("an admin target cannot write another user's files", async () => {
    const other = `users/${TEACHER_UID}/backgrounds/b.png`;
    await assertFails(
      uploadBytes(
        ref(asViewAsAdmin({ ro: false }).storage(), other),
        new Uint8Array(8),
        { contentType: 'image/png' }
      )
    );
  });
});

describe('storage writes once View as has ended', () => {
  const sticker = `users/${TEACHER_UID}/stickers/a.png`;
  // Crops are create-only, so each case writes its own scan.
  const crop = (scan: string) =>
    `paper_written_crops/${TEACHER_UID}/${scan}/1/a.webp`;
  const wall = `${TEACHER_UID}_wall`;
  const wallMedia = `activity_wall_media/${wall}/${TEACHER_UID}/a.png`;
  type Ctx = ReturnType<typeof asViewAs>;
  const put = (ctx: Ctx, path: string, contentType = 'image/png') =>
    uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), { contentType });
  const seedFile = (path: string, contentType = 'image/png') =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), {
        contentType,
      });
    });
  const endSession = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `view_as_sessions/${SID}`), {
        endedAt: Date.now(),
      });
    });

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await seedDistrictStaff(db, [TEACHER_EMAIL]);
      await setDoc(doc(db, `activity_wall_sessions/${wall}`), {
        layout: 'grid',
        allowedTypes: { photo: true },
      });
    });
  });

  it('a live unlocked tab uploads and deletes the target files', async () => {
    const live = asViewAs({ ro: false });
    await assertSucceeds(put(live, sticker));
    await assertSucceeds(deleteObject(ref(live.storage(), sticker)));
    await assertSucceeds(put(live, crop('scan-1'), 'image/webp'));
    await assertSucceeds(put(live, wallMedia));
    await assertSucceeds(deleteObject(ref(live.storage(), wallMedia)));
  });

  it('an ended unlocked tab can no longer upload or delete', async () => {
    await seedFile(sticker);
    await seedFile(wallMedia);
    await endSession();
    const ended = asViewAs({ ro: false });
    await assertFails(put(ended, `users/${TEACHER_UID}/stickers/b.png`));
    await assertFails(deleteObject(ref(ended.storage(), sticker)));
    await assertFails(put(ended, crop('scan-2'), 'image/webp'));
    await assertFails(
      put(ended, `activity_wall_media/${wall}/${TEACHER_UID}/b.png`)
    );
    await assertFails(deleteObject(ref(ended.storage(), wallMedia)));
  });

  it('the real teacher still writes after the session ends', async () => {
    await endSession();
    await assertSucceeds(put(asTeacher(), sticker));
    await assertSucceeds(deleteObject(ref(asTeacher().storage(), sticker)));
    await assertSucceeds(put(asTeacher(), crop('scan-3'), 'image/webp'));
    await assertSucceeds(put(asTeacher(), wallMedia));
  });
});

// These rules already read two Firestore docs, so the session read would be a third: View as never writes there.
describe('storage paths at the two-read cap', () => {
  const plcAudio = 'plc_meeting_audio/plc-1/rec-1/0/0.webm';
  const quizMedia = 'quiz_response_media/qs-1/resp-1/a.webm';
  const run = `${TEACHER_UID}_p1`;
  const projectFile = `project_uploads/${run}/g1/u1/a.png`;
  type Ctx = ReturnType<typeof asViewAs>;
  const put = (ctx: Ctx, path: string, contentType: string) =>
    uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), { contentType });

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'plcs/plc-1'), {
        memberUids: [TEACHER_UID],
        members: { [TEACHER_UID]: { role: 'member' } },
      });
      await setDoc(doc(db, 'plcs/plc-1/recordings/rec-1'), {
        recorderUid: TEACHER_UID,
      });
      await setDoc(doc(db, 'quiz_sessions/qs-1'), { teacherUid: TEACHER_UID });
      await setDoc(doc(db, `project_runs/${run}`), {
        teacherUid: TEACHER_UID,
        acceptingUpdates: true,
      });
      await uploadBytes(ref(ctx.storage(), quizMedia), new Uint8Array(8), {
        contentType: 'audio/webm',
      });
    });
  });

  it('the real teacher writes', async () => {
    await assertSucceeds(put(asTeacher(), plcAudio, 'audio/webm'));
    await assertSucceeds(put(asTeacher(), projectFile, 'image/png'));
    await assertSucceeds(deleteObject(ref(asTeacher().storage(), quizMedia)));
  });

  it('a live unlocked View as tab does not', async () => {
    const live = asViewAs({ ro: false });
    await assertFails(put(live, plcAudio, 'audio/webm'));
    await assertFails(put(live, projectFile, 'image/png'));
    await assertFails(deleteObject(ref(live.storage(), quizMedia)));
  });
});

// The view_as read, the wall and the post check would be three reads, so View as never posts media on another teacher's wall.
describe("View as on another teacher's wall", () => {
  const wall = 'other-uid_wall';
  const mine = `activity_wall_media/${wall}/${TEACHER_UID}__p1/a.png`;
  type Ctx = ReturnType<typeof asViewAs>;
  const put = (ctx: Ctx, path: string) =>
    uploadBytes(ref(ctx.storage(), path), new Uint8Array(8), {
      contentType: 'image/png',
    });
  const seedPost = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), mine), new Uint8Array(8), {
        contentType: 'image/png',
      });
      await setDoc(
        doc(
          ctx.firestore(),
          `activity_wall_sessions/${wall}/submissions/${TEACHER_UID}__p1`
        ),
        { status: 'approved' }
      );
    });

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `activity_wall_sessions/${wall}`), {
        layout: 'grid',
        allowGuests: true,
        allowStudentDelete: true,
        allowedTypes: { photo: true },
      });
    });
  });

  it('the real teacher posts media as a guest', async () => {
    await assertSucceeds(put(asTeacher(), mine));
  });

  it('a live unlocked tab cannot', async () => {
    await assertFails(put(asViewAs({ ro: false }), mine));
  });

  it('a live unlocked tab rolls back an object with no post yet', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), mine), new Uint8Array(8), {
        contentType: 'image/png',
      });
    });
    await assertSucceeds(
      deleteObject(ref(asViewAs({ ro: false }).storage(), mine))
    );
  });

  it('only the real teacher deletes media from a written post', async () => {
    await seedPost();
    await assertFails(
      deleteObject(ref(asViewAs({ ro: false }).storage(), mine))
    );
    await assertSucceeds(deleteObject(ref(asTeacher().storage(), mine)));
  });
});

describe('email-keyed self-writes under a view-as token', () => {
  const member = `organizations/orono/members/${TEACHER_EMAIL}`;
  const invite = 'plc_invitations/inv-1';

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, member), {
        email: TEACHER_EMAIL,
        orgId: 'orono',
        roleId: 'teacher',
        status: 'active',
        lastActive: '2026-01-01T00:00:00.000Z',
      });
      await setDoc(doc(db, invite), {
        plcId: 'plc-1',
        inviteeEmailLower: TEACHER_EMAIL,
        invitedByUid: 'lead-uid',
        status: 'pending',
      });
    });
  });

  it('the real teacher stamps lastActive and answers an invite', async () => {
    const db = asTeacher().firestore();
    await assertSucceeds(
      setDoc(
        doc(db, member),
        { lastActive: '2026-10-01T00:00:00.000Z' },
        { merge: true }
      )
    );
    await assertSucceeds(
      setDoc(
        doc(db, invite),
        { status: 'accepted', respondedAt: 1 },
        { merge: true }
      )
    );
  });

  it('read-only reads both but writes neither', async () => {
    const db = asViewAs().firestore();
    await assertSucceeds(getDoc(doc(db, member)));
    await assertSucceeds(getDoc(doc(db, invite)));
    await assertFails(
      setDoc(
        doc(db, member),
        { lastActive: '2026-10-01T00:00:00.000Z' },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(db, invite),
        { status: 'accepted', respondedAt: 1 },
        { merge: true }
      )
    );
  });

  it('expired cannot stamp lastActive even unlocked', async () => {
    const db = asViewAs({ ro: false, exp: PAST() }).firestore();
    await assertFails(
      setDoc(
        doc(db, member),
        { lastActive: '2026-10-01T00:00:00.000Z' },
        { merge: true }
      )
    );
  });
});
