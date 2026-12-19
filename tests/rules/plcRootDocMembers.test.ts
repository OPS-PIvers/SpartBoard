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
  doc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-plc-root-doc-members';
const PLC_ID = 'plc-root-doc-members-test';

const LEAD_UID = 'lead-uid';
const LEAD_EMAIL = 'lead@example.com';
const COLEAD_UID = 'colead-uid';
const COLEAD_EMAIL = 'colead@example.com';
const MEMBER_UID = 'member-uid';
const MEMBER_EMAIL = 'member@example.com';
const VIEWER_UID = 'viewer-uid';
const VIEWER_EMAIL = 'viewer@example.com';
const NON_MEMBER_UID = 'non-member-uid';
const NON_MEMBER_EMAIL = 'newcomer@example.com';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asLead = () =>
  testEnv.authenticatedContext(LEAD_UID, { email: LEAD_EMAIL }).firestore();
const asCoLead = () =>
  testEnv.authenticatedContext(COLEAD_UID, { email: COLEAD_EMAIL }).firestore();
const asMember = () =>
  testEnv.authenticatedContext(MEMBER_UID, { email: MEMBER_EMAIL }).firestore();
const asViewer = () =>
  testEnv.authenticatedContext(VIEWER_UID, { email: VIEWER_EMAIL }).firestore();
const asNonMember = () =>
  testEnv
    .authenticatedContext(NON_MEMBER_UID, { email: NON_MEMBER_EMAIL })
    .firestore();
const asNonMemberVerified = () =>
  testEnv
    .authenticatedContext(NON_MEMBER_UID, {
      email: NON_MEMBER_EMAIL,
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

const member = (
  uid: string,
  email: string,
  role: 'lead' | 'coLead' | 'member' | 'viewer',
  status: 'active' | 'removed' = 'active',
  joinedAt: unknown = 1
) => ({
  uid,
  email,
  displayName: email.split('@')[0],
  role,
  joinedAt,
  status,
});

const baseRoot = () => ({
  name: 'Test PLC',
  leadUid: LEAD_UID,
  memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
  memberEmails: {
    [LEAD_UID]: LEAD_EMAIL,
    [COLEAD_UID]: COLEAD_EMAIL,
    [MEMBER_UID]: MEMBER_EMAIL,
    [VIEWER_UID]: VIEWER_EMAIL,
  },
  members: {
    [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
    [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
    [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
    [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
  },
  createdAt: 1,
  updatedAt: 1,
});

const seedBase = async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), baseRoot());
  });
};

const staffDb = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
    })
    .firestore();
const seedStaff = (uids: string[]) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    await Promise.all(
      uids.map((uid) =>
        setDoc(
          doc(
            ctx.firestore(),
            `organizations/orono/members/${uid}@orono.k12.mn.us`
          ),
          { orgId: 'orono', roleId: 'teacher', status: 'active' }
        )
      )
    );
  });

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedStaff([LEAD_UID]);
  await seedBase();
});

const seedPendingInvite = async (emailLower: string, status = 'pending') => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(ctx.firestore(), `plc_invitations/${PLC_ID}_${emailLower}`),
      {
        plcId: PLC_ID,
        inviteeEmailLower: emailLower,
        email: emailLower,
        invitedBy: LEAD_UID,
        status,
        createdAt: 1,
      }
    );
  });
};

describe('plcs/{plcId} read — members-map gate', () => {
  it('a uid keyed only in the members map (no memberUids) cannot read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        name: 'Map-only PLC',
        leadUid: LEAD_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
        },
        memberUids: [],
        memberEmails: {},
        createdAt: 1,
        updatedAt: 1,
      });
    });
    await assertFails(getDoc(doc(asMember(), `plcs/${PLC_ID}`)));
  });

  it('a member keyed only in memberUids (no members map) can read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        name: 'Array-only PLC',
        leadUid: LEAD_UID,
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        createdAt: 1,
        updatedAt: 1,
      });
    });
    await assertSucceeds(getDoc(doc(asMember(), `plcs/${PLC_ID}`)));
  });

  it('a member present in both shapes can read', async () => {
    await assertSucceeds(getDoc(doc(asCoLead(), `plcs/${PLC_ID}`)));
  });

  it('a non-member (in neither map nor memberUids) is denied', async () => {
    await assertFails(getDoc(doc(asNonMember(), `plcs/${PLC_ID}`)));
  });
});

describe('plcs/{plcId} create — refused (plcSettingsV1 creates the root)', () => {
  const newDoc = (id: string) => doc(staffDb(LEAD_UID), `plcs/${id}`);
  const soleLead = (extra: Record<string, unknown> = {}) => ({
    name: 'New PLC',
    leadUid: LEAD_UID,
    memberUids: [LEAD_UID],
    memberEmails: { [LEAD_UID]: LEAD_EMAIL },
    members: { [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead') },
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  });

  it('a district-staff creator can no longer create a sole-member team directly', async () => {
    await assertFails(setDoc(newDoc('plc-create-ok'), soleLead()));
  });

  it('with tenancy fields as null or strings, and ints or timestamps for time fields', async () => {
    await assertFails(
      setDoc(
        newDoc('plc-null-tenancy'),
        soleLead({ orgId: null, buildingId: null })
      )
    );
    await assertFails(
      setDoc(
        newDoc('plc-str-tenancy'),
        soleLead({ orgId: 'orono', buildingId: 'b1' })
      )
    );
    await assertFails(
      setDoc(
        newDoc('plc-ts'),
        soleLead({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
      )
    );
  });

  it('a create carrying a second lead is refused too', async () => {
    await assertFails(
      setDoc(
        newDoc('plc-create-second-lead'),
        soleLead({
          memberUids: [LEAD_UID, COLEAD_UID],
          memberEmails: { [LEAD_UID]: LEAD_EMAIL, [COLEAD_UID]: COLEAD_EMAIL },
          members: {
            [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
            [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'lead'),
          },
        })
      )
    );
  });

  it('a non-staff user cannot create a team either', async () => {
    await assertFails(
      setDoc(
        doc(asNonMember(), 'plcs/plc-outsider'),
        soleLead({ leadUid: NON_MEMBER_UID })
      )
    );
  });
});

describe('plcs/{plcId} update — transferLead', () => {
  it('client write refused (plcMembershipV1 does it): the lead can transfer leadership to an existing member', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): a co-lead can transfer leadership to an existing member', async () => {
    await assertFails(
      updateDoc(doc(asCoLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a plain member transferring leadership', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a viewer transferring leadership', async () => {
    await assertFails(
      updateDoc(doc(asViewer(), `plcs/${PLC_ID}`), {
        leadUid: VIEWER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer that leaves TWO leads (old lead not demoted)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer that leaves ZERO leads (new lead not promoted)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects transferring leadership to a non-member', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: NON_MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
          [NON_MEMBER_UID]: member(NON_MEMBER_UID, NON_MEMBER_EMAIL, 'lead'),
        },
        memberUids: [
          LEAD_UID,
          COLEAD_UID,
          MEMBER_UID,
          VIEWER_UID,
          NON_MEMBER_UID,
        ],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can transfer with a serverTimestamp updatedAt (dual-accept)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('plcs/{plcId} update — changeRole', () => {
  it('client write refused (plcMembershipV1 does it): the lead can promote a member to coLead (roleChangeUid pointer)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): a co-lead can set a member to member', async () => {
    await assertFails(
      updateDoc(doc(asCoLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'member'),
        },
        roleChangeUid: VIEWER_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): a co-lead can set a member to viewer', async () => {
    await assertFails(
      updateDoc(doc(asCoLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'viewer'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects promoting a member to a SECOND lead via the role-change branch', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects the LEAD minting a second lead via the broad branch (no role pointer)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can still remove a member via the broad branch (removeMemberUid)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer', 'removed'),
        },
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        removeMemberUid: VIEWER_UID,
        updatedAt: 2,
      })
    );
  });

  it('the lead can no longer rename the PLC via the broad branch (plcSettingsV1 does)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        name: 'Renamed Team',
        updatedAt: 2,
      })
    );
  });

  it('rejects demoting the sitting lead via the role-change branch', async () => {
    await assertFails(
      updateDoc(doc(asCoLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: LEAD_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a plain member changing roles', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'member'),
        },
        roleChangeUid: VIEWER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a viewer changing roles', async () => {
    await assertFails(
      updateDoc(doc(asViewer(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'viewer'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a role change that smuggles a non-allowed field (name)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        name: 'smuggled rename',
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): a co-lead can change a role with a serverTimestamp updatedAt (dual-accept)', async () => {
    await assertFails(
      updateDoc(doc(asCoLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'viewer'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('plcs/{plcId} update — accept-invite (members-map maintenance)', () => {
  it('client write refused (plcMembershipV1 does it): a non-member with a pending invite self-appends to BOTH the map and indexes', async () => {
    await seedPendingInvite(NON_MEMBER_EMAIL);
    await assertFails(
      updateDoc(doc(asNonMemberVerified(), `plcs/${PLC_ID}`), {
        memberUids: [
          LEAD_UID,
          COLEAD_UID,
          MEMBER_UID,
          VIEWER_UID,
          NON_MEMBER_UID,
        ],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
          [NON_MEMBER_UID]: member(NON_MEMBER_UID, NON_MEMBER_EMAIL, 'member'),
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects an accept whose members entry mints the caller as lead', async () => {
    await seedPendingInvite(NON_MEMBER_EMAIL);
    await assertFails(
      updateDoc(doc(asNonMember(), `plcs/${PLC_ID}`), {
        memberUids: [
          LEAD_UID,
          COLEAD_UID,
          MEMBER_UID,
          VIEWER_UID,
          NON_MEMBER_UID,
        ],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
          [NON_MEMBER_UID]: member(NON_MEMBER_UID, NON_MEMBER_EMAIL, 'lead'),
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects an accept whose members diff also rewrites a teammate entry', async () => {
    await seedPendingInvite(NON_MEMBER_EMAIL);
    await assertFails(
      updateDoc(doc(asNonMember(), `plcs/${PLC_ID}`), {
        memberUids: [
          LEAD_UID,
          COLEAD_UID,
          MEMBER_UID,
          VIEWER_UID,
          NON_MEMBER_UID,
        ],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
          [NON_MEMBER_UID]: member(NON_MEMBER_UID, NON_MEMBER_EMAIL, 'member'),
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects an accept with no pending invite', async () => {
    await assertFails(
      updateDoc(doc(asNonMember(), `plcs/${PLC_ID}`), {
        memberUids: [
          LEAD_UID,
          COLEAD_UID,
          MEMBER_UID,
          VIEWER_UID,
          NON_MEMBER_UID,
        ],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
          [NON_MEMBER_UID]: member(NON_MEMBER_UID, NON_MEMBER_EMAIL, 'member'),
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): accepts with a serverTimestamp updatedAt (dual-accept)', async () => {
    await seedPendingInvite(NON_MEMBER_EMAIL);
    await assertFails(
      updateDoc(doc(asNonMemberVerified(), `plcs/${PLC_ID}`), {
        memberUids: [
          LEAD_UID,
          COLEAD_UID,
          MEMBER_UID,
          VIEWER_UID,
          NON_MEMBER_UID,
        ],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
          [NON_MEMBER_UID]: member(
            NON_MEMBER_UID,
            NON_MEMBER_EMAIL,
            'member',
            'active',
            serverTimestamp()
          ),
        },
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('plcs/{plcId} update — leave (members-map maintenance)', () => {
  it('client write refused (plcMembershipV1 does it): a non-lead member self-removes, flipping their own map entry to removed', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        memberUids: [LEAD_UID, COLEAD_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member', 'removed'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a leave whose members diff rewrites a teammate instead of self-removing', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        memberUids: [LEAD_UID, COLEAD_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'coLead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects the lead leaving (no vacate without transfer)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        memberUids: [COLEAD_UID, MEMBER_UID, VIEWER_UID],
        memberEmails: {
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead', 'removed'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects the leave path being used to seize leadership', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        memberUids: [LEAD_UID, COLEAD_UID, VIEWER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [VIEWER_UID]: VIEWER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member', 'removed'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer'),
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): leaves with a serverTimestamp updatedAt (dual-accept)', async () => {
    await assertFails(
      updateDoc(doc(asViewer(), `plcs/${PLC_ID}`), {
        memberUids: [LEAD_UID, COLEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [COLEAD_UID]: COLEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [COLEAD_UID]: member(COLEAD_UID, COLEAD_EMAIL, 'coLead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [VIEWER_UID]: member(VIEWER_UID, VIEWER_EMAIL, 'viewer', 'removed'),
        },
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('plcs/{plcId} update — broad lead edits refused (plcSettingsV1 does them)', () => {
  it('the lead can no longer bump updatedAt with an int or a Timestamp', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        name: 'Renamed with int ts',
        updatedAt: 1735689600000,
      })
    );
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        name: 'Renamed with server ts',
        updatedAt: serverTimestamp(),
      })
    );
  });
});
