import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  deleteField,
  where,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'fc-teacher';
const OTHER_TEACHER_UID = 'fc-other-teacher';
const STUDENT_UID = 'fc-student';
const OUTSIDER_UID = 'fc-outsider';
const CLASS_A = 'class-a';
const SESSION_PATH = 'flashcard_sessions/session-1';

let testEnv: RulesTestEnvironment;

const asTeacher = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudent = (uid: string, classIds: string[]) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      orgId: 'orono',
      classIds,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const session = (overrides: Record<string, unknown> = {}) => ({
  id: 'session-1',
  teacherUid: TEACHER_UID,
  setId: 'set-1',
  title: 'Spanish 1',
  kind: 'study',
  termLanguage: 'es-US',
  definitionLanguage: 'en-US',
  cards: [{ id: 'card-1', term: 'hola', definition: 'hello' }],
  classIds: [CLASS_A],
  classId: CLASS_A,
  status: 'active',
  createdAt: 1,
  ...overrides,
});

const progress = (overrides: Record<string, unknown> = {}) => ({
  classId: CLASS_A,
  cards: { 'card-1': { s: 1, due: 2, c: 1, w: 0 } },
  starred: [],
  round: 1,
  studyMs: 1000,
  modesUsed: ['flashcards'],
  tests: [],
  lastActiveAt: 1,
  ...overrides,
});

const seed = async (path: string, data: Record<string, unknown>) => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), path), data);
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
  await testEnv.withSecurityRulesDisabled((ctx) =>
    seedDistrictStaff(ctx.firestore(), [
      `${TEACHER_UID}@example.com`,
      `${OTHER_TEACHER_UID}@example.com`,
    ])
  );
});

describe('flashcard_sessions', () => {
  it('lets a teacher create and end their own session only', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(TEACHER_UID), SESSION_PATH), session())
    );
    await assertFails(
      setDoc(
        doc(asTeacher(OTHER_TEACHER_UID), 'flashcard_sessions/session-2'),
        session({ id: 'session-2' })
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asTeacher(TEACHER_UID), SESSION_PATH),
        { status: 'ended', endedAt: 2 },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(asTeacher(OTHER_TEACHER_UID), SESSION_PATH),
        { status: 'active' },
        { merge: true }
      )
    );
  });

  it('lets a teacher stamp and clear Speak on a session that students then read', async () => {
    const speak = {
      dialects: ['es-419'],
      preset: 'beginner',
      strict: false,
      groups: {},
      attempts: 3,
      example: true,
      unclearConfidence: 0.35,
      locked: false,
    };
    const teacherDb = asTeacher(TEACHER_UID);
    await assertSucceeds(
      setDoc(doc(teacherDb, SESSION_PATH), session({ speak }))
    );
    const read = await getDoc(
      doc(asStudent(STUDENT_UID, [CLASS_A]), SESSION_PATH)
    );
    expect(read.get('speak.locked')).toBe(false);
    expect(read.get('speak.unclearConfidence')).toBe(0.35);
    await assertSucceeds(
      setDoc(
        doc(teacherDb, SESSION_PATH),
        { speak: { ...speak, locked: true } },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(asStudent(STUDENT_UID, [CLASS_A]), SESSION_PATH),
        { speak: null },
        { merge: true }
      )
    );
  });

  it('lets the teacher sync set fixes into an open Check, and no one else', async () => {
    const check = session({ kind: 'check', checkMode: 'write' });
    await seed(SESSION_PATH, check);
    await seed(`${SESSION_PATH}/content/cards`, { cards: check.cards });
    const teacherDb = asTeacher(TEACHER_UID);
    const fixed = [{ id: 'card-1', term: 'hola', definition: 'hi' }];
    await assertSucceeds(
      getDocs(
        query(
          collection(teacherDb, 'flashcard_sessions'),
          where('teacherUid', '==', TEACHER_UID),
          where('setId', '==', 'set-1'),
          where('kind', '==', 'check'),
          where('status', '==', 'active')
        )
      )
    );
    await assertSucceeds(
      getDoc(doc(teacherDb, `${SESSION_PATH}/content/cards`))
    );
    await assertSucceeds(
      updateDoc(doc(teacherDb, SESSION_PATH), { cards: fixed, title: 'New' })
    );
    await assertSucceeds(
      setDoc(
        doc(teacherDb, `${SESSION_PATH}/content/cards`),
        { cards: fixed },
        { merge: true }
      )
    );
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    expect((await getDoc(doc(studentDb, SESSION_PATH))).get('cards')).toEqual(
      fixed
    );
    await assertFails(
      updateDoc(doc(studentDb, SESSION_PATH), { cards: check.cards })
    );
    const otherDb = asTeacher(OTHER_TEACHER_UID);
    await assertFails(
      updateDoc(doc(otherDb, SESSION_PATH), { cards: check.cards })
    );
    await assertFails(
      setDoc(doc(otherDb, `${SESSION_PATH}/content/cards`), {
        cards: check.cards,
      })
    );
    await assertFails(getDoc(doc(otherDb, SESSION_PATH)));
  });

  it('denies students creating sessions', async () => {
    await assertFails(
      setDoc(
        doc(asStudent(STUDENT_UID, [CLASS_A]), SESSION_PATH),
        session({ teacherUid: STUDENT_UID })
      )
    );
  });

  it('gates student reads by class or pointer', async () => {
    await seed(SESSION_PATH, session());
    await assertSucceeds(
      getDoc(doc(asStudent(STUDENT_UID, [CLASS_A]), SESSION_PATH))
    );
    await assertFails(
      getDoc(doc(asStudent(OUTSIDER_UID, ['class-z']), SESSION_PATH))
    );
    await seed(`student_assignments/${OUTSIDER_UID}/items/session-1`, {
      kind: 'flashcards',
      sessionId: 'session-1',
      teacherUid: TEACHER_UID,
      classId: CLASS_A,
      createdAt: 1,
      updatedAt: 1,
    });
    await assertSucceeds(
      getDoc(doc(asStudent(OUTSIDER_UID, ['class-z']), SESSION_PATH))
    );
    await assertFails(
      getDoc(doc(testEnv.unauthenticatedContext().firestore(), SESSION_PATH))
    );
  });

  it('allows the student class-list query', async () => {
    await seed(SESSION_PATH, session());
    await assertSucceeds(
      getDocs(
        query(
          collection(asStudent(STUDENT_UID, [CLASS_A]), 'flashcard_sessions'),
          where('classIds', 'array-contains-any', [CLASS_A]),
          where('status', '==', 'active')
        )
      )
    );
  });

  it('allows the class query a multi-class student really sends', async () => {
    await seed(SESSION_PATH, session());
    const db = asStudent(STUDENT_UID, [CLASS_A, 'class-b']);
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'flashcard_sessions'),
          where('classIds', 'array-contains-any', [CLASS_A, 'class-b']),
          where('status', '==', 'active')
        )
      )
    );
    await seed(
      'flashcard_sessions/session-2',
      session({
        id: 'session-2',
        classIds: ['class-b'],
        classId: 'class-b',
        status: 'ended',
        endedAt: 2,
      })
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'flashcard_sessions'),
          where('classIds', 'array-contains-any', ['class-b']),
          where('status', '==', 'ended'),
          orderBy('endedAt', 'desc'),
          limit(50)
        )
      )
    );
  });

  it("keeps one teacher out of another teacher's sessions", async () => {
    await seed(SESSION_PATH, session());
    const otherDb = asTeacher(OTHER_TEACHER_UID);
    await assertFails(getDoc(doc(otherDb, SESSION_PATH)));
    await assertFails(getDocs(collection(otherDb, 'flashcard_sessions')));
    await assertFails(
      getDocs(
        query(
          collection(otherDb, 'flashcard_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(otherDb, 'flashcard_sessions'),
          where('teacherUid', '==', OTHER_TEACHER_UID)
        )
      )
    );
  });

  it('denies an unconstrained student query over the collection', async () => {
    await seed(SESSION_PATH, session());
    const outsiderDb = asStudent(OUTSIDER_UID, ['class-z']);
    await assertFails(getDocs(collection(outsiderDb, 'flashcard_sessions')));
    await assertFails(
      getDocs(
        query(
          collection(outsiderDb, 'flashcard_sessions'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
    await assertFails(
      getDocs(
        query(
          collection(outsiderDb, 'flashcard_sessions'),
          where('classIds', 'array-contains-any', [CLASS_A]),
          where('status', '==', 'active')
        )
      )
    );
  });

  it('keeps a roster-targeted session off the open collection', async () => {
    await seed(SESSION_PATH, session({ classIds: [], classId: '' }));
    const outsiderDb = asStudent(OUTSIDER_UID, ['class-z']);
    await assertFails(getDoc(doc(outsiderDb, SESSION_PATH)));
    await assertFails(getDocs(collection(outsiderDb, 'flashcard_sessions')));
    await assertFails(
      getDocs(
        query(
          collection(outsiderDb, 'flashcard_sessions'),
          where('classIds', '==', []),
          where('status', '==', 'active')
        )
      )
    );
    await seed(`student_assignments/${OUTSIDER_UID}/items/session-1`, {
      kind: 'flashcards',
      sessionId: 'session-1',
      teacherUid: TEACHER_UID,
      classId: '',
      createdAt: 1,
      updatedAt: 1,
    });
    await assertSucceeds(getDoc(doc(outsiderDb, SESSION_PATH)));
  });
});

describe('flashcard_sessions progress', () => {
  const progressPath = `${SESSION_PATH}/progress/${STUDENT_UID}`;

  it('lets a class student write their own progress', async () => {
    await seed(SESSION_PATH, session());
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    await assertSucceeds(setDoc(doc(studentDb, progressPath), progress()));
    await assertSucceeds(
      setDoc(
        doc(studentDb, progressPath),
        { round: 2, lastActiveAt: 2 },
        { merge: true }
      )
    );
    await assertSucceeds(getDoc(doc(studentDb, progressPath)));
    await assertFails(
      setDoc(
        doc(studentDb, `${SESSION_PATH}/progress/${OUTSIDER_UID}`),
        progress()
      )
    );
  });

  it('rejects server-owned score fields from students', async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    await assertFails(
      setDoc(
        doc(studentDb, progressPath),
        progress({ submittedAt: 5, score: 1, total: 1 })
      )
    );
  });

  it('keeps mastery server-owned in a flashcards-mode Check', async () => {
    await seed(
      SESSION_PATH,
      session({ kind: 'check', checkMode: 'flashcards' })
    );
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const ref = doc(studentDb, progressPath);
    const { cards: _cards, ...withoutCards } = progress();
    await assertFails(setDoc(ref, progress()));
    await assertSucceeds(setDoc(ref, withoutCards));
    await assertFails(
      setDoc(
        ref,
        { cards: { 'card-1': { s: 4, due: 1, c: 4, w: 0 } } },
        { merge: true }
      )
    );

    const serverCards = { 'card-1': { s: 1, due: 2, c: 1, w: 0 } };
    await seed(progressPath, { ...withoutCards, cards: serverCards });
    await assertSucceeds(
      setDoc(ref, { round: 2, lastActiveAt: 2 }, { merge: true })
    );
    await assertFails(
      setDoc(
        ref,
        { cards: { 'card-1': { s: 4, due: 1, c: 4, w: 0 } } },
        { merge: true }
      )
    );
    await assertFails(setDoc(ref, { ...withoutCards, cards: {} }));
    const own = await assertSucceeds(getDoc(ref));
    expect(own.data()?.cards).toEqual(serverCards);
    await assertFails(
      getDoc(doc(asStudent(OUTSIDER_UID, [CLASS_A]), progressPath))
    );
    const teacherView = await assertSucceeds(
      getDoc(doc(asTeacher(TEACHER_UID), progressPath))
    );
    expect(teacherView.data()?.cards).toEqual(serverCards);
  });

  it('still lets students write cards in write- and test-mode Checks', async () => {
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    for (const checkMode of ['write', 'test']) {
      await testEnv.clearFirestore();
      await seed(SESSION_PATH, session({ kind: 'check', checkMode }));
      await assertSucceeds(setDoc(doc(studentDb, progressPath), progress()));
      await assertSucceeds(
        setDoc(
          doc(studentDb, progressPath),
          { cards: { 'card-1': { s: 2, due: 3, c: 2, w: 0 } } },
          { merge: true }
        )
      );
    }
  });

  it('freezes progress after submit, close, or end', async () => {
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);

    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    await seed(progressPath, progress({ submittedAt: 5, score: 1, total: 1 }));
    await assertFails(
      setDoc(doc(studentDb, progressPath), { round: 3 }, { merge: true })
    );

    await testEnv.clearFirestore();
    await seed(SESSION_PATH, session({ closeAt: Date.now() - 600000 }));
    await assertFails(setDoc(doc(studentDb, progressPath), progress()));

    await testEnv.clearFirestore();
    await seed(SESSION_PATH, session({ status: 'ended' }));
    await assertFails(setDoc(doc(studentDb, progressPath), progress()));
  });

  it('needs a class or a pointer to write progress on a roster-targeted session', async () => {
    await seed(SESSION_PATH, session({ classIds: [], classId: '' }));
    const outsiderDb = asStudent(OUTSIDER_UID, ['class-z']);
    const outsiderProgress = `${SESSION_PATH}/progress/${OUTSIDER_UID}`;
    await assertFails(
      setDoc(doc(outsiderDb, outsiderProgress), progress({ classId: '' }))
    );
    await seed(`student_assignments/${OUTSIDER_UID}/items/session-1`, {
      kind: 'flashcards',
      sessionId: 'session-1',
      teacherUid: TEACHER_UID,
      classId: '',
      createdAt: 1,
      updatedAt: 1,
    });
    await assertSucceeds(
      setDoc(doc(outsiderDb, outsiderProgress), progress({ classId: '' }))
    );
  });

  it('lets a rostered student join a classless session with an empty classId', async () => {
    await seed(SESSION_PATH, session({ classIds: [], classId: '' }));
    await seed(`student_assignments/${STUDENT_UID}/items/session-1`, {
      kind: 'flashcards',
      sessionId: 'session-1',
      teacherUid: TEACHER_UID,
      classId: '',
      createdAt: 1,
      updatedAt: 1,
    });
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    await assertSucceeds(
      setDoc(doc(studentDb, progressPath), progress({ classId: '' }))
    );
  });

  it('accepts Speak progress and lets the student and teacher read it', async () => {
    await seed(SESSION_PATH, session());
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const speak = {
      'card-1': { s: 2, due: 3, c: 1, w: 0, best: 88, last: 80, tries: 2 },
    };
    const speakSounds = { r: { n: 3, m: 1, f: 1 }, a: { n: 6, m: 0, f: 0 } };
    await assertSucceeds(
      setDoc(
        doc(studentDb, progressPath),
        progress({ speak, speakRound: 2, speakSounds })
      )
    );
    await assertSucceeds(
      setDoc(
        doc(studentDb, progressPath),
        { speakRound: 3, lastActiveAt: 3 },
        { merge: true }
      )
    );
    const own = await getDoc(doc(studentDb, progressPath));
    expect(own.get('speakRound')).toBe(3);
    const teacherView = await getDoc(doc(asTeacher(TEACHER_UID), progressPath));
    expect(teacherView.get('speakSounds')).toEqual(speakSounds);
    await assertFails(getDoc(doc(asTeacher(OTHER_TEACHER_UID), progressPath)));
  });

  it('rejects malformed or oversized Speak progress', async () => {
    await seed(SESSION_PATH, session());
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const tooMany = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`k${i}`, { n: 1, m: 0, f: 0 }])
      );
    await assertFails(
      setDoc(doc(studentDb, progressPath), progress({ speak: ['card-1'] }))
    );
    await assertFails(
      setDoc(doc(studentDb, progressPath), progress({ speakRound: '2' }))
    );
    await assertFails(
      setDoc(doc(studentDb, progressPath), progress({ speakSounds: 'r' }))
    );
    await assertFails(
      setDoc(doc(studentDb, progressPath), progress({ speak: tooMany(501) }))
    );
    await assertSucceeds(
      setDoc(doc(studentDb, progressPath), progress({ speak: tooMany(500) }))
    );
    await assertFails(
      setDoc(
        doc(studentDb, progressPath),
        progress({ speakSounds: tooMany(393) })
      )
    );
    await assertSucceeds(
      setDoc(
        doc(studentDb, progressPath),
        progress({ speakSounds: tooMany(392) })
      )
    );
    await assertFails(
      setDoc(doc(studentDb, progressPath), progress({ speakAudio: 'x' }))
    );
  });

  it('keeps other students out and lets the teacher read and reset', async () => {
    await seed(SESSION_PATH, session());
    await seed(progressPath, progress());
    await assertFails(
      getDoc(doc(asStudent(OUTSIDER_UID, [CLASS_A]), progressPath))
    );
    await assertFails(
      setDoc(
        doc(
          asStudent(OUTSIDER_UID, ['class-z']),
          `${SESSION_PATH}/progress/${OUTSIDER_UID}`
        ),
        progress()
      )
    );
    const teacherDb = asTeacher(TEACHER_UID);
    await assertSucceeds(
      getDocs(collection(teacherDb, `${SESSION_PATH}/progress`))
    );
    await assertFails(
      getDocs(
        collection(asTeacher(OTHER_TEACHER_UID), `${SESSION_PATH}/progress`)
      )
    );
    await assertSucceeds(deleteDoc(doc(teacherDb, progressPath)));
  });

  it("lets only the session teacher set one student's results, and nothing else", async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    await seed(
      progressPath,
      progress({ submittedAt: 5, score: 1, total: 1, answerLog: [] })
    );
    const shown = {
      mode: 'shown',
      visibility: 'score-only',
      publishedAt: 9,
      expiresAt: null,
    };
    const teacherDb = asTeacher(TEACHER_UID);
    await assertSucceeds(
      updateDoc(doc(teacherDb, progressPath), { resultsOverride: shown })
    );
    await assertSucceeds(
      updateDoc(doc(teacherDb, progressPath), {
        resultsOverride: deleteField(),
      })
    );
    await assertFails(
      updateDoc(doc(teacherDb, progressPath), { resultsOverride: 'shown' })
    );
    await assertFails(
      updateDoc(doc(teacherDb, progressPath), {
        resultsOverride: shown,
        score: 1,
        total: 2,
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(OTHER_TEACHER_UID), progressPath), {
        resultsOverride: shown,
      })
    );
    await assertFails(
      updateDoc(doc(asStudent(STUDENT_UID, [CLASS_A]), progressPath), {
        resultsOverride: shown,
      })
    );
  });

  it("keeps a student's writes from touching the teacher's results setting", async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    await assertFails(
      setDoc(
        doc(studentDb, progressPath),
        progress({ resultsOverride: { mode: 'hidden', publishedAt: 1 } })
      )
    );
    await seed(
      progressPath,
      progress({ resultsOverride: { mode: 'hidden', publishedAt: 1 } })
    );
    await assertSucceeds(
      setDoc(
        doc(studentDb, progressPath),
        { round: 2, lastActiveAt: 2 },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(studentDb, progressPath),
        { lastActiveAt: 3, resultsOverride: deleteField() },
        { merge: true }
      )
    );
  });

  it('lets a submitted student raise their results tab-away count and lock, never lower or unlock', async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    await seed(progressPath, progress());
    await assertFails(
      updateDoc(doc(studentDb, progressPath), { resultsTabWarnings: 1 })
    );
    await seed(
      progressPath,
      progress({ submittedAt: 5, score: 1, total: 2, resultsTabWarnings: 1 })
    );
    await assertSucceeds(
      updateDoc(doc(studentDb, progressPath), { resultsTabWarnings: 2 })
    );
    await assertSucceeds(
      updateDoc(doc(studentDb, progressPath), {
        resultsTabWarnings: 3,
        resultsLockedOut: true,
        resultsLockedOutAt: 9,
      })
    );
    await assertFails(
      updateDoc(doc(studentDb, progressPath), { resultsTabWarnings: 0 })
    );
    await assertFails(
      updateDoc(doc(studentDb, progressPath), { resultsLockedOut: false })
    );
    await assertFails(
      updateDoc(doc(studentDb, progressPath), {
        resultsTabWarnings: 4,
        score: 2,
      })
    );
    await assertFails(
      updateDoc(doc(asStudent('other-student', [CLASS_A]), progressPath), {
        resultsTabWarnings: 4,
      })
    );
  });

  it('lets a student stamp the time limit once, raise a hand and count tab switches up, never touch attempts', async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const ref = doc(studentDb, progressPath);
    const now = Date.now();
    for (const forged of [
      now + 5 * 60_000,
      now + 30_000,
      now,
      now - 24 * 60 * 60_000,
      Timestamp.fromMillis(now - 60_000),
      Timestamp.fromMillis(now + 30_000),
    ])
      await assertFails(setDoc(ref, progress({ attemptStartedAt: forged })));
    await seed(progressPath, progress());
    await assertFails(setDoc(ref, { attemptStartedAt: now }, { merge: true }));
    await assertSucceeds(
      setDoc(ref, progress({ attemptStartedAt: serverTimestamp() }))
    );
    await assertFails(
      setDoc(ref, { attemptStartedAt: serverTimestamp() }, { merge: true })
    );
    await assertFails(
      setDoc(ref, { attemptStartedAt: deleteField() }, { merge: true })
    );
    await assertFails(setDoc(ref, { attemptStartedAt: now }, { merge: true }));
    await seed(progressPath, progress({ attemptStartedAt: now - 60_000 }));
    await assertSucceeds(setDoc(ref, { round: 2 }, { merge: true }));
    await assertFails(
      setDoc(ref, { attemptStartedAt: serverTimestamp() }, { merge: true })
    );
    await assertSucceeds(
      setDoc(ref, { handRaisedAt: now, tabSwitchWarnings: 1 }, { merge: true })
    );
    await assertSucceeds(
      setDoc(ref, { handRaisedAt: null, tabSwitchWarnings: 2 }, { merge: true })
    );
    await assertFails(setDoc(ref, { tabSwitchWarnings: 0 }, { merge: true }));
    await assertFails(setDoc(ref, { handRaisedAt: 'up' }, { merge: true }));
    await assertFails(setDoc(ref, { completedAttempts: 0 }, { merge: true }));
    await assertFails(setDoc(ref, { forcedSubmit: 'time' }, { merge: true }));
    await assertSucceeds(
      updateDoc(doc(studentDb, progressPath), { handRaisedAt: now })
    );
    const teacherDb = asTeacher(TEACHER_UID);
    await assertSucceeds(
      updateDoc(doc(teacherDb, progressPath), { handRaisedAt: null })
    );
    await assertFails(
      updateDoc(doc(teacherDb, progressPath), { tabSwitchWarnings: 0 })
    );
  });

  it('takes answers on a timed Check only once its clock has started', async () => {
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const ref = doc(studentDb, progressPath);
    const answer = { 'card-1': { response: 'hola', attempts: 1, done: true } };
    await seed(
      SESSION_PATH,
      session({
        kind: 'check',
        checkMode: 'write',
        rules: { attemptLimit: 1, sessionOptions: { timeLimitMinutes: 10 } },
      })
    );
    await assertFails(setDoc(ref, progress({ checkLog: answer })));
    await assertSucceeds(
      setDoc(
        ref,
        progress({ checkLog: answer, attemptStartedAt: serverTimestamp() })
      )
    );
    await assertSucceeds(
      setDoc(ref, { checkLog: answer, lastActiveAt: 2 }, { merge: true })
    );
    await assertSucceeds(getDoc(ref));
    await seed(progressPath, progress({ checkLog: answer }));
    await assertFails(setDoc(ref, { lastActiveAt: 3 }, { merge: true }));
    await assertSucceeds(
      setDoc(
        ref,
        { lastActiveAt: 3, attemptStartedAt: serverTimestamp() },
        { merge: true }
      )
    );
    const pointerPath = `student_assignments/${STUDENT_UID}/items/session-1`;
    const pointer = (timeMultiplier: number | string) => ({
      kind: 'flashcards',
      sessionId: 'session-1',
      teacherUid: TEACHER_UID,
      classId: CLASS_A,
      override: { timeMultiplier },
      createdAt: 1,
      updatedAt: 1,
    });
    await seed(progressPath, progress());
    await seed(pointerPath, pointer(1.5));
    await assertFails(
      setDoc(ref, { checkLog: answer, lastActiveAt: 4 }, { merge: true })
    );
    await seed(pointerPath, pointer('unlimited'));
    await assertSucceeds(
      setDoc(ref, { checkLog: answer, lastActiveAt: 4 }, { merge: true })
    );
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    await seed(progressPath, progress());
    await assertSucceeds(
      setDoc(ref, { checkLog: answer, lastActiveAt: 4 }, { merge: true })
    );
  });

  it('lets a student append and close tab exits, and the teacher read them', async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const ref = doc(studentDb, progressPath);
    const open1 = { leftAt: 100, attempt: 0 };
    const closed1 = {
      ...open1,
      returnedAt: 200,
      durationMs: 100,
      outcome: 'returned',
    };
    const open2 = { leftAt: 300, attempt: 0 };
    await assertFails(
      setDoc(ref, progress({ tabExits: [open1, { leftAt: 150, attempt: 0 }] }))
    );
    await assertFails(setDoc(ref, progress({ tabExits: [{ leftAt: 'x' }] })));
    await assertFails(setDoc(ref, progress({ tabExits: { 0: open1 } })));
    await assertSucceeds(setDoc(ref, progress({ tabExits: [open1] })));
    await assertSucceeds(setDoc(ref, { studyMs: 5 }, { merge: true }));
    await assertSucceeds(updateDoc(ref, { tabExits: [closed1] }));
    await assertSucceeds(
      setDoc(ref, { tabExits: [closed1, open2] }, { merge: true })
    );
    await assertFails(
      setDoc(
        ref,
        { tabExits: [{ ...closed1, durationMs: 1 }, open2] },
        { merge: true }
      )
    );
    await assertFails(setDoc(ref, { tabExits: [] }, { merge: true }));
    await assertFails(
      setDoc(
        ref,
        { tabExits: [closed1, { ...open2, outcome: 'cheated' }] },
        { merge: true }
      )
    );
    const own = await assertSucceeds(getDoc(ref));
    expect(own.data()?.tabExits).toEqual([closed1, open2]);
    const teacherView = await assertSucceeds(
      getDoc(doc(asTeacher(TEACHER_UID), progressPath))
    );
    expect(teacherView.data()?.tabExits).toHaveLength(2);
    await assertFails(
      getDoc(doc(asStudent(OUTSIDER_UID, [CLASS_A]), progressPath))
    );
    await assertFails(
      updateDoc(doc(asTeacher(TEACHER_UID), progressPath), { tabExits: [] })
    );
  });

  it('lets a student copy only their own pointer card subset onto progress', async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
    const ref = doc(studentDb, progressPath);
    await assertFails(setDoc(ref, progress({ cardSubset: ['card-1'] })));
    await assertSucceeds(setDoc(ref, progress({ cardSubset: null })));
    await seed(`student_assignments/${STUDENT_UID}/items/session-1`, {
      kind: 'quiz',
      sessionId: 'session-1',
      teacherUid: 'someone-else',
      classId: CLASS_A,
      override: { questionIds: ['card-1'] },
      createdAt: 1,
      updatedAt: 1,
    });
    await assertFails(setDoc(ref, { cardSubset: ['card-1'] }, { merge: true }));
    await seed(`student_assignments/${STUDENT_UID}/items/session-1`, {
      kind: 'flashcards',
      sessionId: 'session-1',
      teacherUid: TEACHER_UID,
      classId: CLASS_A,
      override: { questionIds: ['card-1', 'card-2'] },
      createdAt: 1,
      updatedAt: 1,
    });
    await assertFails(setDoc(ref, { cardSubset: ['card-1'] }, { merge: true }));
    await assertSucceeds(
      setDoc(ref, { cardSubset: ['card-1', 'card-2'] }, { merge: true })
    );
    await assertSucceeds(setDoc(ref, { studyMs: 5 }, { merge: true }));
    await assertFails(
      updateDoc(doc(asTeacher(TEACHER_UID), progressPath), {
        cardSubset: ['card-1'],
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(TEACHER_UID), progressPath), {
        cardSubset: deleteField(),
      })
    );
    await seed(
      progressPath,
      progress({ submittedAt: 5, score: 1, total: 1, cardSubset: null })
    );
    await assertFails(
      setDoc(ref, { cardSubset: ['card-1', 'card-2'] }, { merge: true })
    );
  });

  describe.each([
    ['open to every class', {}],
    [
      'with period access',
      {
        periodAccess: {
          [CLASS_A]: {
            state: 'open',
            openAt: Date.now() - 60_000,
            closeAt: Date.now() + 60 * 60_000,
          },
        },
      },
    ],
  ])('a full timed Check %s stays inside the expression limit', (_n, extra) => {
    const answer = { 'card-1': { response: 'hola', attempts: 1, done: true } };
    const closed = (at: number) => ({
      leftAt: at,
      attempt: 1,
      returnedAt: at + 5,
      durationMs: 5,
      outcome: 'returned',
    });
    const full = {
      attemptStartedAt: 5,
      cardSubset: ['card-1'],
      checkLog: answer,
      handRaisedAt: 3,
      tabSwitchWarnings: 1,
      tabExits: [closed(100), { leftAt: 300, attempt: 1 }],
      speak: {},
      speakRound: 1,
      speakSounds: {},
      resultsTabWarnings: 1,
      resultsLockedOut: false,
      completedAttempts: 1,
    };

    it.each([
      [
        'saving answers',
        full,
        { checkLog: answer, cards: {}, studyMs: 5, lastActiveAt: 2 },
      ],
      [
        'starting the clock',
        { ...full, attemptStartedAt: null, checkLog: null },
        { attemptStartedAt: serverTimestamp(), lastActiveAt: 2 },
      ],
      [
        'copying the card subset',
        { ...full, cardSubset: null },
        { cardSubset: ['card-1'] },
      ],
      ['closing a tab exit', full, { tabExits: [closed(100), closed(300)] }],
      [
        'opening a tab exit',
        { ...full, tabExits: [closed(100)] },
        { tabExits: [closed(100), { leftAt: 300, attempt: 1 }] },
      ],
      ['raising a hand', full, { handRaisedAt: 9 }],
    ])('%s', async (_name, before, write) => {
      await seed(
        SESSION_PATH,
        session({
          kind: 'check',
          checkMode: 'write',
          receipts: true,
          orgId: 'orono',
          classIds: [],
          openAt: Date.now() - 60_000,
          closeAt: Date.now() + 60 * 60_000,
          rules: { sessionOptions: { timeLimitMinutes: 10 } },
          ...extra,
        })
      );
      await seed(`${SESSION_PATH}/seats/${STUDENT_UID}`, { classId: CLASS_A });
      await seed(`student_assignments/${STUDENT_UID}/items/session-1`, {
        kind: 'flashcards',
        sessionId: 'session-1',
        teacherUid: TEACHER_UID,
        classId: CLASS_A,
        override: { questionIds: ['card-1'], timeMultiplier: 1.5 },
        createdAt: 1,
        updatedAt: 1,
      });
      await seed(progressPath, progress(before));
      await assertSucceeds(
        updateDoc(doc(asStudent(STUDENT_UID, [CLASS_A]), progressPath), write)
      );
    });
  });

  describe('results a student may not see yet', () => {
    const receiptPath = `${SESSION_PATH}/receipts/${STUDENT_UID}`;
    const submitted = (overrides: Record<string, unknown> = {}) =>
      progress({
        submittedAt: 5,
        score: 1,
        total: 1,
        answerLog: [{ cardId: 'card-1', response: 'hola', correct: true }],
        hasReceipt: true,
        ...overrides,
      });
    const check = (overrides: Record<string, unknown> = {}) =>
      session({
        kind: 'check',
        checkMode: 'write',
        receipts: true,
        ...overrides,
      });
    const shown = { mode: 'shown', visibility: 'score-only', publishedAt: 1 };
    const hidden = { mode: 'hidden', publishedAt: 1 };
    const past = Date.now() - 60_000;
    const future = Date.now() + 60 * 60_000;

    it.each([
      ['never published', {}, {}, false],
      ['unpublished', { scoreVisibility: 'none' }, {}, false],
      ['published', { scoreVisibility: 'score-only' }, {}, true],
      ['published at an older level', { scoreVisibility: 'score' }, {}, true],
      [
        'hidden for this student',
        { scoreVisibility: 'score-only' },
        { resultsOverride: hidden },
        false,
      ],
      ['shown to this student', {}, { resultsOverride: shown }, true],
      [
        'shown to this student until later',
        {},
        { resultsOverride: { ...shown, expiresAt: future } },
        true,
      ],
      [
        'shown to this student until a time that passed',
        {},
        { resultsOverride: { ...shown, expiresAt: past } },
        false,
      ],
      ['submitted before receipts', {}, { hasReceipt: deleteField() }, true],
    ])(
      'opens the score only with the results: %s',
      async (_name, sessionOver, progressOver, readable) => {
        await seed(SESSION_PATH, check(sessionOver));
        const data: Record<string, unknown> = submitted(progressOver);
        if ('hasReceipt' in progressOver) delete data.hasReceipt;
        await seed(progressPath, data);
        await seed(receiptPath, { submittedAt: 5, total: 1 });
        const own = doc(asStudent(STUDENT_UID, [CLASS_A]), progressPath);
        await (readable ? assertSucceeds : assertFails)(getDoc(own));
        const teacherDb = asTeacher(TEACHER_UID);
        await assertSucceeds(getDoc(doc(teacherDb, progressPath)));
        await assertSucceeds(
          getDocs(collection(teacherDb, `${SESSION_PATH}/progress`))
        );
      }
    );

    it('keeps the receipt readable by its student and writable by nobody else', async () => {
      await seed(SESSION_PATH, check());
      await seed(receiptPath, { submittedAt: 5, total: 1 });
      const studentDb = asStudent(STUDENT_UID, [CLASS_A]);
      const teacherDb = asTeacher(TEACHER_UID);
      await assertSucceeds(getDoc(doc(studentDb, receiptPath)));
      await assertSucceeds(getDoc(doc(teacherDb, receiptPath)));
      await assertFails(
        getDoc(doc(asStudent(OUTSIDER_UID, [CLASS_A]), receiptPath))
      );
      await assertFails(getDoc(doc(asTeacher(OTHER_TEACHER_UID), receiptPath)));
      await assertFails(
        setDoc(
          doc(studentDb, receiptPath),
          { resultsOverride: shown },
          { merge: true }
        )
      );
      await assertFails(deleteDoc(doc(studentDb, receiptPath)));
      await assertFails(
        updateDoc(doc(asTeacher(OTHER_TEACHER_UID), receiptPath), {
          resultsOverride: shown,
        })
      );
      await assertFails(
        updateDoc(doc(teacherDb, receiptPath), { submittedAt: 6 })
      );
      await assertSucceeds(
        setDoc(
          doc(teacherDb, receiptPath),
          { resultsOverride: shown },
          { merge: true }
        )
      );
      await assertSucceeds(deleteDoc(doc(teacherDb, receiptPath)));
      await assertSucceeds(
        setDoc(
          doc(teacherDb, receiptPath),
          { resultsOverride: deleteField() },
          { merge: true }
        )
      );
    });

    it('replaces an old end time when a shown student is hidden, and clears cleanly', async () => {
      await seed(SESSION_PATH, check());
      await seed(progressPath, submitted());
      await seed(receiptPath, { submittedAt: 5, total: 1 });
      const teacherDb = asTeacher(TEACHER_UID);
      const save = (resultsOverride: unknown) =>
        setDoc(
          doc(teacherDb, receiptPath),
          { resultsOverride },
          { mergeFields: ['resultsOverride'] }
        );
      const stored = async () =>
        (await getDoc(doc(teacherDb, receiptPath))).data();
      await assertSucceeds(save({ ...shown, expiresAt: future }));
      await assertSucceeds(save(hidden));
      expect(await stored()).toEqual({
        submittedAt: 5,
        total: 1,
        resultsOverride: hidden,
      });
      await assertSucceeds(save(deleteField()));
      expect(await stored()).toEqual({ submittedAt: 5, total: 1 });
      await assertSucceeds(deleteDoc(doc(teacherDb, receiptPath)));
      await assertSucceeds(save(deleteField()));
    });

    it('never lets a student claim or drop the receipt marker', async () => {
      await seed(SESSION_PATH, check());
      const ref = doc(asStudent(STUDENT_UID, [CLASS_A]), progressPath);
      await assertFails(setDoc(ref, progress({ hasReceipt: true })));
      await seed(progressPath, submitted());
      await assertFails(updateDoc(ref, { hasReceipt: deleteField() }));
      await assertFails(updateDoc(ref, { resultsOverride: shown }));
    });

    it('cuts off an open listener when a hidden submission lands', async () => {
      await seed(SESSION_PATH, check());
      await seed(progressPath, progress());
      const seen: unknown[] = [];
      let stop = () => undefined as void;
      let opened = () => undefined as void;
      const open = new Promise<void>((resolve) => {
        opened = resolve;
      });
      const denied = new Promise<string>((resolve) => {
        stop = onSnapshot(
          doc(asStudent(STUDENT_UID, [CLASS_A]), progressPath),
          (snap) => {
            seen.push(snap.get('score'));
            opened();
          },
          (error) => resolve(error.code)
        );
      });
      await open;
      await seed(progressPath, submitted());
      await expect(denied).resolves.toBe('permission-denied');
      expect(seen.every((score) => score === undefined)).toBe(true);
      stop();
    });
  });

  it('lets the session teacher unlock a student’s results', async () => {
    await seed(SESSION_PATH, session({ kind: 'check', checkMode: 'write' }));
    await seed(
      progressPath,
      progress({
        submittedAt: 5,
        resultsTabWarnings: 3,
        resultsLockedOut: true,
        resultsLockedOutAt: 9,
      })
    );
    const unlock = {
      resultsTabWarnings: 2,
      resultsLockedOut: false,
      resultsLockedOutAt: deleteField(),
    };
    await assertFails(
      updateDoc(doc(asTeacher(OTHER_TEACHER_UID), progressPath), unlock)
    );
    await assertSucceeds(
      updateDoc(doc(asTeacher(TEACHER_UID), progressPath), unlock)
    );
  });
});

describe('flashcard_sessions PLC link', () => {
  const linked = { kind: 'check', plcId: 'plc-1', syncGroupId: 'set-1' };
  beforeEach(() =>
    seed('plcs/plc-1', { name: 'Spanish PLC', memberUids: [TEACHER_UID] })
  );

  it('lets a PLC member link a check and read it back', async () => {
    const db = asTeacher(TEACHER_UID);
    await assertSucceeds(setDoc(doc(db, SESSION_PATH), session(linked)));
    const snap = await assertSucceeds(getDoc(doc(db, SESSION_PATH)));
    expect(snap.data()?.syncGroupId).toBe('set-1');
    await assertSucceeds(
      setDoc(doc(db, SESSION_PATH), { status: 'ended' }, { merge: true })
    );
  });

  it('refuses a link to a PLC the teacher is not in', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(OTHER_TEACHER_UID), 'flashcard_sessions/session-2'),
        session({ ...linked, id: 'session-2', teacherUid: OTHER_TEACHER_UID })
      )
    );
    await seed(
      'flashcard_sessions/session-3',
      session({ id: 'session-3', kind: 'check', teacherUid: OTHER_TEACHER_UID })
    );
    await assertFails(
      setDoc(
        doc(asTeacher(OTHER_TEACHER_UID), 'flashcard_sessions/session-3'),
        { plcId: 'plc-1', syncGroupId: 'set-1' },
        { merge: true }
      )
    );
  });

  it('refuses a new syncGroupId from a teacher who left', async () => {
    await seed(
      SESSION_PATH,
      session({ ...linked, teacherUid: OTHER_TEACHER_UID })
    );
    await assertFails(
      setDoc(
        doc(asTeacher(OTHER_TEACHER_UID), SESSION_PATH),
        { syncGroupId: 'other-set' },
        { merge: true }
      )
    );
  });

  it('refuses a link with no syncGroupId', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(TEACHER_UID), SESSION_PATH),
        session({ kind: 'check', plcId: 'plc-1' })
      )
    );
  });

  it('lets a teacher who left still edit and unlink their check', async () => {
    await seed(
      SESSION_PATH,
      session({ ...linked, teacherUid: OTHER_TEACHER_UID })
    );
    const db = asTeacher(OTHER_TEACHER_UID);
    await assertSucceeds(
      setDoc(doc(db, SESSION_PATH), { status: 'ended' }, { merge: true })
    );
    await assertSucceeds(
      setDoc(doc(db, SESSION_PATH), { plcId: null }, { merge: true })
    );
  });
});
