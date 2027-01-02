import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  collection,
  doc,
  writeBatch,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid-1';
const OTHER_TEACHER_UID = 'teacher-uid-2';
const STUDENT_UID = 'student-uid-1';
const DASHBOARD_ID = 'dash-1';
const WIDGET_ID = 'drawing-widget-1';
const PAGE_ID = 'page-1';
const OBJECT_ID = 'object-1';

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asOtherTeacher = () =>
  testEnv
    .authenticatedContext(OTHER_TEACHER_UID, {
      email: 'other.teacher@school.edu',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudentRole = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: '',
      studentRole: true,
      classIds: ['class-A'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asUnauth = () => testEnv.unauthenticatedContext().firestore();

const pagePath = (uid: string) =>
  `users/${uid}/dashboards/${DASHBOARD_ID}/drawings/${WIDGET_ID}/pages/${PAGE_ID}`;
const objectPath = (uid: string) =>
  `users/${uid}/dashboards/${DASHBOARD_ID}/drawings/${WIDGET_ID}/pages/${PAGE_ID}/objects/${OBJECT_ID}`;

const pageDocFields = () => ({ background: 'blank' });
const objectDocFields = () => ({
  id: OBJECT_ID,
  kind: 'path',
  z: 0,
  color: '#000',
  width: 4,
  points: [
    { x: 0, y: 0 },
    { x: 10, y: 10 },
  ],
});

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), pagePath(TEACHER_UID)), pageDocFields());
    await setDoc(
      doc(ctx.firestore(), objectPath(TEACHER_UID)),
      objectDocFields()
    );
  });
});

describe('/users/{uid}/dashboards/{id}/drawings/{wid}/pages/{pid}', () => {
  it('owner can read their own page metadata', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), pagePath(TEACHER_UID))));
  });

  it('owner can write their own page metadata', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), pagePath(TEACHER_UID)), { background: 'grid' })
    );
  });

  it('owner can delete their own page metadata', async () => {
    await assertSucceeds(deleteDoc(doc(asTeacher(), pagePath(TEACHER_UID))));
  });

  it('another user cannot read the page metadata', async () => {
    await assertFails(getDoc(doc(asOtherTeacher(), pagePath(TEACHER_UID))));
  });

  it('another user cannot write the page metadata', async () => {
    await assertFails(
      setDoc(doc(asOtherTeacher(), pagePath(TEACHER_UID)), pageDocFields())
    );
  });

  it('another user cannot delete the page metadata', async () => {
    await assertFails(deleteDoc(doc(asOtherTeacher(), pagePath(TEACHER_UID))));
  });

  it('studentRole user cannot read the page metadata even under their own uid', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), pagePath(STUDENT_UID)),
        pageDocFields()
      );
    });
    await assertFails(getDoc(doc(asStudentRole(), pagePath(STUDENT_UID))));
  });

  it('studentRole user cannot write the page metadata under their own uid', async () => {
    await assertFails(
      setDoc(doc(asStudentRole(), pagePath(STUDENT_UID)), pageDocFields())
    );
  });

  it('unauthenticated caller cannot read the page metadata', async () => {
    await assertFails(getDoc(doc(asUnauth(), pagePath(TEACHER_UID))));
  });

  it('unauthenticated caller cannot write the page metadata', async () => {
    await assertFails(
      setDoc(doc(asUnauth(), pagePath(TEACHER_UID)), pageDocFields())
    );
  });
});

describe('/users/{uid}/dashboards/{id}/drawings/{wid}/pages/{pid}/objects/{oid}', () => {
  it('owner can read their own drawing object', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), objectPath(TEACHER_UID))));
  });

  it('owner can write their own drawing object', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), objectPath(TEACHER_UID)), objectDocFields())
    );
  });

  it('owner can delete their own drawing object', async () => {
    await assertSucceeds(deleteDoc(doc(asTeacher(), objectPath(TEACHER_UID))));
  });

  it('another user cannot read the drawing object', async () => {
    await assertFails(getDoc(doc(asOtherTeacher(), objectPath(TEACHER_UID))));
  });

  it('another user cannot write the drawing object', async () => {
    await assertFails(
      setDoc(doc(asOtherTeacher(), objectPath(TEACHER_UID)), objectDocFields())
    );
  });

  it('another user cannot delete the drawing object', async () => {
    await assertFails(
      deleteDoc(doc(asOtherTeacher(), objectPath(TEACHER_UID)))
    );
  });

  it('studentRole user cannot read the drawing object even under their own uid', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), objectPath(STUDENT_UID)),
        objectDocFields()
      );
    });
    await assertFails(getDoc(doc(asStudentRole(), objectPath(STUDENT_UID))));
  });

  it('studentRole user cannot write the drawing object under their own uid', async () => {
    await assertFails(
      setDoc(doc(asStudentRole(), objectPath(STUDENT_UID)), objectDocFields())
    );
  });

  it('unauthenticated caller cannot read the drawing object', async () => {
    await assertFails(getDoc(doc(asUnauth(), objectPath(TEACHER_UID))));
  });

  it('unauthenticated caller cannot write the drawing object', async () => {
    await assertFails(
      setDoc(doc(asUnauth(), objectPath(TEACHER_UID)), objectDocFields())
    );
  });
});

const SHARE_ID = 'share-1';
const MEMBER_UID = 'member-uid-1';

const asMember = () =>
  testEnv
    .authenticatedContext(MEMBER_UID, {
      email: 'member@orono.k12.mn.us',
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const hostDashboardPath = `users/${TEACHER_UID}/dashboards/${DASHBOARD_ID}`;
const pagesPath = `${hostDashboardPath}/drawings/${WIDGET_ID}/pages`;
const objectsPath = `${pagesPath}/${PAGE_ID}/objects`;

const shareDoc = (overrides: Record<string, unknown> = {}) => ({
  originalAuthor: TEACHER_UID,
  intendedMode: 'synced',
  hostDashboardId: DASHBOARD_ID,
  participants: { [MEMBER_UID]: { role: 'collaborator' } },
  ...overrides,
});

const seedShare = async (
  share: Record<string, unknown> | null,
  linkedShareId: string | null = SHARE_ID
) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(
      doc(db, hostDashboardPath),
      linkedShareId ? { name: 'Board', linkedShareId } : { name: 'Board' }
    );
    if (share) await setDoc(doc(db, `shared_boards/${SHARE_ID}`), share);
  });
};

const expectMemberReadDenied = async () => {
  const db = asMember();
  await assertFails(getDoc(doc(db, pagePath(TEACHER_UID))));
  await assertFails(getDoc(doc(db, objectPath(TEACHER_UID))));
  await assertFails(getDocs(collection(db, objectsPath)));
};

describe('drawing pages on a shared board', () => {
  it('a Synced member reads the host pages and objects', async () => {
    await seedShare(shareDoc());
    const db = asMember();
    await assertSucceeds(getDoc(doc(db, pagePath(TEACHER_UID))));
    await assertSucceeds(getDoc(doc(db, objectPath(TEACHER_UID))));
    await assertSucceeds(getDocs(collection(db, pagesPath)));
    await assertSucceeds(getDocs(collection(db, objectsPath)));
  });

  it('a View-Only member reads the host objects', async () => {
    await seedShare(
      shareDoc({
        intendedMode: 'view-only',
        participants: { [MEMBER_UID]: { role: 'viewer' } },
      })
    );
    await assertSucceeds(getDocs(collection(asMember(), objectsPath)));
  });

  it('a teacher outside the share is denied', async () => {
    await seedShare(shareDoc());
    await assertFails(getDoc(doc(asOtherTeacher(), objectPath(TEACHER_UID))));
    await assertFails(getDocs(collection(asOtherTeacher(), objectsPath)));
  });

  it('a removed member is denied', async () => {
    await seedShare(shareDoc());
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `shared_boards/${SHARE_ID}`), {
        participants: {},
      });
    });
    await expectMemberReadDenied();
  });

  it('a share of a different board is denied', async () => {
    await seedShare(shareDoc({ hostDashboardId: 'other-board' }));
    await expectMemberReadDenied();
  });

  it('a share with no board id is denied', async () => {
    const { hostDashboardId: _dropped, ...share } = shareDoc();
    await seedShare(share);
    await expectMemberReadDenied();
  });

  it('a share hosted by someone else is denied', async () => {
    await seedShare(shareDoc({ originalAuthor: OTHER_TEACHER_UID }));
    await expectMemberReadDenied();
  });

  it('a copy or substitute share is denied', async () => {
    await seedShare(shareDoc({ intendedMode: 'copy' }));
    await expectMemberReadDenied();
    await seedShare(shareDoc({ intendedMode: 'substitute' }));
    await expectMemberReadDenied();
  });

  it('an ended share is denied', async () => {
    await seedShare(null);
    await expectMemberReadDenied();
  });

  it('a board that names no share is denied', async () => {
    await seedShare(shareDoc(), null);
    await expectMemberReadDenied();
  });

  it('a collaborator who is not staff cannot write the host pages or objects', async () => {
    await seedShare(shareDoc());
    const db = asMember();
    await assertFails(setDoc(doc(db, pagePath(TEACHER_UID)), pageDocFields()));
    await assertFails(
      updateDoc(doc(db, pagePath(TEACHER_UID)), { background: 'grid' })
    );
    await assertFails(deleteDoc(doc(db, pagePath(TEACHER_UID))));
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), memberObjectPath), memberFields())
    );
    await expectMemberWriteDenied();
  });

  it('a member cannot read the host board doc itself', async () => {
    await seedShare(shareDoc());
    await assertFails(getDoc(doc(asMember(), hostDashboardPath)));
  });
});

const memberOrgPath = 'organizations/orono/members/member@orono.k12.mn.us';
const memberObjectPath = `${objectsPath}/member-object`;
const memberFields = (overrides: Record<string, unknown> = {}) => ({
  ...objectDocFields(),
  id: 'member-object',
  authorUid: MEMBER_UID,
  ...overrides,
});

const seedMember = async (
  share: Record<string, unknown> | null = shareDoc(),
  status = 'active'
) => {
  await seedShare(share);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, memberOrgPath), { status, roleId: 'teacher' });
    await setDoc(doc(db, memberObjectPath), memberFields());
  });
};

const expectMemberWriteDenied = async () => {
  const db = asMember();
  await assertFails(setDoc(doc(db, `${objectsPath}/new`), memberFields()));
  await assertFails(updateDoc(doc(db, memberObjectPath), { color: '#f00' }));
  await assertFails(deleteDoc(doc(db, memberObjectPath)));
};

describe('a collaborator drawing on the host canvas', () => {
  it('adds, changes and removes their own objects', async () => {
    await seedMember();
    const db = asMember();
    await assertSucceeds(setDoc(doc(db, `${objectsPath}/new`), memberFields()));
    await assertSucceeds(
      setDoc(doc(db, memberObjectPath), memberFields({ color: '#f00' }))
    );
    await assertSucceeds(deleteDoc(doc(db, memberObjectPath)));
  });

  it('clears many of their own objects in one batch', async () => {
    await seedMember();
    const ids = Array.from({ length: 60 }, (_, i) => `mine-${i}`);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const seed = writeBatch(ctx.firestore());
      for (const id of ids)
        seed.set(
          doc(ctx.firestore(), `${objectsPath}/${id}`),
          memberFields({ id })
        );
      await seed.commit();
    });
    const db = asMember();
    const batch = writeBatch(db);
    for (const id of ids) batch.delete(doc(db, `${objectsPath}/${id}`));
    await assertSucceeds(batch.commit());
  });

  it('may remove an object the host already cleared', async () => {
    await seedMember();
    await assertSucceeds(
      deleteDoc(doc(asTeacher(), `${objectsPath}/member-object`))
    );
    await assertSucceeds(deleteDoc(doc(asMember(), memberObjectPath)));
  });

  it("cannot touch an object with no author, which is the host's", async () => {
    await seedMember();
    const db = asMember();
    const ref = doc(db, objectPath(TEACHER_UID));
    await assertFails(updateDoc(ref, { color: '#f00' }));
    await assertFails(updateDoc(ref, { authorUid: MEMBER_UID }));
    await assertFails(setDoc(ref, memberFields({ id: OBJECT_ID })));
    await assertFails(deleteDoc(ref));
  });

  it('cannot touch what another collaborator drew', async () => {
    await seedMember();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), objectPath(TEACHER_UID)),
        memberFields({ id: OBJECT_ID, authorUid: OTHER_TEACHER_UID })
      );
    });
    const ref = doc(asMember(), objectPath(TEACHER_UID));
    await assertFails(setDoc(ref, memberFields({ id: OBJECT_ID })));
    await assertFails(deleteDoc(ref));
  });

  it('must store themselves as the author', async () => {
    await seedMember();
    const db = asMember();
    await assertFails(setDoc(doc(db, `${objectsPath}/new`), objectDocFields()));
    await assertFails(
      setDoc(
        doc(db, `${objectsPath}/new`),
        memberFields({ authorUid: TEACHER_UID })
      )
    );
    await assertFails(
      updateDoc(doc(db, memberObjectPath), { authorUid: TEACHER_UID })
    );
  });

  it('cannot write the page itself', async () => {
    await seedMember();
    const db = asMember();
    await assertFails(
      setDoc(doc(db, pagePath(TEACHER_UID)), {
        ...pageDocFields(),
        authorUid: MEMBER_UID,
      })
    );
    await assertFails(deleteDoc(doc(db, pagePath(TEACHER_UID))));
  });

  it('the host changes and removes what a collaborator drew', async () => {
    await seedMember();
    const ref = doc(asTeacher(), memberObjectPath);
    await assertSucceeds(updateDoc(ref, { color: '#f00' }));
    await assertSucceeds(deleteDoc(ref));
  });

  it.each([
    [
      'a viewer',
      shareDoc({ participants: { [MEMBER_UID]: { role: 'viewer' } } }),
    ],
    ['a removed member', shareDoc({ participants: {} })],
    ['a View-Only share', shareDoc({ intendedMode: 'view-only' })],
    ['a substitute share', shareDoc({ intendedMode: 'substitute' })],
    ['a share of a different board', shareDoc({ hostDashboardId: 'other' })],
    [
      'a share hosted by someone else',
      shareDoc({ originalAuthor: OTHER_TEACHER_UID }),
    ],
    ['an ended share', null],
  ])('%s cannot write', async (_label, share) => {
    await seedMember(share);
    await expectMemberWriteDenied();
  });

  it('a deactivated collaborator cannot write', async () => {
    await seedMember(shareDoc(), 'inactive');
    await expectMemberWriteDenied();
  });
});

const OTHER_ORG = 'riverside';
const OTHER_ORG_EMAIL = 'member@riverside.edu';

const otherDistrictDb = (claims: Record<string, unknown> = {}) =>
  testEnv
    .authenticatedContext(MEMBER_UID, {
      email: OTHER_ORG_EMAIL,
      email_verified: true,
      orgId: OTHER_ORG,
      firebase: { sign_in_provider: 'google.com' },
      ...claims,
    })
    .firestore();

const seedOtherDistrict = async (
  share: Record<string, unknown> | null = shareDoc(),
  member: Record<string, unknown> | null = {
    status: 'active',
    roleId: 'teacher',
  }
) => {
  await seedShare(share);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    if (member)
      await setDoc(
        doc(db, `organizations/${OTHER_ORG}/members/${OTHER_ORG_EMAIL}`),
        member
      );
    await setDoc(doc(db, memberObjectPath), memberFields());
  });
};

const expectWritesDenied = async (db: ReturnType<typeof otherDistrictDb>) => {
  await assertFails(setDoc(doc(db, `${objectsPath}/new`), memberFields()));
  await assertFails(updateDoc(doc(db, memberObjectPath), { color: '#f00' }));
  await assertFails(deleteDoc(doc(db, memberObjectPath)));
};

describe("another district's collaborator drawing on the host canvas", () => {
  it('reads the canvas and adds, changes and removes their own objects', async () => {
    await seedOtherDistrict();
    const db = otherDistrictDb();
    await assertSucceeds(getDocs(collection(db, objectsPath)));
    await assertSucceeds(setDoc(doc(db, `${objectsPath}/new`), memberFields()));
    await assertSucceeds(
      updateDoc(doc(db, memberObjectPath), { color: '#f00' })
    );
    await assertSucceeds(deleteDoc(doc(db, memberObjectPath)));
  });

  it("cannot touch the host's objects, another author's objects or the page", async () => {
    await seedOtherDistrict();
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(
        doc(ctx.firestore(), `${objectsPath}/theirs`),
        memberFields({ authorUid: OTHER_TEACHER_UID })
      )
    );
    const db = otherDistrictDb();
    for (const ref of [
      doc(db, objectPath(TEACHER_UID)),
      doc(db, `${objectsPath}/theirs`),
    ]) {
      await assertFails(setDoc(ref, memberFields()));
      await assertFails(deleteDoc(ref));
    }
    await assertFails(
      setDoc(
        doc(db, `${objectsPath}/new`),
        memberFields({ authorUid: TEACHER_UID })
      )
    );
    await assertFails(
      setDoc(doc(db, pagePath(TEACHER_UID)), {
        ...pageDocFields(),
        authorUid: MEMBER_UID,
      })
    );
  });

  it.each([
    [
      'a viewer',
      shareDoc({ participants: { [MEMBER_UID]: { role: 'viewer' } } }),
    ],
    ['a removed or never added teacher', shareDoc({ participants: {} })],
    ['a View-Only share', shareDoc({ intendedMode: 'view-only' })],
    ['an ended share', null],
  ])('%s cannot write', async (_label, share) => {
    await seedOtherDistrict(share);
    await expectWritesDenied(otherDistrictDb());
  });

  it.each([
    ['an inactive member', { status: 'inactive', roleId: 'teacher' }],
    ['a student member', { status: 'active', roleId: 'student' }],
    ['a person with no member record', null],
  ])('%s cannot write', async (_label, member) => {
    await seedOtherDistrict(shareDoc(), member);
    await expectWritesDenied(otherDistrictDb());
  });

  it.each([
    ['a student', { studentRole: true }],
    ['a PIN student', { studentRole: true, pinLogin: true }],
    ['a PIN token with no student claim', { pinLogin: true }],
    ['an unverified email', { email_verified: false }],
    ['a token with no district', { orgId: undefined }],
    ["a token naming a district they don't belong to", { orgId: 'orono' }],
    ['a district with no license', { unlicensed: true }],
    ['a deactivated account', { deactivated: true }],
  ])('%s cannot write', async (_label, claims) => {
    await seedOtherDistrict();
    await expectWritesDenied(otherDistrictDb(claims));
  });

  describe('from a View as tab', () => {
    const seedViewAs = async (session: Record<string, unknown> = {}) => {
      await seedOtherDistrict();
      await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), 'view_as_sessions/s'), {
          targetUid: MEMBER_UID,
          ...session,
        })
      );
    };
    const viewAsDb = (viewAs: Record<string, unknown> = {}) =>
      otherDistrictDb({
        viewAs: { sid: 's', exp: Date.now() + 600_000, ro: false, ...viewAs },
      });

    it('an unlocked, live token writes', async () => {
      await seedViewAs();
      const db = viewAsDb();
      await assertSucceeds(
        setDoc(doc(db, `${objectsPath}/new`), memberFields())
      );
      await assertSucceeds(
        updateDoc(doc(db, memberObjectPath), { color: '#f00' })
      );
      await assertSucceeds(deleteDoc(doc(db, memberObjectPath)));
    });

    it('a token whose session ended cannot write', async () => {
      await seedViewAs({ endedAt: Date.now() });
      await expectWritesDenied(viewAsDb());
    });

    it('a read-only token cannot write', async () => {
      await seedViewAs();
      await expectWritesDenied(viewAsDb({ ro: true }));
    });

    it('an expired token cannot write', async () => {
      await seedViewAs();
      await expectWritesDenied(viewAsDb({ exp: Date.now() - 1000 }));
    });
  });

  it('an anonymous or signed-out caller cannot write', async () => {
    await seedOtherDistrict();
    await expectWritesDenied(
      testEnv
        .authenticatedContext(MEMBER_UID, {
          firebase: { sign_in_provider: 'anonymous' },
        })
        .firestore()
    );
    await expectWritesDenied(asUnauth());
  });
});
