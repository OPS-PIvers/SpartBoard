// Quiz passwords: a class password and per-student ones, kept where students can't read them and checked here.
import { needsPassword } from './quizPasswordGate';
import { createHash, timingSafeEqual } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from './secrets';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { studentTokenReachesSession } from './studentSessionGate';
import { parseRef, refKey, uidForRef } from './studentTargetDirectory';
import { isGlobalFeatureGranted } from './featureGrant';

type Firestore = admin.firestore.Firestore;

export const QUIZ_PASSWORDS_FEATURE = 'assignment-passwords';
export const PASSWORD_MAX_LENGTH = 40;
export const MAX_STUDENT_PASSWORDS = 200;
/** Wrong passwords a student may enter in one window before a wait. */
export const PASSWORD_TRY_LIMIT = 10;
export const PASSWORD_TRY_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_TRIES = 'password_tries';
/** Wrong tries for the whole quiz, so new accounts can't guess the class password forever. */
export const SESSION_TRY_LIMIT = 150;
const SESSION_TRIES_DOC = '_session';
const MAX_ID_LENGTH = 200;

/** The owner-only doc beside the answer key: `users/{teacher}/quiz_assignments/{session}/key/passwords`. */
export const passwordsDocPath = (teacherUid: string, sessionId: string) =>
  `users/${teacherUid}/quiz_assignments/${sessionId}/key/passwords`;

export interface StoredQuizPasswords {
  everyone: string | null;
  byUid: Record<string, string>;
  /** Passwords set in the assign stepper, by student ref key, so the stepper can show them again. */
  byRef: Record<string, string>;
}

const isId = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= MAX_ID_LENGTH &&
  !v.includes('/');

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

const stringMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(asRecord(v))) {
    if (typeof val === 'string' && val) out[k] = val;
  }
  return out;
};

export function readStoredPasswords(raw: unknown): StoredQuizPasswords {
  const r = asRecord(raw);
  return {
    everyone: typeof r.everyone === 'string' && r.everyone ? r.everyone : null,
    byUid: stringMap(r.byUid),
    byRef: stringMap(r.byRef),
  };
}

/** A typed password, trimmed; null clears; anything else invalid throws. */
export function cleanPassword(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== 'string')
    throw new HttpsError('invalid-argument', 'A password must be text.');
  const v = raw.trim();
  if (v === '') return null;
  if (v.length > PASSWORD_MAX_LENGTH)
    throw new HttpsError(
      'invalid-argument',
      `A password can be at most ${PASSWORD_MAX_LENGTH} characters.`
    );
  return v;
}

/** Students type on Chromebooks and phones: case and outer spaces never count. */
const normalizeForCompare = (v: string) => v.trim().toLowerCase();

export function passwordMatches(expected: string, typed: string): boolean {
  const a = createHash('sha256').update(normalizeForCompare(expected)).digest();
  const b = createHash('sha256').update(normalizeForCompare(typed)).digest();
  return timingSafeEqual(a, b);
}

/** The password this student must enter: their own one wins, and the class one then no longer works. */
export function expectedPassword(
  stored: StoredQuizPasswords,
  uid: string
): string | null {
  return stored.byUid[uid] ?? stored.everyone;
}

export interface SetQuizPasswordsInput {
  sessionId: string;
  /** Present to set (string) or clear (null) the class password; absent leaves it. */
  everyone?: string | null;
  /** Assign-stepper students by ref key; `refsComplete` drops the ones left out. */
  byRef: Record<string, string | null>;
  refsComplete: boolean;
  /** Monitor students by uid (Schedule for later). */
  byUid: Record<string, string | null>;
}

export function parseSetQuizPasswordsInput(
  raw: unknown
): SetQuizPasswordsInput {
  const r = asRecord(raw);
  if (!isId(r.sessionId))
    throw new HttpsError('invalid-argument', 'sessionId is required.');
  const out: SetQuizPasswordsInput = {
    sessionId: r.sessionId,
    byRef: {},
    refsComplete: r.refsComplete === true,
    byUid: {},
  };
  if ('everyone' in r) out.everyone = cleanPassword(r.everyone);
  const refs = Object.entries(asRecord(r.byRef));
  const uids = Object.entries(asRecord(r.byUid));
  if (refs.length + uids.length > MAX_STUDENT_PASSWORDS)
    throw new HttpsError('invalid-argument', 'Too many students.');
  for (const [key, pw] of refs) {
    const ref = refFromKey(key);
    if (!ref) throw new HttpsError('invalid-argument', 'Unknown student.');
    out.byRef[refKey(ref)] = cleanPassword(pw);
  }
  for (const [uid, pw] of uids) {
    if (!isId(uid) || uid.includes('.'))
      throw new HttpsError('invalid-argument', 'Unknown student.');
    out.byUid[uid] = cleanPassword(pw);
  }
  return out;
}

function refFromKey(key: string) {
  if (key.startsWith('test:'))
    return parseRef({ kind: 'test', email: key.slice('test:'.length) });
  if (key.startsWith('classlink:'))
    return parseRef({
      kind: 'classlink',
      sourcedId: key.slice('classlink:'.length),
    });
  return null;
}

export interface PasswordPlan {
  stored: StoredQuizPasswords;
  /** Session marker writes. */
  passwordAll: boolean;
  passwordStudents: Record<string, true>;
  /** Students who must enter their password again. */
  revoke: string[];
}

/** Applies one change set to the stored passwords and says what the session must carry. */
export function planPasswordChange(
  prior: StoredQuizPasswords,
  input: SetQuizPasswordsInput,
  uidOfRef: (key: string) => string,
  passed: readonly string[]
): PasswordPlan {
  const everyone =
    input.everyone === undefined ? prior.everyone : input.everyone;
  const byUid = { ...prior.byUid };
  const byRef = { ...prior.byRef };
  const refUid = new Map<string, string>();
  const uidOf = (key: string) => {
    let u = refUid.get(key);
    if (!u) {
      u = uidOfRef(key);
      refUid.set(key, u);
    }
    return u;
  };

  if (input.refsComplete) {
    for (const key of Object.keys(byRef)) {
      if (!(key in input.byRef)) {
        delete byUid[uidOf(key)];
        delete byRef[key];
      }
    }
  }
  for (const [key, pw] of Object.entries(input.byRef)) {
    const uid = uidOf(key);
    if (pw) {
      byRef[key] = pw;
      byUid[uid] = pw;
    } else {
      delete byRef[key];
      delete byUid[uid];
    }
  }
  for (const [uid, pw] of Object.entries(input.byUid)) {
    // A monitor password replaces any stepper one for the same student.
    for (const key of Object.keys(byRef)) {
      if (uidOf(key) === uid) delete byRef[key];
    }
    if (pw) byUid[uid] = pw;
    else delete byUid[uid];
  }

  const stored: StoredQuizPasswords = { everyone, byUid, byRef };
  const revoke = passed.filter((uid) => {
    const before = expectedPassword(prior, uid);
    const after = expectedPassword(stored, uid);
    return before !== after;
  });
  const passwordStudents: Record<string, true> = {};
  for (const uid of Object.keys(byUid)) passwordStudents[uid] = true;
  return {
    stored,
    passwordAll: everyone !== null,
    passwordStudents,
    revoke,
  };
}

const hasAnyPassword = (s: StoredQuizPasswords) =>
  s.everyone !== null || Object.keys(s.byUid).length > 0;

export async function handleSetQuizPasswords(
  db: Firestore,
  caller: { uid: string; email: string | null; studentRole: boolean },
  rawInput: unknown,
  hmacSecret: string,
  featureAllowed: () => Promise<boolean>
): Promise<{ ok: true }> {
  if (caller.studentRole)
    throw new HttpsError('permission-denied', 'Teacher account required.');
  const input = parseSetQuizPasswordsInput(rawInput);
  const sessionRef = db.collection('quiz_sessions').doc(input.sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) throw new HttpsError('not-found', 'Quiz not found.');
  const session = sessionSnap.data() ?? {};
  if (session.teacherUid !== caller.uid)
    throw new HttpsError('permission-denied', 'Not your quiz.');
  const keyRef = db.doc(passwordsDocPath(caller.uid, input.sessionId));
  const uidOfRef = (key: string) => {
    const ref = refFromKey(key);
    if (!ref) throw new HttpsError('invalid-argument', 'Unknown student.');
    return uidForRef(ref, hmacSecret);
  };

  const adds =
    (typeof input.everyone === 'string' && input.everyone !== '') ||
    Object.values(input.byRef).some(Boolean) ||
    Object.values(input.byUid).some(Boolean);
  if (adds) {
    if (!(await featureAllowed()))
      throw new HttpsError('permission-denied', 'Quiz passwords are off.');
    // Only a quiz whose questions sit behind the class gate can keep them from a student without the password.
    if (session.questionsInContent !== true)
      throw new HttpsError(
        'failed-precondition',
        'This quiz must open by class to use a password.'
      );
  }

  await db.runTransaction(async (tx) => {
    const [keySnap, liveSession] = await Promise.all([
      tx.get(keyRef),
      tx.get(sessionRef),
    ]);
    const prior = readStoredPasswords(keySnap.data());
    const passed = Object.keys(asRecord(liveSession.get('passwordPassed')));
    const plan = planPasswordChange(prior, input, uidOfRef, passed);
    tx.set(keyRef, {
      ...plan.stored,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    const del = admin.firestore.FieldValue.delete();
    const anyLeft = hasAnyPassword(plan.stored);
    const FieldPath = admin.firestore.FieldPath;
    const pairs: unknown[] = [
      'passwordAll',
      plan.passwordAll ? true : del,
      'passwordStudents',
      Object.keys(plan.passwordStudents).length > 0
        ? plan.passwordStudents
        : del,
    ];
    if (!anyLeft) pairs.push('passwordPassed', del);
    else
      for (const uid of plan.revoke)
        pairs.push(new FieldPath('passwordPassed', uid), del);
    const [first, firstValue, ...rest] = pairs;
    tx.update(sessionRef, first as string, firstValue, ...rest);
  });
  return { ok: true };
}

/** The live 15-minute try window from a tries doc, or a fresh one. */
function triesWindow(
  data: Record<string, unknown> | undefined,
  now: number
): { count: number; windowStart: number } {
  const start = data?.windowStart;
  if (typeof start === 'number' && now - start < PASSWORD_TRY_WINDOW_MS)
    return { count: Number(data?.count) || 0, windowStart: start };
  return { count: 0, windowStart: now };
}

const waitMinutes = (windowStart: number, now: number): number =>
  Math.max(1, Math.ceil((windowStart + PASSWORD_TRY_WINDOW_MS - now) / 60000));

export async function handleUnlockQuiz(
  db: Firestore,
  callerUid: string | null,
  claims: Record<string, unknown>,
  rawInput: unknown,
  now: number
): Promise<{ ok: boolean; waitMinutes?: number }> {
  if (!callerUid) throw new HttpsError('unauthenticated', 'Sign in required.');
  const r = asRecord(rawInput);
  if (!isId(r.sessionId) || typeof r.password !== 'string')
    throw new HttpsError('invalid-argument', 'sessionId and password needed.');
  const typed = r.password.slice(0, PASSWORD_MAX_LENGTH * 2);
  const sessionRef = db.collection('quiz_sessions').doc(r.sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) throw new HttpsError('not-found', 'Quiz not found.');
  const session = sessionSnap.data() ?? {};
  if (claims.studentRole !== true && claims.pinLogin !== true)
    throw new HttpsError(
      'permission-denied',
      'Only students enter a password.'
    );
  if (!studentTokenReachesSession(claims, r.sessionId, session, now))
    throw new HttpsError('permission-denied', 'This quiz is not for you.');
  if (!needsPassword(session, callerUid)) return { ok: true };
  const teacherUid: unknown = session.teacherUid;
  if (!isId(teacherUid))
    throw new HttpsError('failed-precondition', 'Quiz has no teacher.');

  const triesRef = sessionRef.collection(PASSWORD_TRIES).doc(callerUid);
  const allTriesRef = sessionRef
    .collection(PASSWORD_TRIES)
    .doc(SESSION_TRIES_DOC);
  const keyRef = db.doc(passwordsDocPath(teacherUid, r.sessionId));
  return db.runTransaction(async (tx) => {
    const [triesSnap, allTriesSnap, keySnap] = await Promise.all([
      tx.get(triesRef),
      tx.get(allTriesRef),
      tx.get(keyRef),
    ]);
    const mine = triesWindow(triesSnap.data(), now);
    const all = triesWindow(allTriesSnap.data(), now);
    if (mine.count >= PASSWORD_TRY_LIMIT)
      return { ok: false, waitMinutes: waitMinutes(mine.windowStart, now) };
    // Past the quiz-wide cap a student still gets one try, so guessers can't lock the class out.
    if (all.count >= SESSION_TRY_LIMIT && mine.count > 0)
      return { ok: false, waitMinutes: waitMinutes(all.windowStart, now) };
    const expected = expectedPassword(
      readStoredPasswords(keySnap.data()),
      callerUid
    );
    if (expected && passwordMatches(expected, typed)) {
      tx.update(
        sessionRef,
        new admin.firestore.FieldPath('passwordPassed', callerUid),
        true
      );
      if (triesSnap.exists) tx.delete(triesRef);
      return { ok: true };
    }
    const nextCount = mine.count + 1;
    tx.set(triesRef, { count: nextCount, windowStart: mine.windowStart });
    tx.set(allTriesRef, { count: all.count + 1, windowStart: all.windowStart });
    if (nextCount >= PASSWORD_TRY_LIMIT)
      return { ok: false, waitMinutes: waitMinutes(mine.windowStart, now) };
    return { ok: false };
  });
}

export const setQuizPasswordsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret)
      throw new HttpsError('internal', 'Server configuration missing.');
    const db = admin.firestore();
    const token = request.auth.token;
    const email =
      typeof token.email === 'string' && token.email_verified === true
        ? token.email
        : null;
    return handleSetQuizPasswords(
      db,
      {
        uid: request.auth.uid,
        email,
        studentRole: token.studentRole === true,
      },
      request.data,
      hmacSecret,
      () =>
        isGlobalFeatureGranted(
          db,
          QUIZ_PASSWORDS_FEATURE,
          email,
          request.auth?.uid ?? ''
        )
    );
  }
);

export const unlockQuizWithPasswordV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleUnlockQuiz(
      admin.firestore(),
      request.auth?.uid ?? null,
      request.auth?.token ?? {},
      request.data,
      Date.now()
    );
  }
);

export { needsPassword };
