import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, getDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-plc-aggregates';
const PLC_ID = 'plc-aggregates-test';
const MAP_ONLY_PLC_ID = 'plc-aggregates-map-only';
const ASSESSMENT_ID = 'assessment-x';
const MEMBER_A_UID = 'member-a-uid';
const MEMBER_B_UID = 'member-b-uid';
const NON_MEMBER_UID = 'non-member-uid';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asMemberA = () =>
  testEnv
    .authenticatedContext(MEMBER_A_UID, { email: 'member-a@example.com' })
    .firestore();
const asMemberB = () =>
  testEnv
    .authenticatedContext(MEMBER_B_UID, { email: 'member-b@example.com' })
    .firestore();
const asNonMember = () =>
  testEnv
    .authenticatedContext(NON_MEMBER_UID, { email: 'random@example.com' })
    .firestore();

const validAggregate = (
  overrides: Record<string, unknown> = {}
): Record<string, unknown> => ({
  assessmentId: ASSESSMENT_ID,
  schemaVersion: 1,
  teacherCount: 2,
  studentCount: 40,
  teamAveragePercent: 78,
  perQuestion: [],
  perTeacher: [],
  ranAt: 1000,
  ...overrides,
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
    await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
      name: 'Test PLC',
      leadUid: MEMBER_A_UID,
      memberUids: [MEMBER_A_UID, MEMBER_B_UID],
      memberEmails: {
        [MEMBER_A_UID]: 'member-a@example.com',
        [MEMBER_B_UID]: 'member-b@example.com',
      },
      createdAt: 1,
      updatedAt: 1,
    });
    await setDoc(
      doc(ctx.firestore(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`),
      validAggregate()
    );

    await setDoc(doc(ctx.firestore(), `plcs/${MAP_ONLY_PLC_ID}`), {
      name: 'Map-Only PLC',
      leadUid: MEMBER_A_UID,
      members: {
        [MEMBER_A_UID]: {
          uid: MEMBER_A_UID,
          email: 'member-a@example.com',
          displayName: 'Member A',
          role: 'lead',
          status: 'active',
          joinedAt: 1,
        },
      },
      memberEmails: { [MEMBER_A_UID]: 'member-a@example.com' },
      createdAt: 1,
      updatedAt: 1,
    });
    await setDoc(
      doc(
        ctx.firestore(),
        `plcs/${MAP_ONLY_PLC_ID}/aggregates/${ASSESSMENT_ID}`
      ),
      validAggregate()
    );
  });
});

describe('plcs/{plcId}/aggregates — read', () => {
  it('a PLC member can read an aggregate (via memberUids index)', async () => {
    await assertSucceeds(
      getDoc(doc(asMemberA(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`))
    );
    await assertSucceeds(
      getDoc(doc(asMemberB(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`))
    );
  });

  it('a uid keyed only in the members map (not in memberUids) cannot read', async () => {
    await assertFails(
      getDoc(
        doc(asMemberA(), `plcs/${MAP_ONLY_PLC_ID}/aggregates/${ASSESSMENT_ID}`)
      )
    );
  });

  it('a non-member cannot read aggregates (membership gate)', async () => {
    await assertFails(
      getDoc(doc(asNonMember(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`))
    );
  });

  it('a departed member whose entry is removed cannot read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        memberUids: [MEMBER_A_UID],
        memberEmails: { [MEMBER_A_UID]: 'member-a@example.com' },
        [`members.${MEMBER_B_UID}`]: {
          uid: MEMBER_B_UID,
          email: 'member-b@example.com',
          displayName: 'Member B',
          role: 'member',
          status: 'removed',
          joinedAt: 1,
        },
      });
    });
    await assertFails(
      getDoc(doc(asMemberB(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`))
    );
  });

  it('a non-member of the map-only PLC cannot read it', async () => {
    await assertFails(
      getDoc(
        doc(asMemberB(), `plcs/${MAP_ONLY_PLC_ID}/aggregates/${ASSESSMENT_ID}`)
      )
    );
  });
});

describe('plcs/{plcId}/aggregates — writes are server-only', () => {
  it('a member CANNOT create an aggregate (server-only)', async () => {
    await assertFails(
      setDoc(
        doc(asMemberA(), `plcs/${PLC_ID}/aggregates/new-assessment`),
        validAggregate({ assessmentId: 'new-assessment' })
      )
    );
  });

  it('the lead CANNOT create an aggregate (server-only — even the owner)', async () => {
    await assertFails(
      setDoc(
        doc(asMemberA(), `plcs/${PLC_ID}/aggregates/forged`),
        validAggregate({ assessmentId: 'forged' })
      )
    );
  });

  it('a member CANNOT update an existing aggregate (server-only)', async () => {
    await assertFails(
      updateDoc(
        doc(asMemberA(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`),
        { teamAveragePercent: 100 }
      )
    );
  });

  it('a member CANNOT delete an aggregate (server-only)', async () => {
    await assertFails(
      deleteDoc(doc(asMemberA(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`))
    );
  });

  it('a non-member CANNOT create an aggregate either', async () => {
    await assertFails(
      setDoc(
        doc(asNonMember(), `plcs/${PLC_ID}/aggregates/${ASSESSMENT_ID}`),
        validAggregate()
      )
    );
  });
});
