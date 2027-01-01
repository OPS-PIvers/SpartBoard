import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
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
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid';
const SESSION_ID = 'quiz-session-1';
const VA_SESSION_ID = 'va-session-1';
const STUDENT_UID = 'student-uid';
const OWN_SESSION_ID = 'quiz-session-own';
const RESPONSE_KEY = 'pin-period_1-01';
const PIN_INDEX = `users/${TEACHER_UID}/rosters/roster-1/pin_index/period_1__1234`;
const RESPONSE = `quiz_sessions/${SESSION_ID}/responses/${RESPONSE_KEY}`;
const OWN_RESPONSE = `quiz_sessions/${OWN_SESSION_ID}/responses/${RESPONSE_KEY}`;
const LIVE_STUDENT = `sessions/${TEACHER_UID}/students/${STUDENT_UID}`;
const LEDGER = `quiz_attempt_ledger/${SESSION_ID}__${STUDENT_UID}`;
const VA_RESPONSE = `video_activity_sessions/${VA_SESSION_ID}/responses/${STUDENT_UID}`;
const GL_RESPONSE = `guided_learning_sessions/gl-1/responses/${STUDENT_UID}`;
const MA_SUBMISSION = `mini_app_sessions/ma-1/submissions/${STUDENT_UID}`;
const POLL_ANSWER = `poll_sessions/${TEACHER_UID}_poll-1/answers/0_${STUDENT_UID}`;
const NEXTUP_ENTRY = `nextup_sessions/${TEACHER_UID}_w1/entries/e1`;
const HISTORY = `${RESPONSE}/history/h1`;
const ATTEMPT = `${RESPONSE}/attempts/a1`;
const LIVE_NAMES = `quiz_sessions/${SESSION_ID}/live/leaderboard`;
const ATTEMPT_SCORES = `quiz_sessions/${SESSION_ID}/attemptScores/${RESPONSE_KEY}`;
const ARCHIVED = `quiz_sessions/${SESSION_ID}/archived_responses/${RESPONSE_KEY}`;
const VA_LEDGER = `video_activity_attempt_ledger/${VA_SESSION_ID}__${STUDENT_UID}`;
const MA_ATTEMPT = `${MA_SUBMISSION}/attempts/a1`;
const HIDDEN_WORDS = `poll_sessions/${TEACHER_UID}_poll-1/hidden_words/q1`;
const POLL_SESSION = `poll_sessions/${TEACHER_UID}_poll-1`;
const POLL_VOTE = `${POLL_SESSION}/votes/0_voter-1`;
const NEXTUP_SESSION = `nextup_sessions/${TEACHER_UID}_w1`;
const LIVE_SESSION = `sessions/${TEACHER_UID}`;
const WALL_SHARE = 'shared_activity_walls/share-1';
const WALL_COMMENT = `${WALL_SHARE}/comments/c1`;
const WALL_LIKE = `${WALL_SHARE}/likes/l1`;
const TEACHER_EMAIL = 'teacher@orono.k12.mn.us';
const STUDENT_READS = [
  HISTORY,
  ATTEMPT,
  LIVE_NAMES,
  ATTEMPT_SCORES,
  ARCHIVED,
  VA_LEDGER,
  MA_ATTEMPT,
  HIDDEN_WORDS,
  POLL_SESSION,
  LIVE_SESSION,
  WALL_COMMENT,
  WALL_LIKE,
];
const STUDENT_DELETES = [
  LEDGER,
  MA_SUBMISSION,
  MA_ATTEMPT,
  HIDDEN_WORDS,
  NEXTUP_ENTRY,
  POLL_ANSWER,
  POLL_VOTE,
  NEXTUP_SESSION,
  WALL_COMMENT,
  WALL_LIKE,
];

const ADMINS = {
  handMade: 'site-admin@orono.k12.mn.us',
  syncedSuper: 'super@orono.k12.mn.us',
  syncedDomain: 'domain@orono.k12.mn.us',
  syncedBuilding: 'building-admin@orono.k12.mn.us',
} as const;

let testEnv: RulesTestEnvironment;

const as = (email: string) =>
  testEnv
    .authenticatedContext(`uid-${email}`, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const seed = async (path: string, data: Record<string, unknown>) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
};

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const writes: Promise<void>[] = [];
    const put = (path: string, data: Record<string, unknown>) =>
      writes.push(setDoc(doc(db, path), data));
    put(`admins/${ADMINS.handMade}`, { email: ADMINS.handMade });
    for (const [email, roleId] of [
      [ADMINS.syncedSuper, 'super_admin'],
      [ADMINS.syncedDomain, 'domain_admin'],
      [ADMINS.syncedBuilding, 'building_admin'],
    ]) {
      put(`admins/${email}`, {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId,
        email,
      });
    }
    put(PIN_INDEX, { pseudonym: 'pseudo-1' });
    put(`quiz_sessions/${SESSION_ID}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'ABCDEF',
      classId: 'class-1',
      classIds: ['class-1'],
    });
    put(RESPONSE, {
      studentUid: STUDENT_UID,
      pin: '01',
      classPeriod: 'period_1',
      joinedAt: 1000,
      score: null,
      answers: [],
      status: 'joined',
      completedAttempts: 0,
      preSyncVersion: 0,
      tabSwitchWarnings: 0,
    });
    put(LIVE_STUDENT, { pin: '1234', status: 'active', joinedAt: 1 });
    put(LEDGER, {
      studentUid: STUDENT_UID,
      teacherUid: TEACHER_UID,
      quizId: 'quiz-1',
      completedAttempts: 1,
    });
    put(`video_activity_sessions/${VA_SESSION_ID}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
    });
    put(VA_RESPONSE, { studentUid: STUDENT_UID, answers: [] });
    put('guided_learning_sessions/gl-1', { teacherUid: TEACHER_UID });
    put(GL_RESPONSE, { studentAnonymousId: STUDENT_UID });
    put('mini_app_sessions/ma-1', { teacherUid: TEACHER_UID });
    put(MA_SUBMISSION, { studentUid: STUDENT_UID });
    put(POLL_ANSWER, { questionIndex: 0, text: 'Ada', votedAt: 1 });
    put(NEXTUP_ENTRY, { name: 'Ada', joinedAt: 1 });
    put(HISTORY, { questionId: 'q1', answer: 'a', status: 'joined' });
    put(ATTEMPT, { closed: true, answers: [] });
    put(LIVE_NAMES, { names: [] });
    put(ATTEMPT_SCORES, { scores: [] });
    put(ARCHIVED, { studentUid: STUDENT_UID, archivedBy: TEACHER_UID });
    put(VA_LEDGER, {
      studentUid: STUDENT_UID,
      teacherUid: TEACHER_UID,
      completedAttempts: 1,
    });
    put(MA_ATTEMPT, { score: 1 });
    put(HIDDEN_WORDS, { words: ['x'] });
    put(POLL_SESSION, {
      teacherUid: TEACHER_UID,
      active: true,
      optionCounts: [2],
    });
    put(POLL_VOTE, { questionIndex: 0, optionIndex: 1, votedAt: 1 });
    put(NEXTUP_SESSION, { isActive: true });
    put(LIVE_SESSION, { isActive: true, frozen: false, code: 'LIVE01' });
    put(WALL_SHARE, {
      id: 'share-1',
      originalAuthor: TEACHER_UID,
      createdAt: 1,
      sessionId: `${TEACHER_UID}_wall-1`,
      revoked: true,
    });
    put(WALL_COMMENT, { authorUid: STUDENT_UID, content: 'Ada' });
    put(WALL_LIKE, { authorUid: STUDENT_UID, submissionId: 's1' });
    put(`poll_sessions/uid-${ADMINS.syncedBuilding}_poll-2`, {
      teacherUid: `uid-${ADMINS.syncedBuilding}`,
      active: true,
    });
    put(`poll_sessions/uid-${ADMINS.syncedBuilding}_poll-2/votes/0_v1`, {
      questionIndex: 0,
    });
    put(`sessions/uid-${ADMINS.syncedBuilding}`, { code: 'OWN001' });
    put(`quiz_sessions/${OWN_SESSION_ID}`, {
      teacherUid: `uid-${ADMINS.syncedBuilding}`,
      status: 'active',
      code: 'GHIJKL',
      classId: 'class-1',
      classIds: ['class-1'],
    });
    put(OWN_RESPONSE, { studentUid: STUDENT_UID, answers: [] });
    await Promise.all(writes);
  });
});

describe('synced building admin', () => {
  const db = () => as(ADMINS.syncedBuilding);

  it("cannot read another teacher's roster pin_index", async () => {
    await assertFails(getDoc(doc(db(), PIN_INDEX)));
  });

  it('cannot read, update or delete a quiz response', async () => {
    await assertFails(getDoc(doc(db(), RESPONSE)));
    await assertFails(updateDoc(doc(db(), RESPONSE), { score: 100 }));
    await assertFails(deleteDoc(doc(db(), RESPONSE)));
  });

  it('cannot read live-session PINs, ledgers or video activity responses', async () => {
    await assertFails(getDoc(doc(db(), LIVE_STUDENT)));
    await assertFails(getDoc(doc(db(), LEDGER)));
    await assertFails(getDoc(doc(db(), VA_RESPONSE)));
  });

  it('cannot change or remove a live-session student record', async () => {
    await assertFails(updateDoc(doc(db(), LIVE_STUDENT), { status: 'frozen' }));
    await assertFails(deleteDoc(doc(db(), LIVE_STUDENT)));
  });

  it('cannot read guided learning, mini-app, poll or Next Up student work', async () => {
    await assertFails(getDoc(doc(db(), GL_RESPONSE)));
    await assertFails(getDoc(doc(db(), MA_SUBMISSION)));
    await assertFails(getDoc(doc(db(), POLL_ANSWER)));
    await assertFails(getDoc(doc(db(), NEXTUP_ENTRY)));
  });

  it('cannot read attempts, history, scores, archives or other student records', async () => {
    for (const path of STUDENT_READS) {
      await assertFails(getDoc(doc(db(), path)));
    }
  });

  it('cannot grade an attempt or delete ledgers, submissions or answers', async () => {
    await assertFails(updateDoc(doc(db(), ATTEMPT), { grading: { q1: 1 } }));
    for (const path of STUDENT_DELETES) {
      await assertFails(deleteDoc(doc(db(), path)));
    }
  });

  it('keeps full access to their own session as its teacher', async () => {
    await assertSucceeds(getDoc(doc(db(), OWN_RESPONSE)));
    await assertSucceeds(deleteDoc(doc(db(), OWN_RESPONSE)));
  });

  it("cannot read, list, write or reset another teacher's poll session", async () => {
    await assertFails(getDoc(doc(db(), POLL_SESSION)));
    await assertFails(
      getDocs(
        query(
          collection(db(), 'poll_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
    await assertFails(updateDoc(doc(db(), POLL_SESSION), { active: false }));
    await assertFails(
      setDoc(doc(db(), `poll_sessions/${TEACHER_UID}_poll-9`), {
        teacherUid: TEACHER_UID,
      })
    );
    await assertFails(deleteDoc(doc(db(), POLL_VOTE)));
  });

  it("cannot read another teacher's live session or write their Next Up session", async () => {
    await assertFails(getDoc(doc(db(), LIVE_SESSION)));
    await assertFails(
      updateDoc(doc(db(), NEXTUP_SESSION), { isActive: false })
    );
    await assertFails(
      setDoc(doc(db(), `nextup_sessions/${TEACHER_UID}_w2`), { isActive: true })
    );
    await assertFails(deleteDoc(doc(db(), NEXTUP_SESSION)));
  });

  it('cannot read or delete comments and likes on a revoked wall share', async () => {
    await assertFails(getDoc(doc(db(), WALL_COMMENT)));
    await assertFails(getDoc(doc(db(), WALL_LIKE)));
    await assertFails(deleteDoc(doc(db(), WALL_COMMENT)));
    await assertFails(deleteDoc(doc(db(), WALL_LIKE)));
  });

  it("cannot read another teacher's revoked wall share", async () => {
    await assertFails(getDoc(doc(db(), WALL_SHARE)));
  });

  it("cannot list, reopen or delete another teacher's wall share", async () => {
    await assertFails(
      getDocs(
        query(
          collection(db(), 'shared_activity_walls'),
          where('originalAuthor', '==', TEACHER_UID)
        )
      )
    );
    await assertFails(
      updateDoc(doc(db(), WALL_SHARE), { revoked: false, expiresAt: null })
    );
    await assertFails(deleteDoc(doc(db(), WALL_SHARE)));
  });

  it('keeps its own poll, live and Next Up sessions as their teacher', async () => {
    const own = `uid-${ADMINS.syncedBuilding}`;
    await assertSucceeds(getDoc(doc(db(), `poll_sessions/${own}_poll-2`)));
    await assertSucceeds(
      deleteDoc(doc(db(), `poll_sessions/${own}_poll-2/votes/0_v1`))
    );
    await assertSucceeds(getDoc(doc(db(), `sessions/${own}`)));
    await assertSucceeds(
      setDoc(doc(db(), `nextup_sessions/${own}_w1`), { isActive: true })
    );
  });

  it('still writes ordinary admin settings', async () => {
    await assertSucceeds(
      setDoc(doc(db(), 'admin_settings/app_settings'), { a: 1 })
    );
  });
});

describe.each([
  ['hand-made admin', ADMINS.handMade],
  ['synced super admin', ADMINS.syncedSuper],
  ['synced domain admin', ADMINS.syncedDomain],
])('%s', (_label, email) => {
  it('keeps access to student data', async () => {
    const db = as(email);
    await assertSucceeds(getDoc(doc(db, PIN_INDEX)));
    await assertSucceeds(getDoc(doc(db, RESPONSE)));
    await assertSucceeds(updateDoc(doc(db, RESPONSE), { score: 100 }));
    await assertSucceeds(getDoc(doc(db, LIVE_STUDENT)));
    await assertSucceeds(getDoc(doc(db, LEDGER)));
    await assertSucceeds(getDoc(doc(db, VA_RESPONSE)));
    await assertSucceeds(getDoc(doc(db, GL_RESPONSE)));
    await assertSucceeds(getDoc(doc(db, MA_SUBMISSION)));
    await assertSucceeds(getDoc(doc(db, POLL_ANSWER)));
    await assertSucceeds(getDoc(doc(db, NEXTUP_ENTRY)));
    await assertSucceeds(
      updateDoc(doc(db, LIVE_STUDENT), { status: 'frozen' })
    );
    await assertSucceeds(deleteDoc(doc(db, RESPONSE)));
  });

  it('keeps read, grade and delete access to the other student records', async () => {
    const db = as(email);
    for (const path of STUDENT_READS) {
      await assertSucceeds(getDoc(doc(db, path)));
    }
    await assertSucceeds(updateDoc(doc(db, ATTEMPT), { grading: { q1: 1 } }));
    for (const path of STUDENT_DELETES) {
      await assertSucceeds(deleteDoc(doc(db, path)));
    }
  });
});

describe.each([
  ['hand-made admin', ADMINS.handMade, assertSucceeds],
  ['synced super admin', ADMINS.syncedSuper, assertSucceeds],
  ['synced domain admin', ADMINS.syncedDomain, assertFails],
])('%s on session docs', (_label, email, listWithNoDistrict) => {
  it('edits polls and Next Up sessions, and lists polls with no district filter only as an admin of every district', async () => {
    const db = as(email);
    await listWithNoDistrict(
      getDocs(
        query(
          collection(db, 'poll_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
    await assertSucceeds(updateDoc(doc(db, POLL_SESSION), { active: false }));
    await assertSucceeds(
      updateDoc(doc(db, NEXTUP_SESSION), { isActive: false })
    );
  });

  it('reopens and deletes a wall share, and lists shares with no district filter only as an admin of every district', async () => {
    const db = as(email);
    await listWithNoDistrict(
      getDocs(
        query(
          collection(db, 'shared_activity_walls'),
          where('originalAuthor', '==', TEACHER_UID)
        )
      )
    );
    await assertSucceeds(updateDoc(doc(db, WALL_SHARE), { revoked: false }));
    await assertSucceeds(deleteDoc(doc(db, WALL_SHARE)));
  });

  it('reads live sessions, revoked shares and wall feedback', async () => {
    const db = as(email);
    for (const path of [LIVE_SESSION, WALL_SHARE, WALL_COMMENT, WALL_LIKE]) {
      await assertSucceeds(getDoc(doc(db, path)));
    }
  });

  it('resets votes, removes Next Up sessions and moderates wall feedback', async () => {
    const db = as(email);
    for (const path of [POLL_VOTE, WALL_COMMENT, WALL_LIKE, NEXTUP_SESSION]) {
      await assertSucceeds(deleteDoc(doc(db, path)));
    }
  });
});

describe('session teacher', () => {
  const db = () =>
    testEnv
      .authenticatedContext(TEACHER_UID, {
        email: TEACHER_EMAIL,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

  it('reads its live and poll sessions and the wall feedback on its revoked share', async () => {
    for (const path of [
      LIVE_SESSION,
      POLL_SESSION,
      WALL_SHARE,
      WALL_COMMENT,
      WALL_LIKE,
    ]) {
      await assertSucceeds(getDoc(doc(db(), path)));
    }
    await assertSucceeds(
      getDocs(
        query(
          collection(db(), 'poll_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
  });

  it('lists, reopens and deletes its own wall share', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(db(), 'shared_activity_walls'),
          where('originalAuthor', '==', TEACHER_UID)
        )
      )
    );
    await assertSucceeds(updateDoc(doc(db(), WALL_SHARE), { revoked: false }));
    await assertSucceeds(deleteDoc(doc(db(), WALL_SHARE)));
  });

  it('updates its own poll session', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `organizations/orono/members/${TEACHER_EMAIL}`),
        { status: 'active', roleId: 'teacher' }
      );
    });
    await assertSucceeds(updateDoc(doc(db(), POLL_SESSION), { active: false }));
  });

  it('resets votes, writes Next Up and moderates wall feedback', async () => {
    await seed(`organizations/orono/members/${TEACHER_EMAIL}`, {
      status: 'active',
      roleId: 'teacher',
    });
    await assertSucceeds(
      updateDoc(doc(db(), NEXTUP_SESSION), { isActive: false })
    );
    for (const path of [POLL_VOTE, WALL_COMMENT, WALL_LIKE, NEXTUP_SESSION]) {
      await assertSucceeds(deleteDoc(doc(db(), path)));
    }
  });
});

describe('another signed-in teacher', () => {
  it("cannot reach a session's docs it does not own", async () => {
    const db = as('other-teacher@orono.k12.mn.us');
    for (const path of [LIVE_SESSION, POLL_SESSION, WALL_COMMENT]) {
      await assertFails(getDoc(doc(db, path)));
    }
    await assertFails(updateDoc(doc(db, NEXTUP_SESSION), { isActive: false }));
    await assertFails(deleteDoc(doc(db, POLL_VOTE)));
  });
});
