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
  getDoc,
  doc,
  deleteField,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-plc-membership';
const PLC_ID = 'plc-membership-test';

const LEAD_UID = 'lead-uid';
const LEAD_EMAIL = 'lead@example.com';
const MEMBER_UID = 'member-uid';
const MEMBER_EMAIL = 'member@example.com';
const OTHER_UID = 'other-uid';
const OTHER_EMAIL = 'other@example.com';
const NON_MEMBER_UID = 'non-member-uid';
const NON_MEMBER_EMAIL = 'newcomer@example.com';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asLead = () =>
  testEnv.authenticatedContext(LEAD_UID, { email: LEAD_EMAIL }).firestore();
const asMember = () =>
  testEnv.authenticatedContext(MEMBER_UID, { email: MEMBER_EMAIL }).firestore();
const asOther = () =>
  testEnv.authenticatedContext(OTHER_UID, { email: OTHER_EMAIL }).firestore();
const asNonMember = () =>
  testEnv
    .authenticatedContext(NON_MEMBER_UID, { email: NON_MEMBER_EMAIL })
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
  status: 'active' | 'removed' = 'active'
) => ({
  uid,
  email,
  displayName: email.split('@')[0],
  role,
  joinedAt: 1,
  status,
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
      name: 'Test PLC',
      leadUid: LEAD_UID,
      memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
      memberEmails: {
        [LEAD_UID]: LEAD_EMAIL,
        [MEMBER_UID]: MEMBER_EMAIL,
        [OTHER_UID]: OTHER_EMAIL,
      },
      members: {
        [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
        [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
        [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
      },
      createdAt: 1,
      updatedAt: 1,
    });
  });
});

describe('plcs/{plcId} update — transferLead', () => {
  it('client write refused (plcMembershipV1 does it): the lead can transfer leadership to an existing member', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a non-lead member trying to transfer leadership', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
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
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
          [NON_MEMBER_UID]: member(NON_MEMBER_UID, NON_MEMBER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID, NON_MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
          [NON_MEMBER_UID]: NON_MEMBER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer that also renames the PLC (field-set is closed)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        name: 'Renamed during transfer',
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer that drops a member from the set', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer that also re-roles a THIRD member in the same write (members-diff guard)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} update — setMemberRole', () => {
  it('client write refused (plcMembershipV1 does it): the lead can promote a member to coLead (leadUid unchanged)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can set a member to viewer', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'viewer'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a plain member changing roles (not the lead)', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} update — removeMember', () => {
  it('client write refused (plcMembershipV1 does it): the lead can remove a member (drops them from memberUids + flips status)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member', 'removed'),
        },
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        removeMemberUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it("rejects the lead dropping themselves from memberUids (lead-can't-vacate)", async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead', 'removed'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [MEMBER_UID, OTHER_UID],
        memberEmails: {
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        removeMemberUid: LEAD_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects the lead minting a SECOND lead via the broad branch (no role pointer)', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects the lead minting a SECOND lead even with a removeMemberUid pointer', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        removeMemberUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} update — isChangingMemberRole (co-lead)', () => {
  const seedWithCoLead = async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        name: 'Test PLC',
        leadUid: LEAD_UID,
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        createdAt: 1,
        updatedAt: 1,
      });
    });
  };

  it('client write refused (plcMembershipV1 does it): a co-lead can change another member to viewer (with roleChangeUid)', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        },
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a co-lead minting a SECOND lead (no second crown)', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'lead'),
        },
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a co-lead demoting the sitting lead', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        roleChangeUid: LEAD_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a role change that smuggles a non-allowed field (name)', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        },
        roleChangeUid: OTHER_UID,
        name: 'smuggled rename',
        updatedAt: 2,
      })
    );
  });

  it('rejects a role change touching two member entries at once', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        },
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a co-lead role change whose roleChangeUid mismatches the diff', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        },
        roleChangeUid: MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a plain member (viewer/member) using the role-change branch', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        },
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} update — transferLead (co-lead)', () => {
  const seedWithCoLead = async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        name: 'Test PLC',
        leadUid: LEAD_UID,
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        createdAt: 1,
        updatedAt: 1,
      });
    });
  };

  it('client write refused (plcMembershipV1 does it): a co-lead can transfer leadership to another member (lockstep map move)', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: OTHER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'member'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer that leaves the OUTGOING lead still role lead (two leads)', async () => {
    await seedWithCoLead();
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: OTHER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'lead'),
        },
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} update — leavePlc (members-map aware)', () => {
  it('client write refused (plcMembershipV1 does it): a non-lead member can self-remove (flips own status, drops from indexes)', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member', 'removed'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [LEAD_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects a keyed member leaving without flipping their own map entry', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        memberUids: [LEAD_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('rejects the leave path being used to seize leadership', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [LEAD_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it.each(['lead', 'coLead'] as const)(
    'rejects a leaver writing role %s into their own removed entry',
    async (role) => {
      await assertFails(
        updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
          members: {
            [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
            [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, role, 'removed'),
            [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
          },
          memberUids: [LEAD_UID, OTHER_UID],
          memberEmails: {
            [LEAD_UID]: LEAD_EMAIL,
            [OTHER_UID]: OTHER_EMAIL,
          },
          updatedAt: 2,
        })
      );
    }
  );

  it('client write refused (plcMembershipV1 does it): rejects a co-lead leaver writing role lead, while a role-kept co-lead leave succeeds', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        [`members.${MEMBER_UID}`]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
      });
    });
    const leave = (role: 'lead' | 'coLead') =>
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        [`members.${MEMBER_UID}`]: member(
          MEMBER_UID,
          MEMBER_EMAIL,
          role,
          'removed'
        ),
        memberUids: [LEAD_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      });
    await assertFails(leave('lead'));
    await assertFails(leave('coLead'));
  });

  it('rejects a non-member driving the leave path', async () => {
    await assertFails(
      updateDoc(doc(asNonMember(), `plcs/${PLC_ID}`), {
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [OTHER_UID]: member(OTHER_UID, OTHER_EMAIL, 'member'),
        },
        memberUids: [LEAD_UID, OTHER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [OTHER_UID]: OTHER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} — members known only to the arrays (invite accepted)', () => {
  const JOINED_UID = 'joined-uid';
  const JOINED_EMAIL = 'joined@example.com';
  const asJoined = () =>
    testEnv
      .authenticatedContext(JOINED_UID, { email: JOINED_EMAIL })
      .firestore();

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        name: 'Test Department',
        groupType: 'department',
        leadUid: LEAD_UID,
        memberUids: [LEAD_UID, MEMBER_UID, JOINED_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
          [JOINED_UID]: JOINED_EMAIL,
        },
        members: {
          [LEAD_UID]: member(LEAD_UID, LEAD_EMAIL, 'lead'),
          [MEMBER_UID]: member(MEMBER_UID, MEMBER_EMAIL, 'member'),
        },
        createdAt: 1,
        updatedAt: 1,
      });
    });
  });

  it('the array-only member can read the group; a non-member cannot', async () => {
    await assertSucceeds(getDoc(doc(asJoined(), `plcs/${PLC_ID}`)));
    await assertFails(getDoc(doc(asNonMember(), `plcs/${PLC_ID}`)));
  });

  it('client write refused (plcMembershipV1 does it): the lead can transfer leadership to an array-only member', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: JOINED_UID,
        [`members.${LEAD_UID}`]: member(LEAD_UID, LEAD_EMAIL, 'member'),
        [`members.${JOINED_UID}`]: member(JOINED_UID, JOINED_EMAIL, 'lead'),
        updatedAt: 2,
      })
    );
  });

  it('rejects a transfer to an array-only member that also writes a third entry', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        leadUid: JOINED_UID,
        [`members.${LEAD_UID}`]: member(LEAD_UID, LEAD_EMAIL, 'member'),
        [`members.${JOINED_UID}`]: member(JOINED_UID, JOINED_EMAIL, 'lead'),
        [`members.${MEMBER_UID}`]: member(MEMBER_UID, MEMBER_EMAIL, 'coLead'),
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can make an array-only member a co-lead', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        [`members.${JOINED_UID}`]: member(JOINED_UID, JOINED_EMAIL, 'coLead'),
        roleChangeUid: JOINED_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a role change that writes an array-only member in as removed', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        [`members.${JOINED_UID}`]: member(
          JOINED_UID,
          JOINED_EMAIL,
          'coLead',
          'removed'
        ),
        roleChangeUid: JOINED_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a role change that adds a non-member to the map', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        [`members.${NON_MEMBER_UID}`]: member(
          NON_MEMBER_UID,
          NON_MEMBER_EMAIL,
          'coLead'
        ),
        roleChangeUid: NON_MEMBER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a plain member making an array-only member a co-lead', async () => {
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        [`members.${JOINED_UID}`]: member(JOINED_UID, JOINED_EMAIL, 'coLead'),
        roleChangeUid: JOINED_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can remove an array-only member from the indexes', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the array-only member can leave without touching the map', async () => {
    await assertFails(
      updateDoc(doc(asJoined(), `plcs/${PLC_ID}`), {
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: {
          [LEAD_UID]: LEAD_EMAIL,
          [MEMBER_UID]: MEMBER_EMAIL,
        },
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} — removed entries keep no authority', () => {
  const seedForgedLead = (inMemberUids: boolean) =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        [`members.${MEMBER_UID}`]: member(
          MEMBER_UID,
          MEMBER_EMAIL,
          'lead',
          'removed'
        ),
        memberUids: inMemberUids
          ? [LEAD_UID, MEMBER_UID, OTHER_UID]
          : [LEAD_UID, OTHER_UID],
        ...(inMemberUids
          ? {}
          : { [`memberEmails.${MEMBER_UID}`]: deleteField() }),
      });
    });

  it('a removed lead-role entry cannot create an invitation', async () => {
    await seedForgedLead(false);
    const invite = (invitedByUid: string) => ({
      plcId: PLC_ID,
      plcName: 'Test PLC',
      inviteeEmailLower: MEMBER_EMAIL,
      invitedByUid,
      status: 'pending',
      invitedAt: 1,
    });
    const inviteId = `plc_invitations/${PLC_ID}_${MEMBER_EMAIL}`;
    await assertFails(setDoc(doc(asMember(), inviteId), invite(MEMBER_UID)));
    await assertSucceeds(setDoc(doc(asLead(), inviteId), invite(LEAD_UID)));
  });

  it('a rejoined uid with a removed lead-role entry cannot take the lead', async () => {
    await seedForgedLead(true);
    await assertFails(
      updateDoc(doc(asMember(), `plcs/${PLC_ID}`), {
        leadUid: MEMBER_UID,
        [`members.${LEAD_UID}`]: member(LEAD_UID, LEAD_EMAIL, 'member'),
        [`members.${MEMBER_UID}`]: member(MEMBER_UID, MEMBER_EMAIL, 'lead'),
        updatedAt: 2,
      })
    );
  });

  it('a departed uid with a removed entry can no longer read the group', async () => {
    await seedForgedLead(false);
    await assertFails(getDoc(doc(asMember(), `plcs/${PLC_ID}`)));
  });

  it('a removed member with a map entry cannot write content', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        [`members.${MEMBER_UID}`]: member(
          MEMBER_UID,
          MEMBER_EMAIL,
          'member',
          'removed'
        ),
        memberUids: [LEAD_UID, OTHER_UID],
      });
    });
    const path = `plcs/${PLC_ID}/folders/f1`;
    const folder = {
      name: 'Unit 1',
      parentId: null,
      order: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    await assertFails(setDoc(doc(asMember(), path), folder));
    await assertSucceeds(setDoc(doc(asLead(), path), folder));
  });

  it('an active co-lead can still create an invitation', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        [`members.${OTHER_UID}`]: member(OTHER_UID, OTHER_EMAIL, 'coLead'),
      });
    });
    await assertSucceeds(
      setDoc(doc(asOther(), `plc_invitations/${PLC_ID}_${NON_MEMBER_EMAIL}`), {
        plcId: PLC_ID,
        plcName: 'Test PLC',
        inviteeEmailLower: NON_MEMBER_EMAIL,
        invitedByUid: OTHER_UID,
        status: 'pending',
        invitedAt: 1,
      })
    );
  });
});

describe('plcs/{plcId} update — broad lead branch keeps memberUids in step', () => {
  const plcRef = () => doc(asLead(), `plcs/${PLC_ID}`);
  const allEmails = {
    [LEAD_UID]: LEAD_EMAIL,
    [MEMBER_UID]: MEMBER_EMAIL,
    [OTHER_UID]: OTHER_EMAIL,
  };

  it('rejects the lead adding a uid to memberUids with no map entry', async () => {
    await assertFails(
      updateDoc(plcRef(), {
        memberUids: [LEAD_UID, MEMBER_UID, OTHER_UID, NON_MEMBER_UID],
        updatedAt: 2,
      })
    );
  });

  it('rejects the lead marking a member removed while keeping them in memberUids', async () => {
    await assertFails(
      updateDoc(plcRef(), {
        [`members.${OTHER_UID}`]: member(
          OTHER_UID,
          OTHER_EMAIL,
          'member',
          'removed'
        ),
        removeMemberUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can drop a removed-but-still-indexed member by naming them', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        [`members.${OTHER_UID}`]: member(
          OTHER_UID,
          OTHER_EMAIL,
          'member',
          'removed'
        ),
      });
    });
    await assertFails(
      updateDoc(plcRef(), {
        memberUids: [LEAD_UID, MEMBER_UID],
        memberEmails: { [LEAD_UID]: LEAD_EMAIL, [MEMBER_UID]: MEMBER_EMAIL },
        removeMemberUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcSettingsV1 does it): a stale removeMemberUid naming a rejoined member is no way around it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        removeMemberUid: OTHER_UID,
      });
    });
    await assertFails(
      updateDoc(plcRef(), {
        name: 'Renamed',
        memberEmails: allEmails,
        updatedAt: 2,
      })
    );
  });
});

describe('plcs/{plcId} update — role change keeps the target active', () => {
  it('rejects a role change that marks an indexed member removed', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        [`members.${OTHER_UID}`]: member(
          OTHER_UID,
          OTHER_EMAIL,
          'member',
          'removed'
        ),
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('rejects a role change on a departed member who left memberUids', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        [`members.${OTHER_UID}`]: member(
          OTHER_UID,
          OTHER_EMAIL,
          'member',
          'removed'
        ),
        memberUids: [LEAD_UID, MEMBER_UID],
      });
    });
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        [`members.${OTHER_UID}`]: member(OTHER_UID, OTHER_EMAIL, 'coLead'),
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });

  it('client write refused (plcMembershipV1 does it): the lead can still make an active member a viewer', async () => {
    await assertFails(
      updateDoc(doc(asLead(), `plcs/${PLC_ID}`), {
        [`members.${OTHER_UID}`]: member(OTHER_UID, OTHER_EMAIL, 'viewer'),
        roleChangeUid: OTHER_UID,
        updatedAt: 2,
      })
    );
  });
});

describe('plc_invitations — manager writes are pending only', () => {
  const inviteId = `plc_invitations/${PLC_ID}_${NON_MEMBER_EMAIL}`;
  const invite = (status: string) => ({
    plcId: PLC_ID,
    plcName: 'Test PLC',
    inviteeEmailLower: NON_MEMBER_EMAIL,
    invitedByUid: LEAD_UID,
    status,
    invitedAt: 1,
  });

  it('the lead can create and re-send a pending invite', async () => {
    await assertSucceeds(setDoc(doc(asLead(), inviteId), invite('pending')));
    await assertSucceeds(setDoc(doc(asLead(), inviteId), invite('pending')));
    await assertSucceeds(getDoc(doc(asLead(), inviteId)));
  });

  it('rejects the lead creating an invite in any other status', async () => {
    await assertFails(setDoc(doc(asLead(), inviteId), invite('accepted')));
    await assertFails(setDoc(doc(asLead(), inviteId), invite('declined')));
  });

  it('rejects the lead re-arming an accepted invite as accepted', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), inviteId), invite('accepted'));
    });
    await assertFails(setDoc(doc(asLead(), inviteId), invite('accepted')));
    await assertSucceeds(setDoc(doc(asLead(), inviteId), invite('pending')));
  });
});
