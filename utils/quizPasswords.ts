// Quiz passwords (flag `assignment-passwords`): the session marks who needs one; the passwords stay in the teacher's `key/passwords`.
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { db, functions } from '@/config/firebase';
import type { QuizSession } from '@/types';

export const QUIZ_PASSWORD_MAX_LENGTH = 40;

/** What the teacher saved, as `setQuizPasswordsV1` stores it. */
export interface QuizPasswords {
  everyone: string | null;
  byUid: Record<string, string>;
  /** Passwords set in the assign stepper, by student ref key. */
  byRef: Record<string, string>;
}

export const NO_QUIZ_PASSWORDS: QuizPasswords = {
  everyone: null,
  byUid: {},
  byRef: {},
};

/** Mirrors `pwOk` in firestore.rules: this student still has to enter a password. */
export function needsQuizPassword(
  session: Pick<
    QuizSession,
    'passwordAll' | 'passwordStudents' | 'passwordPassed'
  >,
  uid: string
): boolean {
  const required =
    session.passwordAll === true || !!session.passwordStudents?.[uid];
  return required && !session.passwordPassed?.[uid];
}

/** Thrown by `joinQuizSession` so the student app can ask for the password, then join again. */
export class QuizPasswordRequiredError extends Error {
  readonly sessionId: string;
  constructor(sessionId: string) {
    super('This quiz needs a password.');
    this.name = 'QuizPasswordRequiredError';
    this.sessionId = sessionId;
  }
}

const stringMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (typeof v !== 'object' || v === null) return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'string' && val) out[k] = val;
  }
  return out;
};

export function parseQuizPasswords(raw: unknown): QuizPasswords {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  return {
    everyone: typeof r.everyone === 'string' && r.everyone ? r.everyone : null,
    byUid: stringMap(r.byUid),
    byRef: stringMap(r.byRef),
  };
}

/** The teacher's saved passwords for one quiz run. */
export async function loadQuizPasswords(
  teacherUid: string,
  sessionId: string
): Promise<QuizPasswords> {
  const snap = await getDoc(
    doc(
      db,
      'users',
      teacherUid,
      'quiz_assignments',
      sessionId,
      'key',
      'passwords'
    )
  );
  return snap.exists() ? parseQuizPasswords(snap.data()) : NO_QUIZ_PASSWORDS;
}

export interface SetQuizPasswordsRequest {
  sessionId: string;
  /** A string sets, null clears, absent leaves the class password. */
  everyone?: string | null;
  /** Assign-stepper students by ref key; with `refsComplete` the list replaces the saved one. */
  byRef?: Record<string, string | null>;
  refsComplete?: boolean;
  /** Monitor students by auth uid. */
  byUid?: Record<string, string | null>;
}

export async function saveQuizPasswords(
  req: SetQuizPasswordsRequest
): Promise<void> {
  await httpsCallable<SetQuizPasswordsRequest, { ok: true }>(
    functions,
    'setQuizPasswordsV1'
  )(req);
}

export interface UnlockQuizResult {
  ok: boolean;
  /** Set after too many wrong passwords. */
  waitMinutes?: number;
}

export async function unlockQuizWithPassword(
  sessionId: string,
  password: string
): Promise<UnlockQuizResult> {
  const { data } = await httpsCallable<
    { sessionId: string; password: string },
    UnlockQuizResult
  >(
    functions,
    'unlockQuizWithPasswordV1'
  )({ sessionId, password });
  return data;
}

/** Students who share one password in the assign stepper, by ref key. */
export interface PasswordGroup {
  id: string;
  keys: string[];
  password: string;
}

/** The assign stepper's password state: the class password and each group of students' own one. */
export interface AssignPasswordsValue {
  everyone: string;
  groups: PasswordGroup[];
}

export const EMPTY_ASSIGN_PASSWORDS: AssignPasswordsValue = {
  everyone: '',
  groups: [],
};

let passwordGroupSeq = 0;
export const newPasswordGroup = (
  keys: string[] = [],
  password = ''
): PasswordGroup => ({
  id: `pw-${Date.now().toString(36)}-${(passwordGroupSeq += 1)}`,
  keys,
  password,
});

/** Each student's own password, by ref key; a student in two groups keeps the later one. */
export function studentPasswords(
  v: AssignPasswordsValue
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of v.groups) {
    const pw = g.password.trim();
    if (pw) for (const key of g.keys) out[key] = pw;
  }
  return out;
}

export const hasAssignPasswords = (v: AssignPasswordsValue): boolean =>
  v.everyone.trim() !== '' || Object.keys(studentPasswords(v)).length > 0;

/** The stepper value as one complete `setQuizPasswordsV1` request. */
export function assignPasswordsRequest(
  sessionId: string,
  v: AssignPasswordsValue
): SetQuizPasswordsRequest {
  return {
    sessionId,
    everyone: v.everyone.trim() || null,
    byRef: studentPasswords(v),
    refsComplete: true,
  };
}

/** A saved set as the stepper shows it: students with the same password share one group. */
export function assignPasswordsFromSaved(
  saved: QuizPasswords
): AssignPasswordsValue {
  const byPassword = new Map<string, string[]>();
  for (const [key, pw] of Object.entries(saved.byRef))
    byPassword.set(pw, [...(byPassword.get(pw) ?? []), key]);
  return {
    everyone: saved.everyone ?? '',
    groups: [...byPassword].map(([pw, keys]) => newPasswordGroup(keys, pw)),
  };
}

/** For the settings stepper: the saved passwords, and whether this run can take one (questions behind the class gate). */
export async function loadQuizPasswordEdit(
  teacherUid: string,
  sessionId: string
): Promise<{ saved: QuizPasswords; available: boolean }> {
  const [saved, session] = await Promise.all([
    loadQuizPasswords(teacherUid, sessionId),
    getDoc(doc(db, 'quiz_sessions', sessionId)),
  ]);
  return {
    saved,
    available: session.exists() && session.data()?.questionsInContent === true,
  };
}

/** The changes between what was saved and the stepper now, or null when nothing changed. */
export function editPasswordsRequest(
  sessionId: string,
  saved: AssignPasswordsValue,
  next: AssignPasswordsValue
): SetQuizPasswordsRequest | null {
  const req = assignPasswordsRequest(sessionId, next);
  const before = assignPasswordsRequest(sessionId, saved);
  return JSON.stringify(req) === JSON.stringify(before) ? null : req;
}

/** The assign step summary word, or null when no password is set. */
export const formatPasswordsValue = (v: AssignPasswordsValue): string | null =>
  hasAssignPasswords(v) ? 'Password' : null;
