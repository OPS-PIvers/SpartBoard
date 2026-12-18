// Server grading for Flashcards Check submissions (docs/plans/shipped/FLASHCARDS.md §2.6, §7).
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { matchFlashcardAnswer } from './flashcardMatch';
import { isPeriodFrozen, isStudentPaused } from './quizSessionContent';
import { assertViewAsAllowed } from './viewAsGuard';
import { verifiedStaffIdentity, type StaffIdentity } from './staffAudience';
import { isForeignPointer } from './pointerOwnership';
import { TIME_LIMIT_GRACE_MS } from './quizTurnIn';
import { toMillis } from './gradebook/gradeRowMath';

// Local mirrors of the root types.ts shapes; functions cannot import root code.
type FlashcardMode = 'flashcards' | 'write' | 'test' | 'speak';
type FlashcardTestType = 'mc' | 'fib';
type FlashcardAnswerType = FlashcardTestType | 'speak';

export interface FlashcardCard {
  id: string;
  term: string;
  definition: string;
  speak?: unknown;
}

interface LockedSettings {
  showFirst: 'term' | 'definition';
  strict: boolean;
  testTypes: FlashcardTestType[];
  testCount: number | 'all';
}

interface RawAnswer {
  cardId: string;
  response: string;
  type?: FlashcardAnswerType;
  attempts?: number;
  /** Speak only: the student's device judged the card said correctly. */
  passed?: boolean;
}

interface GradedAnswer extends RawAnswer {
  correct: boolean;
}

interface RawFlag {
  cardId: string;
  response: string;
}

/** Submitted for the student when the time limit ran out or they left the tab too often. */
export type ForcedSubmit = 'time' | 'tab';

export interface SubmitFlashcardCheckInput {
  assignmentId: string;
  answerLog: RawAnswer[];
  flags: RawFlag[];
  forced?: ForcedSubmit;
}

export interface FlashcardCheckCaller {
  uid: string;
  studentRole: boolean;
  classIds: string[];
  /** Verified district staff from the token; only a Staff-audience session accepts it. */
  staff?: StaffIdentity | null;
}

export interface SubmitFlashcardCheckResult {
  score: number;
  total: number;
  submittedAt: number;
}

export const WINDOW_GRACE_MS = 120_000;
const MAX_ID_LENGTH = 128;
const MAX_LOG_ENTRIES = 600;
const MAX_RESPONSE_LENGTH = 2000;
const MAX_ATTEMPTS = 1000;
const DEFAULT_MASTERY_THRESHOLD = 3;
const TEST_TYPES: readonly FlashcardTestType[] = ['mc', 'fib'];
const MC_MIN_CARDS = 4;

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isTestType = (value: unknown): value is FlashcardTestType =>
  TEST_TYPES.includes(value as FlashcardTestType);

const isAnswerType = (value: unknown): value is FlashcardAnswerType =>
  value === 'speak' || isTestType(value);

const parseCardId = (value: unknown): string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH
    ? value
    : invalid('Each entry needs a cardId.');

const parseResponse = (value: unknown): string =>
  typeof value === 'string' && value.length <= MAX_RESPONSE_LENGTH
    ? value
    : invalid('Each response must be a string of at most 2000 characters.');

export function parseSubmitFlashcardCheckInput(
  raw: unknown
): SubmitFlashcardCheckInput {
  const data = isRecord(raw) ? raw : {};
  const assignmentId = data.assignmentId;
  if (
    typeof assignmentId !== 'string' ||
    assignmentId.length === 0 ||
    assignmentId.length > MAX_ID_LENGTH ||
    assignmentId.includes('/')
  )
    invalid('assignmentId is required.');
  if (!Array.isArray(data.answerLog) || data.answerLog.length > MAX_LOG_ENTRIES)
    invalid('answerLog must be an array of at most 600 entries.');
  const answerLog = (data.answerLog as unknown[]).map((entry): RawAnswer => {
    if (!isRecord(entry)) return invalid('Malformed answerLog entry.');
    const parsed: RawAnswer = {
      cardId: parseCardId(entry.cardId),
      response: parseResponse(entry.response),
    };
    if (entry.type !== undefined) {
      if (!isAnswerType(entry.type)) invalid('Unknown answer type.');
      parsed.type = entry.type;
    }
    if (isFiniteNumber(entry.attempts)) parsed.attempts = entry.attempts;
    if (entry.passed !== undefined) {
      if (typeof entry.passed !== 'boolean')
        invalid('passed must be true or false.');
      parsed.passed = entry.passed;
    }
    return parsed;
  });
  const rawFlags = data.flags ?? [];
  if (!Array.isArray(rawFlags) || rawFlags.length > MAX_LOG_ENTRIES)
    invalid('flags must be an array of at most 600 entries.');
  const flags = (rawFlags as unknown[]).map((flag): RawFlag => {
    if (!isRecord(flag)) return invalid('Malformed flag.');
    return {
      cardId: parseCardId(flag.cardId),
      response: parseResponse(flag.response),
    };
  });
  if (
    data.forced !== undefined &&
    data.forced !== 'time' &&
    data.forced !== 'tab'
  )
    invalid('forced must be time or tab.');
  return {
    assignmentId,
    answerLog,
    flags,
    ...(data.forced ? { forced: data.forced } : {}),
  };
}

const sessionOptionsOf = (
  session: Record<string, unknown>
): Record<string, unknown> => {
  const rules = isRecord(session.rules) ? session.rules : {};
  return isRecord(rules.sessionOptions) ? rules.sessionOptions : {};
};

// A forced submission only stands when the teacher turned on the rule that forces it, for the Check or this student.
export function forcedSubmitAllowed(
  session: Record<string, unknown>,
  forced: ForcedSubmit,
  pointer: Record<string, unknown> = {}
): boolean {
  const o = sessionOptionsOf(session);
  if (forced === 'time')
    return isFiniteNumber(o.timeLimitMinutes) && o.timeLimitMinutes > 0;
  const ov =
    isRecord(session.rules) && isRecord(pointer.override)
      ? pointer.override
      : {};
  return (
    o.tabAwayAutoSubmit === true ||
    (o.tabWarningsEnabled === true && o.tabWarningThreshold !== 'off') ||
    (o.tabWarningsEnabled === true && isFiniteNumber(ov.tabWarningThreshold)) ||
    (isFiniteNumber(o.tabAwayLimitSeconds) && isFiniteNumber(ov.tabAwayLimit))
  );
}

/** This student's time limit in ms, with their multiplier (utils/quizTimeLimit.ts); null without a limit or for unlimited time. */
export function checkTimeLimitMs(
  session: Record<string, unknown>,
  pointer: Record<string, unknown>
): number | null {
  const raw = sessionOptionsOf(session).timeLimitMinutes;
  if (!isFiniteNumber(raw) || raw <= 0) return null;
  const minutes = Math.min(240, Math.max(1, Math.round(raw)));
  const override = isRecord(pointer.override) ? pointer.override : {};
  const multiplier = override.timeMultiplier;
  if (multiplier === 'unlimited') return null;
  const scale = multiplier === 1.5 || multiplier === 2 ? multiplier : 1;
  return minutes * 60_000 * scale;
}

/** null = unlimited; Checks assigned before the Attempts step allow one. */
export function attemptLimitOf(
  session: Record<string, unknown>
): number | null {
  const rules = isRecord(session.rules) ? session.rules : null;
  if (!rules || !('attemptLimit' in rules)) return 1;
  return rules.attemptLimit === null
    ? null
    : isFiniteNumber(rules.attemptLimit)
      ? Math.max(1, Math.trunc(rules.attemptLimit))
      : 1;
}

// Mirror of utils/flashcardSchedule.ts isSpeakableCard.
function isSpeakableCard(card: FlashcardCard): boolean {
  const speak = isRecord(card.speak) ? card.speak : null;
  return (
    !!speak &&
    speak.status !== 'unavailable' &&
    speak.term === card.term &&
    Array.isArray(speak.refs) &&
    speak.refs.some(
      (ref) =>
        isRecord(ref) && Array.isArray(ref.tokens) && ref.tokens.length > 0
    )
  );
}

export function sessionCards(raw: unknown): FlashcardCard[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (card): card is FlashcardCard =>
      isRecord(card) &&
      typeof card.id === 'string' &&
      typeof card.term === 'string' &&
      typeof card.definition === 'string'
  );
}

function lockedSettingsFrom(raw: unknown): LockedSettings {
  const data = isRecord(raw) ? raw : {};
  const testTypes = Array.isArray(data.testTypes)
    ? TEST_TYPES.filter((type) => (data.testTypes as unknown[]).includes(type))
    : [];
  return {
    showFirst: data.showFirst === 'definition' ? 'definition' : 'term',
    strict: data.strict === true,
    testTypes: testTypes.length > 0 ? testTypes : [...TEST_TYPES],
    testCount:
      isFiniteNumber(data.testCount) && data.testCount >= 1
        ? Math.floor(data.testCount)
        : 'all',
  };
}

/** How a Check's answers are graded, from its locked settings. */
export function checkGrader(session: Record<string, unknown>) {
  const settings = lockedSettingsFrom(session.lockedSettings);
  const answerFor = (card: FlashcardCard): string =>
    settings.showFirst === 'term' ? card.definition : card.term;
  const rawLanguage =
    settings.showFirst === 'term'
      ? session.definitionLanguage
      : session.termLanguage;
  const language = typeof rawLanguage === 'string' ? rawLanguage : '';
  const typedCorrect = (response: string, card: FlashcardCard): boolean =>
    matchFlashcardAnswer(response, answerFor(card), {
      language,
      strict: settings.strict,
    }).result !== 'wrong';
  return { settings, answerFor, typedCorrect };
}

function sessionClassIds(session: Record<string, unknown>): string[] {
  const ids = Array.isArray(session.classIds)
    ? session.classIds.filter((c): c is string => typeof c === 'string')
    : [];
  if (typeof session.classId === 'string' && !ids.includes(session.classId))
    ids.push(session.classId);
  return ids;
}

const windowField = (
  pointer: Record<string, unknown>,
  session: Record<string, unknown>,
  field: 'openAt' | 'closeAt'
): number | null => {
  const pointerValue = pointer[field];
  if (isFiniteNumber(pointerValue)) return pointerValue;
  const sessionValue = session[field];
  return isFiniteNumber(sessionValue) ? sessionValue : null;
};

const clampAttempts = (value: number | undefined): number =>
  value === undefined
    ? 1
    : Math.min(MAX_ATTEMPTS, Math.max(1, Math.trunc(value)));

// Rejects duplicate or unknown card ids and returns the matching session cards.
function cardsForLog(
  answerLog: RawAnswer[],
  byId: Map<string, FlashcardCard>
): FlashcardCard[] {
  const seen = new Set<string>();
  return answerLog.map((entry) => {
    const card = byId.get(entry.cardId);
    if (!card) return invalid('answerLog references an unknown card.');
    if (seen.has(entry.cardId)) invalid('answerLog repeats a card.');
    seen.add(entry.cardId);
    return card;
  });
}

interface CheckAccess {
  sessionRef: admin.firestore.DocumentReference;
  session: Record<string, unknown>;
  pointer: Record<string, unknown>;
  sharedClassId: string | undefined;
  /** A Staff-audience progress doc's name and email; empty for students. */
  staffFields: Record<string, string>;
}

function assertStudentCaller(
  caller: FlashcardCheckCaller | null
): FlashcardCheckCaller {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (!caller.studentRole && !caller.staff)
    throw new HttpsError('permission-denied', 'Student sign-in required.');
  return caller;
}

// The assignment, window and period checks every Check write must pass.
async function loadOpenCheck(
  db: admin.firestore.Firestore,
  caller: FlashcardCheckCaller,
  assignmentId: string,
  nowMs: number
): Promise<CheckAccess> {
  const sessionRef = db.collection('flashcard_sessions').doc(assignmentId);
  const pointerRef = db
    .collection('student_assignments')
    .doc(caller.uid)
    .collection('items')
    .doc(assignmentId);
  const [sessionSnap, pointerSnap] = await Promise.all([
    sessionRef.get(),
    pointerRef.get(),
  ]);
  if (!sessionSnap.exists)
    throw new HttpsError('not-found', 'Assignment not found.');
  const session: Record<string, unknown> = sessionSnap.data() ?? {};
  const pointerData: Record<string, unknown> = pointerSnap.exists
    ? (pointerSnap.data() ?? {})
    : {};
  // A pointer stamped for another session or teacher is treated as absent.
  const ownPointer =
    pointerSnap.exists &&
    !isForeignPointer(pointerData, {
      sessionId: assignmentId,
      teacherUid:
        typeof session.teacherUid === 'string' ? session.teacherUid : null,
      kind: 'flashcards',
    });
  const pointer: Record<string, unknown> = ownPointer ? pointerData : {};

  // A Staff-audience session takes signed-in district staff in place of class students.
  const staffSession = session.audience === 'staff';
  let sharedClassId: string | undefined;
  let staffFields: Record<string, string> = {};
  if (staffSession) {
    if (!caller.staff)
      throw new HttpsError(
        'permission-denied',
        'Sign in with your district account.'
      );
    staffFields = {
      staffEmail: caller.staff.staffEmail,
      staffName: caller.staff.staffName,
    };
  } else {
    if (!caller.studentRole)
      throw new HttpsError('permission-denied', 'Student sign-in required.');
    if (pointer.excluded === true)
      throw new HttpsError(
        'permission-denied',
        'Not assigned to this student.'
      );
    const classIds = sessionClassIds(session);
    sharedClassId = caller.classIds.find((c) => classIds.includes(c));
    if (!ownPointer && sharedClassId === undefined)
      throw new HttpsError(
        'permission-denied',
        'Not assigned to this student.'
      );
  }

  if (session.kind !== 'check')
    throw new HttpsError('failed-precondition', 'Not a Check assignment.');
  if (session.status === 'ended')
    throw new HttpsError('failed-precondition', 'This assignment has ended.');
  const openAt = windowField(pointer, session, 'openAt');
  const closeAt = windowField(pointer, session, 'closeAt');
  if (closeAt !== null && nowMs > closeAt + WINDOW_GRACE_MS)
    throw new HttpsError('failed-precondition', 'This assignment is closed.');
  if (openAt !== null && nowMs < openAt - WINDOW_GRACE_MS)
    throw new HttpsError('failed-precondition', 'This assignment is not open.');
  if (isStudentPaused(session, caller.uid, nowMs))
    throw new HttpsError('failed-precondition', 'Stopped for now.');
  // Per-period sessions: the student's seat names their period, which must be open.
  if (session.periodAccess && typeof session.periodAccess === 'object') {
    const seatSnap = await sessionRef.collection('seats').doc(caller.uid).get();
    const seat: Record<string, unknown> = seatSnap.exists
      ? (seatSnap.data() ?? {})
      : {};
    if (
      isPeriodFrozen(
        session,
        { classId: seat.classId, studentUid: caller.uid },
        nowMs
      )
    )
      throw new HttpsError(
        'failed-precondition',
        "Your class period isn't open right now."
      );
  }
  return { sessionRef, session, pointer, sharedClassId, staffFields };
}

// A Check with rules grades only the student's card subset; a subset leaving nothing to do is ignored.
function studentCards(
  cards: FlashcardCard[],
  { session, pointer }: CheckAccess
): FlashcardCard[] {
  if (!isRecord(session.rules) || !isRecord(pointer.override)) return cards;
  const ids = pointer.override.questionIds;
  if (!Array.isArray(ids)) return cards;
  const subset = cards.filter((card) => ids.includes(card.id));
  // Mirrors withCardSubset in components/flashcards/checkAttempt.ts.
  const usable =
    session.checkMode === 'speak'
      ? subset.some(isSpeakableCard)
      : subset.length > 0;
  return usable ? subset : cards;
}

// Per-period sessions keep their cards in content/cards.
async function loadCheckCards(access: CheckAccess): Promise<FlashcardCard[]> {
  const cards = sessionCards(
    access.session.cardsInContent === true
      ? (
          await access.sessionRef.collection('content').doc('cards').get()
        ).data()?.cards
      : access.session.cards
  );
  if (cards.length === 0)
    throw new HttpsError(
      'failed-precondition',
      'This assignment has no cards.'
    );
  return cards;
}

// Fields a progress doc needs when the server writes it first.
const newProgressFields = (
  { pointer, sharedClassId, staffFields }: CheckAccess,
  mode: FlashcardMode
): Record<string, unknown> => ({
  ...staffFields,
  classId:
    typeof pointer.classId === 'string'
      ? pointer.classId
      : (sharedClassId ?? ''),
  cards: {},
  starred: [],
  round: 1,
  studyMs: 0,
  modesUsed: [mode],
  tests: [],
});

export async function handleSubmitFlashcardCheck(
  db: admin.firestore.Firestore,
  rawCaller: FlashcardCheckCaller | null,
  rawInput: unknown,
  nowMs: number
): Promise<SubmitFlashcardCheckResult> {
  const caller = assertStudentCaller(rawCaller);
  const input = parseSubmitFlashcardCheckInput(rawInput);
  const access = await loadOpenCheck(db, caller, input.assignmentId, nowMs);
  const { sessionRef, session } = access;

  const checkMode = session.checkMode as FlashcardMode | undefined;
  if (
    checkMode !== 'flashcards' &&
    checkMode !== 'write' &&
    checkMode !== 'test' &&
    checkMode !== 'speak'
  )
    throw new HttpsError('failed-precondition', 'Unknown Check mode.');
  const cards = studentCards(await loadCheckCards(access), access);
  const byId = new Map(cards.map((card) => [card.id, card]));
  const { settings, answerFor, typedCorrect } = checkGrader(session);

  if (
    input.forced &&
    !forcedSubmitAllowed(session, input.forced, access.pointer)
  )
    throw new HttpsError(
      'failed-precondition',
      'This assignment has no rule that submits for the student.'
    );
  // A forced submission sends what was answered; every other card counts as wrong.
  const forced = input.forced;
  const unlogged = (pool: FlashcardCard[]): FlashcardCard[] => {
    const logged = new Set(input.answerLog.map((entry) => entry.cardId));
    return pool.filter((card) => !logged.has(card.id));
  };

  // Validation that does not depend on stored progress runs before the transaction.
  let graded: GradedAnswer[] = [];
  let total = cards.length;
  if (checkMode === 'write') {
    if (
      forced
        ? input.answerLog.length > cards.length
        : input.answerLog.length !== cards.length
    )
      invalid('answerLog must include every card once.');
    const logCards = cardsForLog(input.answerLog, byId);
    graded = input.answerLog.map((entry, i) => ({
      cardId: entry.cardId,
      response: entry.response,
      attempts: clampAttempts(entry.attempts),
      correct: typedCorrect(entry.response, logCards[i]),
    }));
    if (forced)
      graded.push(
        ...unlogged(cards).map((card) => ({
          cardId: card.id,
          response: '',
          attempts: 1,
          correct: false,
        }))
      );
  } else if (checkMode === 'test') {
    total =
      settings.testCount === 'all'
        ? cards.length
        : Math.min(settings.testCount, cards.length);
    if (
      forced ? input.answerLog.length > total : input.answerLog.length !== total
    )
      invalid('answerLog does not match the locked question count.');
    const logCards = cardsForLog(input.answerLog, byId);
    // As the player does: under four cards multiple choice drops out, and typed answers stand in when nothing is left.
    const fewCards = settings.testTypes.filter(
      (t) => cards.length >= MC_MIN_CARDS || t !== 'mc'
    );
    const allowedTypes = fewCards.length > 0 ? fewCards : ['fib'];
    graded = input.answerLog.map((entry, i) => {
      // A forced submission comes from saved answers, which carry no type: grade it as typed.
      const type = entry.type ?? (forced ? 'fib' : undefined);
      if (
        type === undefined ||
        type === 'speak' ||
        (!allowedTypes.includes(type) && entry.type !== undefined)
      )
        return invalid('answerLog uses a question type that is not allowed.');
      if (type === 'mc' && cards.length < MC_MIN_CARDS)
        invalid('Multiple choice needs at least four cards.');
      const card = logCards[i];
      return {
        cardId: entry.cardId,
        response: entry.response,
        type,
        correct:
          type === 'mc'
            ? entry.response === answerFor(card)
            : typedCorrect(entry.response, card),
      };
    });
    if (forced)
      graded.push(
        ...unlogged(cards)
          .slice(0, total - graded.length)
          .map((card) => ({
            cardId: card.id,
            response: '',
            type: 'fib' as const,
            correct: false,
          }))
      );
  } else if (checkMode === 'speak') {
    // Speak is judged on the student's device (no audio leaves it), so the server records its verdicts.
    const speakable = cards.filter(isSpeakableCard);
    if (speakable.length === 0)
      throw new HttpsError(
        'failed-precondition',
        'No card in this assignment can be spoken.'
      );
    if (
      forced
        ? input.answerLog.length > speakable.length
        : input.answerLog.length !== speakable.length
    )
      invalid('answerLog must include every speakable card once.');
    const logCards = cardsForLog(input.answerLog, byId);
    if (!logCards.every(isSpeakableCard))
      invalid('answerLog includes a card that cannot be spoken.');
    total = speakable.length;
    graded = input.answerLog.map((entry) => {
      if (entry.type !== 'speak' || entry.passed === undefined)
        return invalid('Each Speak answer needs a result.');
      return {
        cardId: entry.cardId,
        response: '',
        type: 'speak',
        attempts: clampAttempts(entry.attempts),
        passed: entry.passed,
        correct: entry.passed,
      };
    });
    if (forced)
      graded.push(
        ...unlogged(speakable).map((card) => ({
          cardId: card.id,
          response: '',
          type: 'speak' as const,
          attempts: 1,
          passed: false,
          correct: false,
        }))
      );
  }
  const gradedIds = new Set(graded.map((entry) => entry.cardId));
  const flagged = new Set<string>();
  const flags = input.flags.filter((flag) => {
    if (!gradedIds.has(flag.cardId) || flagged.has(flag.cardId)) return false;
    flagged.add(flag.cardId);
    return true;
  });

  const progressRef = sessionRef.collection('progress').doc(caller.uid);
  return db.runTransaction(async (tx) => {
    const progressSnap = await tx.get(progressRef);
    const progress: Record<string, unknown> = progressSnap.exists
      ? (progressSnap.data() ?? {})
      : {};
    if (isFiniteNumber(progress.submittedAt))
      throw new HttpsError('already-exists', 'Already submitted.');
    // The time limit runs from the server-stamped start; past it plus grace, the attempt counts as timed out.
    const limitMs = checkTimeLimitMs(session, access.pointer);
    let timeUp = false;
    if (limitMs !== null) {
      const startedAt = toMillis(progress.attemptStartedAt);
      // No server start means no proof the attempt stayed in time, so it counts as timed out.
      timeUp =
        startedAt === null || nowMs > startedAt + limitMs + TIME_LIMIT_GRACE_MS;
    }
    const forcedSubmit = forced ?? (timeUp ? 'time' : undefined);

    let score: number;
    if (checkMode === 'flashcards') {
      const threshold = isFiniteNumber(session.masteryThreshold)
        ? session.masteryThreshold
        : DEFAULT_MASTERY_THRESHOLD;
      const progressCards = isRecord(progress.cards) ? progress.cards : {};
      const masteredCount = cards.filter((card) => {
        const entry = progressCards[card.id];
        return (
          isRecord(entry) && isFiniteNumber(entry.s) && entry.s >= threshold
        );
      }).length;
      if (masteredCount < cards.length && !forcedSubmit)
        throw new HttpsError(
          'failed-precondition',
          'Every card must reach the mastery threshold first.'
        );
      score = forcedSubmit ? masteredCount : cards.length;
    } else {
      score = graded.filter((entry) => entry.correct).length;
    }

    const write: Record<string, unknown> = {
      score,
      total,
      answerLog: graded,
      flags,
      submittedAt: nowMs,
      lastActiveAt: nowMs,
      completedAttempts:
        (isFiniteNumber(progress.completedAttempts)
          ? progress.completedAttempts
          : 0) + 1,
      ...(forcedSubmit ? { forcedSubmit } : {}),
      handRaisedAt: admin.firestore.FieldValue.delete(),
    };
    if (!progressSnap.exists)
      Object.assign(write, newProgressFields(access, checkMode));
    tx.set(progressRef, write, { merge: true });
    return { score, total, submittedAt: nowMs };
  });
}

export interface ReopenFlashcardCheckInput {
  assignmentId: string;
  /** The teacher's Unlock attempt names the student; a student's Try again leaves it out. */
  studentUid?: string;
}

export function parseReopenFlashcardCheckInput(
  raw: unknown
): ReopenFlashcardCheckInput {
  const data = isRecord(raw) ? raw : {};
  const ok = (v: unknown): v is string =>
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= MAX_ID_LENGTH &&
    !v.includes('/');
  if (!ok(data.assignmentId)) invalid('assignmentId is required.');
  if (data.studentUid !== undefined && !ok(data.studentUid))
    invalid('studentUid is malformed.');
  return {
    assignmentId: data.assignmentId,
    ...(data.studentUid ? { studentUid: data.studentUid } : {}),
  };
}

const DELETE = () => admin.firestore.FieldValue.delete();

// Clears a submission so the student can work again.
const reopenFields = (): Record<string, unknown> => ({
  submittedAt: DELETE(),
  score: DELETE(),
  total: DELETE(),
  answerLog: DELETE(),
  flags: DELETE(),
  forcedSubmit: DELETE(),
  attemptStartedAt: DELETE(),
  tabSwitchWarnings: DELETE(),
  resultsTabWarnings: DELETE(),
  resultsLockedOut: DELETE(),
  resultsLockedOutAt: DELETE(),
  handRaisedAt: DELETE(),
});

/** Try again (student, within the attempts allowed) or Unlock attempt (teacher, answers kept). */
export async function handleReopenFlashcardCheck(
  db: admin.firestore.Firestore,
  rawCaller: FlashcardCheckCaller | null,
  rawInput: unknown,
  nowMs: number
): Promise<{ reopened: true }> {
  if (!rawCaller) throw new HttpsError('unauthenticated', 'Sign in required.');
  const input = parseReopenFlashcardCheckInput(rawInput);

  if (input.studentUid) {
    // The teacher's Unlock attempt: the student picks up with their saved answers.
    if (rawCaller.studentRole)
      throw new HttpsError('permission-denied', 'Teachers only.');
    const sessionRef = db
      .collection('flashcard_sessions')
      .doc(input.assignmentId);
    const sessionSnap = await sessionRef.get();
    const session: Record<string, unknown> = sessionSnap.data() ?? {};
    if (!sessionSnap.exists || session.teacherUid !== rawCaller.uid)
      throw new HttpsError('permission-denied', 'Not your assignment.');
    const progressRef = sessionRef.collection('progress').doc(input.studentUid);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(progressRef);
      const done: unknown = snap.data()?.completedAttempts;
      if (!isFiniteNumber(snap.data()?.submittedAt))
        throw new HttpsError('failed-precondition', 'Not submitted.');
      // The student resumes the same attempt, so its resubmit must not count twice.
      tx.update(progressRef, {
        ...reopenFields(),
        completedAttempts: Math.max(0, (isFiniteNumber(done) ? done : 1) - 1),
        lastActiveAt: nowMs,
      });
    });
    return { reopened: true };
  }

  const caller = assertStudentCaller(rawCaller);
  const access = await loadOpenCheck(db, caller, input.assignmentId, nowMs);
  const limit = attemptLimitOf(access.session);
  const progressRef = access.sessionRef.collection('progress').doc(caller.uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(progressRef);
    const progress: Record<string, unknown> = snap.data() ?? {};
    if (!isFiniteNumber(progress.submittedAt))
      throw new HttpsError('failed-precondition', 'Not submitted.');
    const used = isFiniteNumber(progress.completedAttempts)
      ? progress.completedAttempts
      : 1;
    if (limit !== null && used >= limit)
      throw new HttpsError('failed-precondition', 'No attempts left.');
    // As in Quiz, leaving the tab too often waits for the teacher's Unlock attempt.
    if (progress.forcedSubmit === 'tab')
      throw new HttpsError(
        'failed-precondition',
        'Ask your teacher to unlock.'
      );
    tx.update(progressRef, {
      ...reopenFields(),
      checkLog: DELETE(),
      // A flashcards-mode Check is mastered again from the start.
      ...(access.session.checkMode === 'flashcards'
        ? { cards: {}, round: 1 }
        : {}),
      lastActiveAt: nowMs,
    });
  });
  return { reopened: true };
}

export const reopenFlashcardCheckV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 60,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleReopenFlashcardCheck(
      admin.firestore(),
      await callerFrom(request.auth),
      request.data,
      Date.now()
    );
  }
);

// Mirror of utils/flashcardSchedule.ts recordFlashcardAnswer.
const ROUND_GAPS = [1, 1, 2, 4, 8] as const;

export interface CardProgress {
  s: number;
  due: number;
  c: number;
  w: number;
}

const cardProgressFrom = (raw: unknown): CardProgress =>
  isRecord(raw) &&
  isFiniteNumber(raw.s) &&
  isFiniteNumber(raw.due) &&
  isFiniteNumber(raw.c) &&
  isFiniteNumber(raw.w)
    ? { s: raw.s, due: raw.due, c: raw.c, w: raw.w }
    : { s: 0, due: 1, c: 0, w: 0 };

export const applyRating = (
  current: CardProgress,
  round: number,
  correct: boolean
): CardProgress => {
  const s = correct ? Math.min(current.s + 1, 4) : 0;
  return {
    s,
    due: round + ROUND_GAPS[s],
    c: current.c + (correct ? 1 : 0),
    w: current.w + (correct ? 0 : 1),
  };
};

interface FlashcardRating {
  cardId: string;
  correct: boolean;
  round: number;
}

export interface RecordFlashcardCheckRatingsInput {
  assignmentId: string;
  ratings: FlashcardRating[];
}

const MAX_ROUND = 1_000_000;

export function parseRecordFlashcardCheckRatingsInput(
  raw: unknown
): RecordFlashcardCheckRatingsInput {
  const data = isRecord(raw) ? raw : {};
  const assignmentId = data.assignmentId;
  if (
    typeof assignmentId !== 'string' ||
    assignmentId.length === 0 ||
    assignmentId.length > MAX_ID_LENGTH ||
    assignmentId.includes('/')
  )
    invalid('assignmentId is required.');
  if (
    !Array.isArray(data.ratings) ||
    data.ratings.length === 0 ||
    data.ratings.length > MAX_LOG_ENTRIES
  )
    invalid('ratings must be an array of 1 to 600 entries.');
  const ratings = (data.ratings as unknown[]).map((entry): FlashcardRating => {
    if (!isRecord(entry) || typeof entry.correct !== 'boolean')
      return invalid('Malformed rating.');
    const round = entry.round;
    if (
      typeof round !== 'number' ||
      !Number.isInteger(round) ||
      round < 1 ||
      round > MAX_ROUND
    )
      return invalid('Each rating needs a round.');
    return { cardId: parseCardId(entry.cardId), correct: entry.correct, round };
  });
  return { assignmentId, ratings };
}

// Flashcards-mode Checks: the server owns progress.cards, so mastery only moves through the schedule.
export async function handleRecordFlashcardCheckRatings(
  db: admin.firestore.Firestore,
  rawCaller: FlashcardCheckCaller | null,
  rawInput: unknown,
  nowMs: number
): Promise<{ applied: number }> {
  const caller = assertStudentCaller(rawCaller);
  const input = parseRecordFlashcardCheckRatingsInput(rawInput);
  const access = await loadOpenCheck(db, caller, input.assignmentId, nowMs);
  if (access.session.checkMode !== 'flashcards')
    throw new HttpsError('failed-precondition', 'Not a flashcards Check.');
  const cardIds = new Set((await loadCheckCards(access)).map((c) => c.id));
  const progressRef = access.sessionRef.collection('progress').doc(caller.uid);
  return db.runTransaction(async (tx) => {
    const progressSnap = await tx.get(progressRef);
    const progress: Record<string, unknown> = progressSnap.exists
      ? (progressSnap.data() ?? {})
      : {};
    if (isFiniteNumber(progress.submittedAt))
      throw new HttpsError('already-exists', 'Already submitted.');
    const cards: Record<string, unknown> = isRecord(progress.cards)
      ? { ...progress.cards }
      : {};
    let applied = 0;
    for (const rating of input.ratings) {
      if (!cardIds.has(rating.cardId)) continue;
      const current = cardProgressFrom(cards[rating.cardId]);
      // A card is rated once per round it comes due, which also makes retried batches no-ops.
      if (rating.round < current.due) continue;
      cards[rating.cardId] = applyRating(current, rating.round, rating.correct);
      applied += 1;
    }
    if (applied === 0) return { applied };
    const write: Record<string, unknown> = progressSnap.exists
      ? {}
      : newProgressFields(access, 'flashcards');
    write.cards = cards;
    write.lastActiveAt = nowMs;
    tx.set(progressRef, write, { merge: true });
    return { applied };
  });
}

export const recordFlashcardCheckRatingsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 60,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleRecordFlashcardCheckRatings(
      admin.firestore(),
      await callerFrom(request.auth),
      request.data,
      Date.now()
    );
  }
);

export const submitFlashcardCheckV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 60,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleSubmitFlashcardCheck(
      admin.firestore(),
      await callerFrom(request.auth),
      request.data,
      Date.now()
    );
  }
);

function claimClassIds(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];
}

async function callerFrom(
  auth: CallableRequest['auth']
): Promise<FlashcardCheckCaller | null> {
  return auth
    ? {
        uid: auth.uid,
        // A pinLoginV1 token only works in the quiz or video session it was proven for.
        studentRole:
          auth.token.studentRole === true && auth.token.pinLogin !== true,
        classIds: claimClassIds(auth.token.classIds),
        staff: await verifiedStaffIdentity(admin.firestore(), auth.token),
      }
    : null;
}
