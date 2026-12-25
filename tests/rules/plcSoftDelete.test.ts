import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, updateDoc, doc, serverTimestamp } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const PLC_ID = 'p1';
const NOTE_ID = 'n1';
const TODO_ID = 'td1';

const MEMBER_UID = 'member-uid';
const NON_MEMBER_UID = 'non-member-uid';

let testEnv: RulesTestEnvironment;

const asMember = () =>
  testEnv
    .authenticatedContext(MEMBER_UID, { email: 'member@example.com' })
    .firestore();

const asNonMember = () =>
  testEnv
    .authenticatedContext(NON_MEMBER_UID, { email: 'nonmember@example.com' })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

const validNote = (overrides: Record<string, unknown> = {}) => ({
  id: NOTE_ID,
  title: 'Meeting agenda',
  body: 'Discuss the common assessment.',
  createdBy: MEMBER_UID,
  createdAt: 1000,
  lastEditedBy: MEMBER_UID,
  lastEditedAt: 1000,
  version: 0,
  ...overrides,
});

const validTodo = (overrides: Record<string, unknown> = {}) => ({
  id: TODO_ID,
  text: 'Run the CFA',
  done: false,
  createdBy: MEMBER_UID,
  createdAt: 1000,
  ...overrides,
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
      name: 'Test PLC',
      leadUid: MEMBER_UID,
      memberUids: [MEMBER_UID],
      memberEmails: { [MEMBER_UID]: 'member@example.com' },
      createdAt: 1,
      updatedAt: 1,
    });
    await setDoc(
      doc(ctx.firestore(), `plcs/${PLC_ID}/notes/${NOTE_ID}`),
      validNote()
    );
    await setDoc(
      doc(ctx.firestore(), `plcs/${PLC_ID}/todos/${TODO_ID}`),
      validTodo()
    );
  });
});

describe('plcs/{plcId}/notes — soft-delete / restore refused', () => {
  const noteRef = (db: ReturnType<typeof asMember>) =>
    doc(db, `plcs/${PLC_ID}/notes/${NOTE_ID}`);

  it('a member can no longer soft-delete a note, with either time format', async () => {
    await assertFails(
      updateDoc(noteRef(asMember()), {
        deletedAt: serverTimestamp(),
        lastEditedBy: MEMBER_UID,
        lastEditedAt: serverTimestamp(),
        version: 1,
      })
    );
    await assertFails(
      updateDoc(noteRef(asMember()), {
        deletedAt: 1717000000000,
        lastEditedBy: MEMBER_UID,
        lastEditedAt: 2000,
        version: 1,
      })
    );
  });

  it('a member can no longer restore a note', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `plcs/${PLC_ID}/notes/${NOTE_ID}`),
        validNote({ deletedAt: 1717000000000, version: 1 })
      );
    });
    await assertFails(
      updateDoc(noteRef(asMember()), {
        deletedAt: null,
        lastEditedBy: MEMBER_UID,
        lastEditedAt: 2000,
        version: 2,
      })
    );
  });

  it('a non-member cannot soft-delete a note', async () => {
    await assertFails(
      updateDoc(noteRef(asNonMember()), {
        deletedAt: 1717000000000,
        lastEditedBy: NON_MEMBER_UID,
        lastEditedAt: 2000,
        version: 1,
      })
    );
  });
});

describe('plcs/{plcId}/todos — soft-delete / restore refused (legacy)', () => {
  const todoRef = (db: ReturnType<typeof asMember>) =>
    doc(db, `plcs/${PLC_ID}/todos/${TODO_ID}`);

  it('a member can no longer soft-delete a to-do, with either time format', async () => {
    await assertFails(
      updateDoc(todoRef(asMember()), { deletedAt: serverTimestamp() })
    );
    await assertFails(
      updateDoc(todoRef(asMember()), { deletedAt: 1717000000000 })
    );
  });

  it('a member can no longer restore a to-do', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `plcs/${PLC_ID}/todos/${TODO_ID}`),
        validTodo({ deletedAt: 1717000000000 })
      );
    });
    await assertFails(updateDoc(todoRef(asMember()), { deletedAt: null }));
  });

  it('a non-member cannot soft-delete a to-do', async () => {
    await assertFails(
      updateDoc(todoRef(asNonMember()), { deletedAt: 1717000000000 })
    );
  });
});
