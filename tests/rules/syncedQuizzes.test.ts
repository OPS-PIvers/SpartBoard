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
  getDoc,
  updateDoc,
  deleteDoc,
  collection,
  doc,
  getDocs,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-synced-quizzes';
const GROUP_ID = 'group-rules-test';
const TEACHER_A_UID = 'teacher-a-uid';
const TEACHER_B_UID = 'teacher-b-uid';
const NON_PARTICIPANT_UID = 'non-participant-uid';
const STAFF_PEER_EMAIL = 'peer.teacher@orono.k12.mn.us';
const TEACHER_A_EMAIL = 'teacher-a@orono.k12.mn.us';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const reseedStaff = () =>
  testEnv.withSecurityRulesDisabled((ctx) =>
    seedDistrictStaff(ctx.firestore(), [STAFF_PEER_EMAIL, TEACHER_A_EMAIL])
  );

const asTeacherA = () =>
  testEnv
    .authenticatedContext(TEACHER_A_UID, {
      email: TEACHER_A_EMAIL,
      email_verified: true,
    })
    .firestore();

const asStaffPeer = () =>
  testEnv
    .authenticatedContext('staff-peer-uid', {
      email: STAFF_PEER_EMAIL,
      email_verified: true,
    })
    .firestore();

const asNonParticipant = () =>
  testEnv
    .authenticatedContext(NON_PARTICIPANT_UID, {
      email: 'random@example.com',
    })
    .firestore();

const seededGroup = (overrides: Record<string, unknown> = {}) => ({
  id: GROUP_ID,
  version: 1,
  title: 'Quiz Title',
  questions: [],
  participants: {
    [TEACHER_A_UID]: { joinedAt: 1000 },
    [TEACHER_B_UID]: { joinedAt: 1000 },
  },
  createdAt: 1000,
  updatedAt: 1000,
  updatedBy: TEACHER_A_UID,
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
    await seedDistrictStaff(ctx.firestore(), [
      STAFF_PEER_EMAIL,
      TEACHER_A_EMAIL,
    ]);
    await setDoc(
      doc(ctx.firestore(), `synced_quizzes/${GROUP_ID}`),
      seededGroup()
    );
  });
});

describe('synced_quizzes — read', () => {
  it('participants and staff peers can `get` it; a non-staff outsider cannot', async () => {
    await assertSucceeds(
      getDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`))
    );
    await assertSucceeds(
      getDoc(doc(asStaffPeer(), `synced_quizzes/${GROUP_ID}`))
    );
    await assertFails(
      getDoc(doc(asNonParticipant(), `synced_quizzes/${GROUP_ID}`))
    );
  });

  it('listing is closed for any authenticated user', async () => {
    await assertFails(
      getDocs(collection(asNonParticipant(), 'synced_quizzes'))
    );
  });
});

describe('synced_quizzes — paperSheetStimuli', () => {
  const SHEET_STIMULI = [
    {
      id: 'sheet-1',
      label: 'Unit 3 graph',
      source: 'image',
      driveFileId: 'd1',
    },
  ];

  it('a participant can publish the field the answer sheet prints from', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        paperSheetStimuli: SHEET_STIMULI,
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('rejects a non-list in the field', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        paperSheetStimuli: { id: 'not-a-list' },
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('a non-participant still cannot write it', async () => {
    await assertFails(
      updateDoc(doc(asNonParticipant(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        paperSheetStimuli: SHEET_STIMULI,
        updatedAt: 2000,
        updatedBy: NON_PARTICIPANT_UID,
      })
    );
  });

  it('a peer can read a group carrying it, which is how their sheet prints', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({ paperSheetStimuli: SHEET_STIMULI })
      );
    });
    const snap = await assertSucceeds(
      getDoc(doc(asStaffPeer(), `synced_quizzes/${GROUP_ID}`))
    );
    expect(snap.data()?.paperSheetStimuli).toEqual(SHEET_STIMULI);
  });

  it('a create carrying it is accepted, and a non-list create is not', async () => {
    await testEnv.clearFirestore();
    await reseedStaff();
    await assertSucceeds(
      setDoc(doc(asTeacherA(), 'synced_quizzes/fresh-group'), {
        id: 'fresh-group',
        version: 1,
        title: 'Fresh',
        questions: [],
        paperSheetStimuli: SHEET_STIMULI,
        participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
        createdAt: 1000,
        updatedAt: 1000,
        updatedBy: TEACHER_A_UID,
      })
    );
    await assertFails(
      setDoc(doc(asTeacherA(), 'synced_quizzes/bad-group'), {
        id: 'bad-group',
        version: 1,
        title: 'Bad',
        questions: [],
        paperSheetStimuli: 'nope',
        participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
        createdAt: 1000,
        updatedAt: 1000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });
});

describe('synced_quizzes — bank slots, order and sections', () => {
  const BANK_FIELDS = {
    bankSlots: [
      {
        id: 'slot-1',
        bankId: 'bank-1',
        syncGroupId: 'synced-bank-1',
        bankTitle: 'Vocab bank',
        mode: 'random',
        count: 10,
      },
    ],
    order: [{ kind: 'slot', id: 'slot-1' }],
    sections: [{ id: 'sec-1', title: 'Part A' }],
  };

  it('a participant can publish them', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        ...BANK_FIELDS,
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('rejects a non-list in any of them', async () => {
    for (const field of ['bankSlots', 'order', 'sections']) {
      await assertFails(
        updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
          version: 2,
          [field]: { id: 'not-a-list' },
          updatedAt: 2000,
          updatedBy: TEACHER_A_UID,
        })
      );
    }
  });

  it('a non-participant still cannot write them', async () => {
    await assertFails(
      updateDoc(doc(asNonParticipant(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        ...BANK_FIELDS,
        updatedAt: 2000,
        updatedBy: NON_PARTICIPANT_UID,
      })
    );
  });

  it('a peer can read a group carrying them, which is how the draws reach them', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `synced_quizzes/${GROUP_ID}`),
        seededGroup(BANK_FIELDS)
      );
    });
    const snap = await assertSucceeds(
      getDoc(doc(asStaffPeer(), `synced_quizzes/${GROUP_ID}`))
    );
    expect(snap.data()?.bankSlots).toEqual(BANK_FIELDS.bankSlots);
    expect(snap.data()?.order).toEqual(BANK_FIELDS.order);
    expect(snap.data()?.sections).toEqual(BANK_FIELDS.sections);
  });

  it('a create carrying them is accepted, and a non-list create is not', async () => {
    await testEnv.clearFirestore();
    await reseedStaff();
    const base = {
      version: 1,
      title: 'Fresh',
      questions: [],
      participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
      createdAt: 1000,
      updatedAt: 1000,
      updatedBy: TEACHER_A_UID,
    };
    await assertSucceeds(
      setDoc(doc(asTeacherA(), 'synced_quizzes/fresh-group'), {
        id: 'fresh-group',
        ...base,
        ...BANK_FIELDS,
      })
    );
    await assertFails(
      setDoc(doc(asTeacherA(), 'synced_quizzes/bad-group'), {
        id: 'bad-group',
        ...base,
        bankSlots: 'nope',
      })
    );
  });
});

describe('synced_quizzes — update (content publish)', () => {
  it('participant can publish a content update with version + 1', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'Updated Title',
        questions: [],
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('non-participant CANNOT publish even with a valid version bump', async () => {
    await assertFails(
      updateDoc(doc(asNonParticipant(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'Hijacked',
        questions: [],
        updatedAt: 2000,
        updatedBy: NON_PARTICIPANT_UID,
      })
    );
  });

  it('rejects a non-incrementing version (no change)', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 1,
        title: 'Same Version',
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('rejects a multi-step version increment (jumping past peers)', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 3,
        title: 'Skipped',
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('rejects mutating the participants map from a client', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        participants: {
          [TEACHER_A_UID]: { joinedAt: 1000 },
          [TEACHER_B_UID]: { joinedAt: 1000 },
          [NON_PARTICIPANT_UID]: { joinedAt: 9999 },
        },
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('rejects updates that introduce extra top-level fields', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'OK',
        unexpectedField: 'malicious payload',
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('rejects spoofing updatedBy to another participant', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'Updated',
        updatedAt: 2000,
        updatedBy: TEACHER_B_UID,
      })
    );
  });
});

describe('synced_quizzes — create (initial group seed)', () => {
  beforeEach(async () => {
    await testEnv.clearFirestore();
    await reseedStaff();
  });

  it('creator can stand up a group with themselves as sole initial participant', async () => {
    await assertSucceeds(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
        })
      )
    );
  });

  it('rejects creating a group that includes a non-self participant', async () => {
    await assertFails(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          participants: {
            [TEACHER_A_UID]: { joinedAt: 1000 },
            [TEACHER_B_UID]: { joinedAt: 1000 },
          },
        })
      )
    );
  });

  it('rejects creating a group with version != 1', async () => {
    await assertFails(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          version: 5,
          participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
        })
      )
    );
  });

  it('rejects creating a group with extra top-level fields', async () => {
    await assertFails(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
          extraField: 'not allowed',
        })
      )
    );
  });

  it('rejects creating with a negative joinedAt timestamp', async () => {
    await assertFails(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          participants: { [TEACHER_A_UID]: { joinedAt: -1 } },
        })
      )
    );
  });
});

describe('synced_quizzes — translations payload (PLC translation sync)', () => {
  const TRANSLATIONS = {
    es: {
      locale: 'es',
      title: 'Titulo',
      questions: { q1: { text: 'Hola' } },
      sourceHashes: { q1: 'abc123' },
      reviewedQuestionIds: ['q1'],
      model: 'm',
      generatedAt: 1000,
      updatedAt: 1000,
    },
  };

  it('accepts a participant update that carries translations', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'Updated',
        translations: TRANSLATIONS,
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('still rejects a non-participant carrying translations', async () => {
    await assertFails(
      updateDoc(doc(asNonParticipant(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'Updated',
        translations: TRANSLATIONS,
        updatedAt: 2000,
        updatedBy: NON_PARTICIPANT_UID,
      })
    );
  });

  it('still rejects an unknown extra field alongside translations', async () => {
    await assertFails(
      updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
        version: 2,
        title: 'Updated',
        translations: TRANSLATIONS,
        unexpectedField: 'malicious payload',
        updatedAt: 2000,
        updatedBy: TEACHER_A_UID,
      })
    );
  });

  it('accepts a create that carries translations', async () => {
    await testEnv.clearFirestore();
    await reseedStaff();
    await assertSucceeds(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
          translations: TRANSLATIONS,
        })
      )
    );
  });

  it('rejects an update whose translations is not a map', async () => {
    for (const bad of ['a string', ['es'], 7]) {
      await assertFails(
        updateDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`), {
          version: 2,
          title: 'Updated',
          translations: bad,
          updatedAt: 2000,
          updatedBy: TEACHER_A_UID,
        })
      );
    }
  });

  it('rejects a create whose translations is not a map', async () => {
    for (const bad of ['a string', ['es'], 7]) {
      await testEnv.clearFirestore();
      await reseedStaff();
      await assertFails(
        setDoc(
          doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
          seededGroup({
            participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
            translations: bad,
          })
        )
      );
    }
  });

  it('still accepts a create with no translations at all', async () => {
    await testEnv.clearFirestore();
    await reseedStaff();
    await assertSucceeds(
      setDoc(
        doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`),
        seededGroup({
          participants: { [TEACHER_A_UID]: { joinedAt: 1000 } },
        })
      )
    );
  });
});

describe('synced_quizzes — delete', () => {
  it('client-side delete is denied universally', async () => {
    await assertFails(
      deleteDoc(doc(asTeacherA(), `synced_quizzes/${GROUP_ID}`))
    );
  });
});
