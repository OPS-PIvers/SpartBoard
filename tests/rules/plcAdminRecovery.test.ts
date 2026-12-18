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
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  doc,
  collection,
  query,
  limit,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-plc-admin-recovery';

const ORG_ID = 'org-orono';
const OTHER_ORG_ID = 'org-elsewhere';

const ORG_PLC_ID = 'plc-org-stamped';
const LEGACY_PLC_ID = 'plc-no-org';

const LEAD_UID = 'lead-uid';
const LEAD_EMAIL = 'lead@orono.k12.mn.us';
const MEMBER_UID = 'member-uid';
const MEMBER_EMAIL = 'member@orono.k12.mn.us';
const COLEAD_UID = 'colead-uid';
const COLEAD_EMAIL = 'colead@orono.k12.mn.us';

const ADMIN_UID = 'admin-uid';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const ORG_PEER_UID = 'org-peer-uid';
const ORG_PEER_EMAIL = 'peer@orono.k12.mn.us';
const OTHER_ADMIN_UID = 'other-admin-uid';
const OTHER_ADMIN_EMAIL = 'admin@elsewhere.org';
const INVITEE_UID = 'invitee-uid';
const INVITEE_EMAIL = 'invitee@orono.k12.mn.us';
const SUPER_ADMIN_UID = 'super-admin-uid';
const SUPER_ADMIN_EMAIL = 'super@orono.k12.mn.us';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asLead = () =>
  testEnv.authenticatedContext(LEAD_UID, { email: LEAD_EMAIL }).firestore();
const asMember = () =>
  testEnv.authenticatedContext(MEMBER_UID, { email: MEMBER_EMAIL }).firestore();
const asCoLead = () =>
  testEnv.authenticatedContext(COLEAD_UID, { email: COLEAD_EMAIL }).firestore();
const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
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
const asOrgPeer = () =>
  testEnv
    .authenticatedContext(ORG_PEER_UID, { email: ORG_PEER_EMAIL })
    .firestore();
const asOtherAdmin = () =>
  testEnv
    .authenticatedContext(OTHER_ADMIN_UID, {
      email: OTHER_ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();
const asInvitee = () =>
  testEnv
    .authenticatedContext(INVITEE_UID, {
      email: INVITEE_EMAIL,
      email_verified: true,
    })
    .firestore();

const member = (
  uid: string,
  email: string,
  role: 'lead' | 'coLead' | 'member' | 'viewer'
) => ({
  uid,
  email,
  displayName: email.split('@')[0],
  role,
  joinedAt: 1,
  status: 'active',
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

const orgRoot = () => ({
  name: 'Org-Stamped PLC',
  orgId: ORG_ID,
  buildingId: 'bldg-oms',
  leadUid: LEAD_UID,
  memberUids: [LEAD_UID, MEMBER_UID, COLEAD_UID],
  memberEmails: {
    [LEAD_UID]: LEAD_EMAIL,
    [MEMBER_UID]: MEMBER_EMAIL,
    [COLEAD_UID]: COLEAD_EMAIL,
  },
  members: {
    [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
    [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
    [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
  },
  createdAt: 1,
  updatedAt: 1,
});

const legacyRoot = () => ({
  name: 'Org-less PLC',
  leadUid: LEAD_UID,
  memberUids: [LEAD_UID, MEMBER_UID],
  memberEmails: {
    [LEAD_UID]: LEAD_EMAIL,
    [MEMBER_UID]: MEMBER_EMAIL,
  },
  members: {
    [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
    [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
  },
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
      roleId: 'admin',
    });
    await setDoc(doc(db, `organizations/${ORG_ID}/members/${ORG_PEER_EMAIL}`), {
      roleId: 'staff',
    });
    await setDoc(
      doc(db, `organizations/${OTHER_ORG_ID}/members/${OTHER_ADMIN_EMAIL}`),
      { roleId: 'admin' }
    );
    await setDoc(doc(db, `plcs/${ORG_PLC_ID}`), orgRoot());
    await setDoc(doc(db, `plcs/${LEGACY_PLC_ID}`), legacyRoot());
    await setDoc(doc(db, `organizations/orono/members/${SUPER_ADMIN_EMAIL}`), {
      roleId: 'super_admin',
    });
  });
});

const reassignToMember = (overrides: Record<string, unknown> = {}) => ({
  leadUid: MEMBER_UID,
  members: {
    [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
    [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
    [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
  },
  memberUids: [LEAD_UID, MEMBER_UID, COLEAD_UID],
  memberEmails: {
    [LEAD_UID]: LEAD_EMAIL,
    [MEMBER_UID]: MEMBER_EMAIL,
    [COLEAD_UID]: COLEAD_EMAIL,
  },
  updatedAt: 2,
  ...overrides,
});

describe('plcs/{plcId} — admin reassigns lead (Decision 3.4)', () => {
  it('client write refused (plcMembershipV1 does it): an in-org site admin CAN reassign leadership (leadUid + members lockstep)', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), `plcs/${ORG_PLC_ID}`), reassignToMember())
    );
  });

  it('the reassign keeps the membership SET unchanged', async () => {
    await assertFails(
      updateDoc(
        doc(asAdmin(), `plcs/${ORG_PLC_ID}`),
        reassignToMember({
          members: {
            [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
            [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          },
          memberUids: [LEAD_UID, MEMBER_UID],
          memberEmails: { [LEAD_UID]: LEAD_EMAIL, [MEMBER_UID]: MEMBER_EMAIL },
        })
      )
    );
  });

  it('the admin canNOT smuggle a name change through the reassign branch', async () => {
    await assertFails(
      updateDoc(
        doc(asAdmin(), `plcs/${ORG_PLC_ID}`),
        reassignToMember({ name: 'Renamed by admin' })
      )
    );
  });

  it('the admin canNOT smuggle an orgId change (re-home) through this branch', async () => {
    await assertFails(
      updateDoc(
        doc(asAdmin(), `plcs/${ORG_PLC_ID}`),
        reassignToMember({ orgId: OTHER_ORG_ID })
      )
    );
  });

  it('rejects an admin reassign that leaves TWO leads (old lead not demoted)', async () => {
    await assertFails(
      updateDoc(
        doc(asAdmin(), `plcs/${ORG_PLC_ID}`),
        reassignToMember({
          members: {
            [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
            [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
            [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          },
        })
      )
    );
  });

  it('rejects an admin reassign that leaves ZERO leads (new lead not promoted)', async () => {
    await assertFails(
      updateDoc(
        doc(asAdmin(), `plcs/${ORG_PLC_ID}`),
        reassignToMember({
          members: {
            [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
            [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
            [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          },
        })
      )
    );
  });
});

describe('plcs/{plcId} — admin reassign scoping', () => {
  it('a same-org NON-admin (org peer) canNOT reassign leadership', async () => {
    await assertFails(
      updateDoc(doc(asOrgPeer(), `plcs/${ORG_PLC_ID}`), reassignToMember())
    );
  });

  it('an admin in a DIFFERENT org canNOT reassign leadership', async () => {
    await assertFails(
      updateDoc(doc(asOtherAdmin(), `plcs/${ORG_PLC_ID}`), reassignToMember())
    );
  });

  it('an in-org admin canNOT reassign an org-LESS PLC (no orgId to scope on)', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), `plcs/${LEGACY_PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: { [LEAD_UID]: LEAD_EMAIL, [MEMBER_UID]: MEMBER_EMAIL },
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} — dissolve (delete)', () => {
  it('client write refused (plcSettingsV1 does it): an in-org site admin can no longer dissolve the PLC directly', async () => {
    await assertFails(deleteDoc(doc(asAdmin(), `plcs/${ORG_PLC_ID}`)));
  });

  it('client write refused (plcSettingsV1 does it): the sitting lead can no longer dissolve the PLC directly', async () => {
    await assertFails(deleteDoc(doc(asLead(), `plcs/${ORG_PLC_ID}`)));
  });

  it('a plain member canNOT dissolve the PLC', async () => {
    await assertFails(deleteDoc(doc(asMember(), `plcs/${ORG_PLC_ID}`)));
  });

  it('a same-org NON-admin (org peer) canNOT dissolve the PLC', async () => {
    await assertFails(deleteDoc(doc(asOrgPeer(), `plcs/${ORG_PLC_ID}`)));
  });

  it('an admin in a DIFFERENT org canNOT dissolve the PLC', async () => {
    await assertFails(deleteDoc(doc(asOtherAdmin(), `plcs/${ORG_PLC_ID}`)));
  });

  it('an in-org admin canNOT dissolve an org-LESS PLC (no orgId to scope on)', async () => {
    await assertFails(deleteDoc(doc(asAdmin(), `plcs/${LEGACY_PLC_ID}`)));
  });
});

describe('plcs/{plcId} — member branches unaffected by the admin branch', () => {
  it('client write refused (plcMembershipV1 does it): a sitting lead can STILL transfer leadership (isTransferringPlcLead)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${ORG_PLC_ID}`), reassignToMember())
    );
  });

  it('client write refused (plcMembershipV1 does it): a co-lead can STILL change a member’s role (isChangingMemberRole)', async () => {
    await assertFails(
      updateDoc(doc(asCoLead(), `plcs/${ORG_PLC_ID}`), {
        roleChangeUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'viewer'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): a non-lead member can STILL leave (isLeavingPlc)', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${ORG_PLC_ID}`), {
        memberUids: [LEAD_UID, COLEAD_UID],
        memberEmails: { [LEAD_UID]: LEAD_EMAIL, [COLEAD_UID]: COLEAD_EMAIL },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: {
            ...member(MEMBER_UID, MEMBER_EMAIL, 'member'),
            status: 'removed',
          },
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): an invitee can STILL accept an invite (isAcceptingPlcInvite)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `plc_invitations/${ORG_PLC_ID}_${INVITEE_EMAIL}`),
        {
          plcId: ORG_PLC_ID,
          inviteeEmailLower: INVITEE_EMAIL,
          email: INVITEE_EMAIL,
          invitedBy: LEAD_UID,
          status: 'pending',
          createdAt: 1,
        }
      );
    });
    await assertFails(
      updateDoc(doc(asInvitee(), `plcs/${ORG_PLC_ID}`), {
        memberUids: [LEAD_UID, MEMBER_UID, COLEAD_UID, INVITEE_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [INVITEE_UID]: INVITEE_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [INVITEE_UID]: member(INVITEE_UID, INVITEE_EMAIL, 'member'),
        },
        updatedAt: 2,
      })
    );
  });

  it('an org peer (non-admin) still canNOT write the root via any branch', async () => {
    await assertFails(
      updateDoc(doc(asOrgPeer(), `plcs/${ORG_PLC_ID}`), {
        name: 'Hijacked',
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} — admin READ scoping (PII boundary)', () => {
  it('an in-org site admin CAN read the PLC root (existing support path preserved)', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), `plcs/${ORG_PLC_ID}`)));
  });

  it('an admin in a DIFFERENT org canNOT read the PLC root (member emails/names)', async () => {
    await assertFails(getDoc(doc(asOtherAdmin(), `plcs/${ORG_PLC_ID}`)));
  });

  it('an in-org admin canNOT read an org-LESS PLC (no orgId to scope on)', async () => {
    await assertFails(getDoc(doc(asAdmin(), `plcs/${LEGACY_PLC_ID}`)));
  });

  it('a site-wide super admin CAN run the unfiltered admin "browse all PLCs" list query', async () => {
    await assertSucceeds(
      getDocs(query(collection(asSuperAdmin(), 'plcs'), limit(500)))
    );
  });

  it('an org-scoped (non-super) admin canNOT run the unfiltered admin list query, even though they can read individual in-org docs', async () => {
    await assertFails(
      getDocs(query(collection(asAdmin(), 'plcs'), limit(500)))
    );
  });

  it('an org-scoped (non-super) admin CAN run the orgId-filtered admin list query their own client code sends', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asAdmin(), 'plcs'),
          where('orgId', '==', ORG_ID),
          limit(500)
        )
      )
    );
  });
});
