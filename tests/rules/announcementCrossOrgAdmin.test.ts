import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  doc,
  collection,
  query,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-announcement-cross-org-admin';

const ORG_ID = 'org-orono';
const OTHER_ORG_ID = 'org-elsewhere';

const ORG_ANNOUNCEMENT_ID = 'announcement-org-stamped';
const OTHER_ORG_ANNOUNCEMENT_ID = 'announcement-other-org';
const LEGACY_ANNOUNCEMENT_ID = 'announcement-legacy';
const NULL_ORG_ANNOUNCEMENT_ID = 'announcement-null-org';

const ADMIN_UID = 'admin-uid';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const OTHER_ADMIN_UID = 'other-admin-uid';
const OTHER_ADMIN_EMAIL = 'admin@elsewhere.org';
const TEACHER_UID = 'teacher-uid';
const TEACHER_EMAIL = 'teacher@orono.k12.mn.us';
const SUPER_ADMIN_UID = 'super-admin-uid';
const SUPER_ADMIN_EMAIL = 'super@orono.k12.mn.us';
const MEMBER_ONLY_SUPER_ADMIN_UID = 'member-only-super-admin-uid';
const MEMBER_ONLY_SUPER_ADMIN_EMAIL = 'member-only-super@orono.k12.mn.us';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();
const asOtherAdmin = () =>
  testEnv
    .authenticatedContext(OTHER_ADMIN_UID, {
      email: OTHER_ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();
const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: TEACHER_EMAIL,
      email_verified: true,
    })
    .firestore();
const asSuperAdmin = () =>
  testEnv
    .authenticatedContext(SUPER_ADMIN_UID, {
      email: SUPER_ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();
const asMemberOnlySuperAdmin = () =>
  testEnv
    .authenticatedContext(MEMBER_ONLY_SUPER_ADMIN_UID, {
      email: MEMBER_ONLY_SUPER_ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();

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

const orgAnnouncement = () => ({
  name: 'Org Announcement',
  orgId: ORG_ID,
  isActive: true,
  createdAt: 1,
  updatedAt: 1,
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, `admins/${OTHER_ADMIN_EMAIL}`), {});
    await setDoc(doc(db, `organizations/${ORG_ID}/members/${ADMIN_EMAIL}`), {
      roleId: 'building_admin',
    });
    await setDoc(doc(db, `organizations/${ORG_ID}/members/${TEACHER_EMAIL}`), {
      roleId: 'teacher',
    });
    await setDoc(
      doc(db, `organizations/${OTHER_ORG_ID}/members/${OTHER_ADMIN_EMAIL}`),
      { roleId: 'building_admin' }
    );
    for (const email of [SUPER_ADMIN_EMAIL, MEMBER_ONLY_SUPER_ADMIN_EMAIL]) {
      await setDoc(doc(db, `organizations/orono/members/${email}`), {
        roleId: 'super_admin',
      });
    }
    await setDoc(doc(db, `admins/${SUPER_ADMIN_EMAIL}`), {});

    await setDoc(
      doc(db, `announcements/${ORG_ANNOUNCEMENT_ID}`),
      orgAnnouncement()
    );
    await setDoc(doc(db, `announcements/${OTHER_ORG_ANNOUNCEMENT_ID}`), {
      name: 'Other Org Announcement',
      orgId: OTHER_ORG_ID,
      isActive: true,
      createdAt: 1,
      updatedAt: 1,
    });
    await setDoc(doc(db, `announcements/${LEGACY_ANNOUNCEMENT_ID}`), {
      name: 'Legacy Announcement',
      isActive: true,
      createdAt: 1,
      updatedAt: 1,
    });
    await setDoc(doc(db, `announcements/${NULL_ORG_ANNOUNCEMENT_ID}`), {
      name: 'Explicit Null Org Announcement',
      orgId: null,
      isActive: true,
      createdAt: 1,
      updatedAt: 1,
    });
  });
});

describe('announcements/{id} read — cross-org admin scoping (the leak)', () => {
  it('THE LEAK: a building_admin of a DIFFERENT org canNOT read an org-scoped announcement', async () => {
    await assertFails(
      getDoc(doc(asOtherAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it('a same-org admin CAN still read their own org announcement', async () => {
    await assertSucceeds(
      getDoc(doc(asAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it('a plain same-org teacher CAN still read their own org announcement', async () => {
    await assertSucceeds(
      getDoc(doc(asTeacher(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it('a real super admin CAN read a foreign org announcement', async () => {
    await assertSucceeds(
      getDoc(doc(asSuperAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it('legacy (no orgId) stays readable by any authenticated user', async () => {
    await assertSucceeds(
      getDoc(doc(asOtherAdmin(), `announcements/${LEGACY_ANNOUNCEMENT_ID}`))
    );
    await assertSucceeds(
      getDoc(doc(asTeacher(), `announcements/${LEGACY_ANNOUNCEMENT_ID}`))
    );
  });

  it('explicit orgId:null stays readable by any authenticated user', async () => {
    await assertSucceeds(
      getDoc(doc(asOtherAdmin(), `announcements/${NULL_ORG_ANNOUNCEMENT_ID}`))
    );
  });
});

describe('announcements/{id} write — cross-org admin scoping', () => {
  it('a building_admin of a DIFFERENT org canNOT update another org announcement', async () => {
    await assertFails(
      updateDoc(doc(asOtherAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`), {
        isActive: false,
        updatedAt: 2,
      })
    );
  });

  it('a building_admin of a DIFFERENT org canNOT delete another org announcement', async () => {
    await assertFails(
      deleteDoc(doc(asOtherAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it("a building_admin of a DIFFERENT org canNOT create an announcement stamped with someone else's org", async () => {
    await assertFails(
      setDoc(doc(asOtherAdmin(), `announcements/new-foreign-org`), {
        name: 'Forged',
        orgId: ORG_ID,
        isActive: false,
        createdAt: 1,
        updatedAt: 1,
      })
    );
  });

  it('a same-org admin CAN update their own org announcement', async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`), {
        isActive: false,
        updatedAt: 2,
      })
    );
  });

  it('a same-org admin CAN create an announcement stamped with their own org', async () => {
    await assertSucceeds(
      setDoc(doc(asAdmin(), `announcements/new-own-org`), {
        name: 'New',
        orgId: ORG_ID,
        isActive: false,
        createdAt: 1,
        updatedAt: 1,
      })
    );
  });

  it('a same-org admin CAN delete their own org announcement', async () => {
    await assertSucceeds(
      deleteDoc(doc(asAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it('a same-org admin canNOT re-home their own org announcement to another org', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`), {
        orgId: OTHER_ORG_ID,
        updatedAt: 2,
      })
    );
  });

  it('a same-org (non-super) admin canNOT write a legacy (no orgId) announcement', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), `announcements/${LEGACY_ANNOUNCEMENT_ID}`), {
        isActive: false,
        updatedAt: 2,
      })
    );
  });

  it('a same-org (non-super) admin canNOT create a global (orgId:null) announcement', async () => {
    await assertFails(
      setDoc(doc(asAdmin(), `announcements/new-global`), {
        name: 'Global',
        orgId: null,
        isActive: false,
        createdAt: 1,
        updatedAt: 1,
      })
    );
  });

  it('a real super admin CAN write a legacy (no orgId) announcement', async () => {
    await assertSucceeds(
      updateDoc(
        doc(asSuperAdmin(), `announcements/${LEGACY_ANNOUNCEMENT_ID}`),
        { isActive: false, updatedAt: 2 }
      )
    );
  });

  it('a real super admin CAN update a foreign org-scoped announcement (matches their read access and the manager UI, which gates edit/delete on the unfiltered browse list with no org check)', async () => {
    await assertSucceeds(
      updateDoc(doc(asSuperAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`), {
        isActive: false,
        updatedAt: 2,
      })
    );
  });

  it('a real super admin CAN delete a foreign org-scoped announcement', async () => {
    await assertSucceeds(
      deleteDoc(doc(asSuperAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`))
    );
  });

  it('a plain same-org teacher canNOT write any announcement (not an admin at all)', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), `announcements/${ORG_ANNOUNCEMENT_ID}`), {
        isActive: false,
        updatedAt: 2,
      })
    );
  });

  it('a member-only super admin (no /admins doc) CAN update a foreign org-scoped announcement', async () => {
    await assertSucceeds(
      updateDoc(
        doc(asMemberOnlySuperAdmin(), `announcements/${ORG_ANNOUNCEMENT_ID}`),
        { isActive: false, updatedAt: 2 }
      )
    );
  });

  it('a member-only super admin (no /admins doc) CAN create a global (orgId:null) announcement', async () => {
    await assertSucceeds(
      setDoc(doc(asMemberOnlySuperAdmin(), `announcements/new-member-global`), {
        name: 'Global',
        orgId: null,
        isActive: false,
        createdAt: 1,
        updatedAt: 1,
      })
    );
  });

  it('a member-only super admin (no /admins doc) CAN delete a foreign org-scoped announcement', async () => {
    await assertSucceeds(
      deleteDoc(
        doc(
          asMemberOnlySuperAdmin(),
          `announcements/${OTHER_ORG_ANNOUNCEMENT_ID}`
        )
      )
    );
  });
});

describe('announcements — admin manager list query', () => {
  it('a site-wide super admin CAN run the unfiltered admin "browse all announcements" query', async () => {
    await assertSucceeds(getDocs(collection(asSuperAdmin(), 'announcements')));
  });

  it("an org-scoped (non-super) admin's unfiltered list is denied", async () => {
    await assertFails(getDocs(collection(asAdmin(), 'announcements')));
  });

  it("an org-scoped (non-super) admin's orgId-filtered query — what the fixed client actually sends — excludes the foreign-org doc", async () => {
    const snap = await assertSucceeds(
      getDocs(
        query(
          collection(asAdmin(), 'announcements'),
          where('orgId', '==', ORG_ID)
        )
      )
    );
    const ids = snap.docs.map((d) => d.id).sort();
    expect(ids).toEqual([ORG_ANNOUNCEMENT_ID]);
    expect(ids).not.toContain(OTHER_ORG_ANNOUNCEMENT_ID);
  });
});
