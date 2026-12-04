// Shares and tours hardening (Claude Security batch R2): share hosts, admin edits, re-created ids, tour links, tour snapshots and PIN-open sessions.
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
import { STUDENT_GOOGLE_EMAIL, seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-shares-tours-r2';
const HOST = 'host-r2';
const HOST_EMAIL = 'host-r2@orono.k12.mn.us';
const SUB = 'sub-r2';
const SUB_EMAIL = 'sub-r2@orono.k12.mn.us';
const SITE_ADMIN_EMAIL = 'site-admin-r2@orono.k12.mn.us';
const BUILDING_ADMIN_EMAIL = 'building-admin-r2@orono.k12.mn.us';
const AUTHOR_EMAIL = 'author-r2@orono.k12.mn.us';
const SHARE = 'shared_collections/share-r2';
const FUTURE = 4_000_000_000_000;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let env: RulesTestEnvironment;

const google = (uid: string, email: string, extra = {}) =>
  env
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...extra,
    })
    .firestore();
const host = () => google(HOST, HOST_EMAIL);
const sub = () => google(SUB, SUB_EMAIL);
const siteAdmin = () => google('site-admin-r2', SITE_ADMIN_EMAIL);
const buildingAdmin = () => google('building-admin-r2', BUILDING_ADMIN_EMAIL);
const author = () => google('author-r2', AUTHOR_EMAIL);
const domainStudent = () => google('domain-kid-r2', STUDENT_GOOGLE_EMAIL);
const ssoStudent = () =>
  env
    .authenticatedContext('sso-kid-r2', {
      studentRole: true,
      classIds: ['class-r2'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const anon = (uid = 'anon-r2') =>
  env
    .authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } })
    .firestore();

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
    const db = c.firestore();
    await seedDistrictStaff(db, [
      HOST_EMAIL,
      SUB_EMAIL,
      SITE_ADMIN_EMAIL,
      BUILDING_ADMIN_EMAIL,
      AUTHOR_EMAIL,
    ]);
    await setDoc(doc(db, `admins/${SITE_ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, `admins/${BUILDING_ADMIN_EMAIL}`), {
      source: 'organizationMembersSync',
      orgId: 'orono',
      roleId: 'building_admin',
    });
    await setDoc(doc(db, `tour_authors/${AUTHOR_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, 'admin_settings/sub_launch_as_teacher'), {
      enabled: true,
    });
  });
});

const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), path), data);
  });

const copyShare = (hostUid = HOST) => ({
  hostUid,
  boardIds: ['b1'],
  collection: { name: 'Week 1' },
  intendedMode: 'copy',
});
const subShare = (extra: Record<string, unknown> = {}) => ({
  ...copyShare(),
  intendedMode: 'substitute',
  buildingId: 'ohs',
  expiresAt: Date.now() + 86_400_000,
  subEmails: [SUB_EMAIL],
  ...extra,
});

describe('copy and notebook shares come from staff (Eyh2)', () => {
  it('lets district staff create a copy share and read it back', async () => {
    await assertSucceeds(setDoc(doc(host(), SHARE), copyShare()));
    await assertSucceeds(getDoc(doc(host(), SHARE)));
  });

  it('refuses anonymous, student and non-staff district accounts', async () => {
    await assertFails(setDoc(doc(anon(), SHARE), copyShare('anon-r2')));
    await assertFails(
      setDoc(doc(ssoStudent(), SHARE), copyShare('sso-kid-r2'))
    );
    await assertFails(
      setDoc(doc(domainStudent(), SHARE), copyShare('domain-kid-r2'))
    );
  });

  const notebook = (originalAuthor: string, extra = {}) => ({
    title: 'Fractions',
    pageUrls: ['https://firebasestorage.googleapis.com/p0'],
    assetUrls: [],
    originalAuthor,
    sharedAt: 1,
    ...extra,
  });

  it('lets staff share a notebook that anyone signed in can read', async () => {
    await assertSucceeds(
      setDoc(doc(host(), 'shared_notebooks/n1'), notebook(HOST))
    );
    await assertSucceeds(getDoc(doc(sub(), 'shared_notebooks/n1')));
  });

  it('refuses a notebook share from a student or with extra fields', async () => {
    await assertFails(
      setDoc(doc(anon(), 'shared_notebooks/n1'), notebook('anon-r2'))
    );
    await assertFails(
      setDoc(doc(ssoStudent(), 'shared_notebooks/n1'), notebook('sso-kid-r2'))
    );
    await assertFails(
      setDoc(
        doc(domainStudent(), 'shared_notebooks/n1'),
        notebook('domain-kid-r2')
      )
    );
    await assertFails(
      setDoc(
        doc(host(), 'shared_notebooks/n1'),
        notebook(HOST, { hostDisplayName: 'Principal' })
      )
    );
  });
});

describe('another host’s substitute share (6D69)', () => {
  beforeEach(() => seed(SHARE, subShare()));

  it('lets the host retarget their own share', async () => {
    await assertSucceeds(
      updateDoc(doc(host(), SHARE), { subEmails: [SUB_EMAIL, HOST_EMAIL] })
    );
  });

  it('refuses a building admin any change, delete or list', async () => {
    await assertFails(
      updateDoc(doc(buildingAdmin(), SHARE), {
        subEmails: [BUILDING_ADMIN_EMAIL],
      })
    );
    await assertFails(
      updateDoc(doc(buildingAdmin(), SHARE), { expiresAt: Date.now() - 1 })
    );
    await assertFails(deleteDoc(doc(buildingAdmin(), SHARE)));
    await assertFails(
      getDocs(
        query(
          collection(buildingAdmin(), 'shared_collections'),
          where('hostUid', '==', HOST)
        )
      )
    );
  });

  it('refuses a site admin anything but ending it', async () => {
    const admin = siteAdmin();
    await assertFails(
      updateDoc(doc(admin, SHARE), { subEmails: [SITE_ADMIN_EMAIL] })
    );
    await assertFails(updateDoc(doc(admin, SHARE), { namesFileId: 'f1' }));
    await assertFails(
      updateDoc(doc(admin, SHARE), {
        sharedRosters: [{ id: 'r1', name: 'P1' }],
      })
    );
    await assertFails(
      updateDoc(doc(admin, SHARE), { driveGrants: [{ fileId: 'f1' }] })
    );
    await assertFails(
      updateDoc(doc(admin, SHARE), { expiresAt: Date.now() + 2 * 86_400_000 })
    );
    await assertSucceeds(
      updateDoc(doc(admin, SHARE), {
        expiresAt: Date.now() - 1,
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(getDoc(doc(admin, SHARE)));
    await assertSucceeds(
      getDocs(
        query(
          collection(admin, 'shared_collections'),
          where('hostUid', '==', HOST)
        )
      )
    );
    await assertSucceeds(deleteDoc(doc(admin, SHARE)));
  });
});

describe('a share id the sweep is still reaping (JNzN)', () => {
  it('refuses a new share over leftovers, then allows it once reaped', async () => {
    await seed(`${SHARE}/keys/k1`, { kind: 'quiz', payload: {} });
    await seed('sub_share_pending_reaps/share-r2', { markedAt: 1 });
    await assertFails(setDoc(doc(sub(), SHARE), { ...copyShare(SUB) }));
    await assertFails(getDoc(doc(sub(), `${SHARE}/keys/k1`)));
    await env.withSecurityRulesDisabled(async (c) => {
      await deleteDoc(doc(c.firestore(), 'sub_share_pending_reaps/share-r2'));
      await deleteDoc(doc(c.firestore(), `${SHARE}/keys/k1`));
    });
    await assertSucceeds(setDoc(doc(sub(), SHARE), { ...copyShare(SUB) }));
  });
});

describe('a sub monitor read needs the run teacher’s own share (LhHD)', () => {
  const RUN = 'quiz_sessions/run-r2';
  const FOCUS = 'focus_sessions/focus-r2';
  beforeEach(async () => {
    await seed(RUN, {
      teacherUid: HOST,
      status: 'active',
      classIds: [],
      subMonitorUids: [SUB],
      subMonitorUntil: FUTURE,
      launchedBy: { uid: SUB, email: SUB_EMAIL, shareId: 'share-r2' },
    });
    await seed(`${RUN}/responses/kid-1`, { studentUid: 'kid-1', answers: [] });
    await seed(FOCUS, {
      teacherUids: [HOST],
      subMonitorUids: [SUB],
      subMonitorUntil: FUTURE,
      subMonitorShares: { [SUB]: 'share-r2' },
    });
    await seed(`${FOCUS}/students/kid-1`, { name: 'Kid' });
  });

  it('lets the sub read while the host’s share is live', async () => {
    await seed(SHARE, subShare());
    await assertSucceeds(getDoc(doc(sub(), `${RUN}/responses/kid-1`)));
    await assertSucceeds(getDoc(doc(sub(), FOCUS)));
    await assertSucceeds(getDoc(doc(sub(), `${FOCUS}/students/kid-1`)));
  });

  it('refuses the sub once the share is re-created under another host', async () => {
    await seed(SHARE, subShare({ hostUid: SUB }));
    await assertFails(getDoc(doc(sub(), `${RUN}/responses/kid-1`)));
    await assertFails(getDoc(doc(sub(), FOCUS)));
    await assertFails(getDoc(doc(sub(), `${FOCUS}/students/kid-1`)));
  });

  it('refuses the sub once the share is deleted', async () => {
    await assertFails(getDoc(doc(sub(), `${RUN}/responses/kid-1`)));
  });
});

describe('a tour author switching a link off (Qd457)', () => {
  const LINK = 'admin_settings/tour_public_links/tours/t1';
  const record = (extra: Record<string, unknown> = {}) => ({
    token: 'a'.repeat(32),
    fingerprint: 'f',
    kind: 'web',
    confirmedBy: 'someone@orono.k12.mn.us',
    confirmedAt: 1,
    pictures: {},
    ...extra,
  });

  it('accepts a well-formed off marker and reads the record', async () => {
    await seed(LINK, record());
    await assertSucceeds(
      updateDoc(doc(author(), LINK), { off: { reason: 'admin', at: 2 } })
    );
    await assertSucceeds(getDoc(doc(author(), LINK)));
  });

  it('refuses an off value the server would not read as off', async () => {
    for (const kind of ['web', 'live']) {
      await seed(LINK, record({ kind }));
      for (const off of [
        true,
        1,
        'off',
        [],
        {},
        { reason: 'admin' },
        { reason: 'nope', at: 2 },
        { reason: 'admin', at: '2' },
        { reason: 'admin', at: 2, extra: 1 },
      ])
        await assertFails(updateDoc(doc(author(), LINK), { off }));
    }
  });

  it('refuses replacing an off marker with a malformed one', async () => {
    await seed(LINK, record({ off: { reason: 'pictures', at: 1 } }));
    await assertFails(updateDoc(doc(author(), LINK), { off: true }));
    await assertSucceeds(
      updateDoc(doc(author(), LINK), { off: { reason: 'admin', at: 2 } })
    );
  });
});

describe('a tour author publishing at a live tour’s id (TnVMZ)', () => {
  const TOURS = 'building_guided_learning_tours';
  const snap = (surface: string) => ({
    set: { id: 'x', title: 'T', steps: [] },
    publishedAt: 1,
    publishedBy: 'author-r2',
    surface,
  });

  it('publishes only where a web tour draft exists', async () => {
    await seed('building_web_tours/web-1', { authorUid: 'author-r2' });
    await assertSucceeds(setDoc(doc(author(), `${TOURS}/web-1`), snap('web')));
    await assertSucceeds(getDoc(doc(author(), `${TOURS}/web-1`)));
    await seed('building_guided_learning/live-1', { title: 'Live' });
    await assertFails(setDoc(doc(author(), `${TOURS}/live-1`), snap('web')));
    await assertFails(setDoc(doc(author(), `${TOURS}/none`), snap('web')));
  });

  it('lets an admin replace a squatted snapshot, never an author', async () => {
    await seed(`${TOURS}/live-1`, snap('web'));
    await assertFails(
      setDoc(doc(author(), `${TOURS}/live-1`), snap('spartboard'))
    );
    await assertSucceeds(
      setDoc(doc(siteAdmin(), `${TOURS}/live-1`), snap('spartboard'))
    );
  });
});

describe('a session with a ClassLink class is never PIN-open (N4wfY)', () => {
  const QUIZ = 'quiz_sessions/sub-run-r2';
  const session = (extra: Record<string, unknown> = {}) => ({
    teacherUid: HOST,
    status: 'active',
    code: 'R2CODE',
    sessionMode: 'student',
    classIds: ['class-r2'],
    periodNames: ['Period 1'],
    ...extra,
  });
  const join = (pin: string) => ({
    studentUid: 'anon-r2',
    joinedAt: Date.now(),
    status: 'joined',
    answers: [],
    score: null,
    submittedAt: null,
    completedAttempts: 0,
    preSyncVersion: 0,
    pin,
    classPeriod: 'Period 1',
  });

  it('refuses a sign-in-length PIN at the anonymous key without rosterIds', async () => {
    await seed(QUIZ, session());
    const key = `${QUIZ}/responses/pin-period_1-123456`;
    await assertFails(setDoc(doc(anon(), key), join('123456')));
    await assertFails(getDoc(doc(anon(), key)));
  });

  it('still seats a short PIN, and refuses a retired one', async () => {
    await seed(QUIZ, session());
    const key = `${QUIZ}/responses/pin-period_1-07`;
    await assertSucceeds(setDoc(doc(anon(), key), join('07')));
    await assertSucceeds(getDoc(doc(anon(), key)));
    await seed(`users/${HOST}/retired_pins/period_1__08`, {
      rosterIds: ['roster-r2'],
    });
    await seed(QUIZ, session({ rosterIds: ['roster-r2'] }));
    await assertFails(
      setDoc(doc(anon('anon-r2b'), `${QUIZ}/responses/pin-period_1-08`), {
        ...join('08'),
        studentUid: 'anon-r2b',
      })
    );
  });

  it('keeps a session with no class PIN-open', async () => {
    await seed(QUIZ, session({ classIds: [] }));
    const key = `${QUIZ}/responses/pin-period_1-123456`;
    await assertSucceeds(setDoc(doc(anon(), key), join('123456')));
    await assertSucceeds(getDoc(doc(anon(), key)));
  });
});
