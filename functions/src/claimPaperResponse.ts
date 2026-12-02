import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import {
  ALLOWED_ORIGINS,
  encodeResponseKeySegment,
  pinIndexKey,
  quizPinKeySegment,
  retiredPinKey,
} from './classlinkShared';
import {
  pinLoginExpireAt,
  pinLoginLimited,
  pinLoginRefs,
  readPinLoginAttempts,
  readPinLoginSession,
  recordPinLoginMiss,
} from './studentIdentity';
import { assertViewAsAllowed } from './viewAsGuard';

// Same grace firestore.rules gives closeAt, endedAt and openAt.
const CLOSE_GRACE_MS = 120000;

export type ClaimPaperResponseResult =
  | { claimed: true }
  | {
      claimed: false;
      reason:
        | 'session-not-found'
        | 'not-hybrid'
        | 'closed'
        | 'not-open'
        | 'anonymous-join-disabled'
        | 'assessment'
        | 'period'
        | 'pin-login-required'
        | 'not-found'
        | 'rate-limited';
    };

interface ClaimCaller {
  uid: string;
  anonymous: boolean;
}

const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/** The periodAccess key for the row's period: its own, the caller's pick when that period carries the row's label, or the only one that does. */
function resolvePeriodClassId(
  periodAccess: Record<string, { label?: unknown } | undefined>,
  row: admin.firestore.DocumentData,
  wanted: string
): string | null {
  if (typeof row.classId === 'string' && row.classId in periodAccess) {
    return row.classId;
  }
  const matching = Object.keys(periodAccess).filter(
    (k) => periodAccess[k]?.label === row.classPeriod
  );
  if (wanted && matching.includes(wanted)) return wanted;
  return matching.length === 1 ? matching[0] : null;
}

/** A scan-first row the paper import left at its PIN key, no device owning it yet. */
const isUnownedScannedRow = (
  row: admin.firestore.DocumentData,
  key: string
): boolean =>
  row.status === 'joined' &&
  row.studentUid === key &&
  typeof row.paperWrittenBatchId === 'string';

/** True when a scan-first row is still waiting at its PIN key for a device to claim it. */
async function scannedRowWaiting(
  tx: admin.firestore.Transaction,
  sessionRef: admin.firestore.DocumentReference
): Promise<boolean> {
  const joined = await tx.get(
    sessionRef.collection('responses').where('status', '==', 'joined')
  );
  return joined.docs.some((d) => {
    return isUnownedScannedRow(d.data(), d.ref.id);
  });
}

/** A PIN device takes over a scan-first hybrid row the paper import left at its PIN key (studentUid still the key). */
export async function handleClaimPaperResponse(
  db: admin.firestore.Firestore,
  caller: ClaimCaller | null,
  raw: unknown,
  now: number = Date.now()
): Promise<ClaimPaperResponseResult> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (!caller.anonymous) {
    throw new HttpsError(
      'permission-denied',
      'Only a PIN join can claim a paper row.'
    );
  }
  const data = (raw ?? {}) as Record<string, unknown>;
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
  const pin = typeof data.pin === 'string' ? data.pin.trim() : '';
  const period = typeof data.period === 'string' ? data.period : '';
  const wantedClassId = typeof data.classId === 'string' ? data.classId : '';
  if (!sessionId || sessionId.includes('/') || !pin || pin.length > 10) {
    throw new HttpsError('invalid-argument', 'sessionId and pin are required.');
  }

  const sessionSnap = await db.collection('quiz_sessions').doc(sessionId).get();
  if (!sessionSnap.exists)
    return { claimed: false, reason: 'session-not-found' };
  const s = sessionSnap.data() ?? {};
  const teacherUid = typeof s.teacherUid === 'string' ? s.teacherUid : '';
  if (!teacherUid || strList(s.paperWrittenQuestionIds).length === 0) {
    return { claimed: false, reason: 'not-hybrid' };
  }
  if ((s.mode ?? 'submissions') !== 'submissions') {
    return { claimed: false, reason: 'not-hybrid' };
  }
  if (s.allowAnonymousJoin === false || s.audience === 'staff') {
    return { claimed: false, reason: 'anonymous-join-disabled' };
  }
  const closeAt = num(s.closeAt);
  const endedAt = num(s.endedAt) ?? 0;
  if (
    (closeAt !== null && now >= closeAt + CLOSE_GRACE_MS) ||
    (s.status === 'ended' && now >= endedAt + CLOSE_GRACE_MS)
  ) {
    return { claimed: false, reason: 'closed' };
  }
  const openAt = num(s.openAt);
  if (openAt !== null && now < openAt - CLOSE_GRACE_MS) {
    return { claimed: false, reason: 'not-open' };
  }
  // Per-period sessions refuse a self-picked PIN period in assessment mode, as the create rule does.
  if (s.periodAccess != null && s.accessMode === 'assessment') {
    return { claimed: false, reason: 'assessment' };
  }
  const periodNames = strList(s.periodNames);
  if (periodNames.length > 0 && !periodNames.includes(period)) {
    return { claimed: false, reason: 'period' };
  }
  const rosterIds = strList(s.rosterIds);
  const pinOpen = rosterIds.length === 0 || strList(s.classIds).length === 0;
  // A sign-in-length PIN on a ClassLink-rostered session goes through pinLoginV1.
  if (!pinOpen && encodeResponseKeySegment(pin).replace(/_/g, '').length >= 6) {
    return { claimed: false, reason: 'pin-login-required' };
  }
  const retired = await db
    .collection('users')
    .doc(teacherUid)
    .collection('retired_pins')
    .doc(retiredPinKey(period, pin))
    .get();
  const retiredData = retired.exists ? (retired.data() ?? {}) : null;
  // Counted as a miss below, so retired PINs can't be probed for free.
  const isRetired =
    retiredData !== null &&
    (strList(retiredData.rosterIds).some((id) => rosterIds.includes(id)) ||
      (typeof retiredData.rosterId === 'string' &&
        rosterIds.includes(retiredData.rosterId)));
  const periodAccess =
    s.periodAccess && typeof s.periodAccess === 'object'
      ? (s.periodAccess as Record<string, { label?: unknown } | undefined>)
      : null;

  const responseKey = `pin-${encodeResponseKeySegment(period)}-${quizPinKeySegment(pin)}`;
  const responseRef = sessionSnap.ref.collection('responses').doc(responseKey);
  const indexKey = pinIndexKey(period, pin);
  const refs = pinLoginRefs(
    db,
    sessionId,
    caller.uid,
    indexKey,
    teacherUid,
    rosterIds
  );

  return db.runTransaction(async (tx) => {
    const [callerSnap, ...rest] = await Promise.all(
      [refs.caller, ...refs.shared, responseRef].map((r) => tx.get(r))
    );
    const responseSnap = rest[rest.length - 1];
    const row = responseSnap.exists ? (responseSnap.data() ?? {}) : null;
    // A retry after a lost reply: the row is already this caller's.
    if (row?.studentUid === caller.uid) return { claimed: true } as const;
    const a = readPinLoginAttempts(callerSnap.data(), now);
    const shared = rest
      .slice(0, -1)
      .map((snap) => readPinLoginSession(snap.data(), now));
    // Paper claims keep the strict lockout until the paper-claim design is settled.
    const limited = pinLoginLimited(a, shared, [], caller.uid, indexKey, {
      cleanTry: false,
    });
    const claimable =
      !isRetired &&
      row !== null &&
      isUnownedScannedRow(row, responseKey) &&
      (periodNames.length === 0 ||
        periodNames.includes(String(row.classPeriod)));
    if (!claimable) {
      // Only a guess that finds nothing (or a retired PIN) is a miss; an owned row is an ordinary rejoin on another device.
      if (isRetired) recordPinLoginMiss(tx, refs, a, shared);
      else if (row === null && !limited) {
        // With no scanned row waiting, a denial is not a guess at one, so it spends only the caller's own budget.
        const waiting = await scannedRowWaiting(tx, sessionSnap.ref);
        recordPinLoginMiss(
          tx,
          waiting ? refs : { caller: refs.caller, shared: [] },
          a,
          waiting ? shared : []
        );
      }
      return {
        claimed: false,
        reason: limited ? 'rate-limited' : 'not-found',
      } as const;
    }
    if (limited) return { claimed: false, reason: 'rate-limited' } as const;
    // Per-period rules gate reads and writes on the row's classId, so a claim there must name its period's key.
    let classId: string | null = null;
    if (periodAccess) {
      classId = resolvePeriodClassId(periodAccess, row, wantedClassId);
      if (!classId) return { claimed: false, reason: 'period' } as const;
    }
    if (!a.indexKeys.includes(indexKey)) a.indexKeys.push(indexKey);
    tx.set(refs.caller, { ...a, expireAt: pinLoginExpireAt(a.windowStart) });
    tx.update(responseRef, {
      studentUid: caller.uid,
      ...(classId && row.classId !== classId ? { classId } : {}),
      // A device-owned row ages into the idle and end-of-run turn-ins like one the device created.
      lastWriteAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { claimed: true } as const;
  });
}

export const claimPaperResponseV1 = onCall(
  { memory: '256MiB', invoker: 'public', cors: ALLOWED_ORIGINS },
  async (request) => {
    await assertViewAsAllowed(request);
    const auth = request.auth;
    const caller = auth
      ? {
          uid: auth.uid,
          anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
        }
      : null;
    return handleClaimPaperResponse(admin.firestore(), caller, request.data);
  }
);

export type ReleasePaperResponseResult =
  | { released: true }
  | { released: false; reason: 'not-claimed' | 'not-found' | 'rate-limited' };

interface ReleaseCaller {
  uid: string;
  anonymous: boolean;
  studentRole: boolean;
}

const RELEASE_WINDOW_MS = 60_000;
const RELEASE_MAX_PER_WINDOW = 30;
const releaseCalls = new Map<string, number[]>();

function releaseLimited(uid: string, now: number): boolean {
  const recent = (releaseCalls.get(uid) ?? []).filter(
    (t) => now - t < RELEASE_WINDOW_MS
  );
  if (recent.length >= RELEASE_MAX_PER_WINDOW) {
    releaseCalls.set(uid, recent);
    return true;
  }
  recent.push(now);
  releaseCalls.set(uid, recent);
  return false;
}

export function __resetReleaseLimits(): void {
  releaseCalls.clear();
}

/** The session's teacher hands a claimed scan-first row back to its PIN key so the next PIN join can claim it. */
export async function handleReleasePaperResponse(
  db: admin.firestore.Firestore,
  caller: ReleaseCaller | null,
  raw: unknown,
  now: number = Date.now()
): Promise<ReleasePaperResponseResult> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole) {
    throw new HttpsError('permission-denied', 'Teachers only.');
  }
  const data = (raw ?? {}) as Record<string, unknown>;
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
  const responseKey =
    typeof data.responseKey === 'string' ? data.responseKey : '';
  if (
    !sessionId ||
    sessionId.includes('/') ||
    !responseKey ||
    responseKey.includes('/') ||
    !responseKey.startsWith('pin-')
  ) {
    throw new HttpsError(
      'invalid-argument',
      'sessionId and responseKey are required.'
    );
  }
  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists || sessionSnap.data()?.teacherUid !== caller.uid) {
    throw new HttpsError(
      'permission-denied',
      'Only the teacher who owns this session can release a row.'
    );
  }
  if (releaseLimited(caller.uid, now)) {
    return { released: false, reason: 'rate-limited' };
  }
  const responseRef = sessionRef.collection('responses').doc(responseKey);
  const seatsQuery = sessionRef
    .collection('seats')
    .where('responseKey', '==', responseKey);
  return db.runTransaction(async (tx) => {
    const [snap, seats, liveSession] = await Promise.all([
      tx.get(responseRef),
      tx.get(seatsQuery),
      tx.get(sessionRef),
    ]);
    if (!snap.exists) return { released: false, reason: 'not-found' } as const;
    const row = snap.data() ?? {};
    if (typeof row.paperWrittenBatchId !== 'string') {
      return { released: false, reason: 'not-claimed' } as const;
    }
    // Content rules trust a seat without checking studentUid, so every device seated on the row loses it.
    seats.docs.forEach((seat) => tx.delete(seat.ref));
    // Already at its PIN key: a retry after a lost reply lands here.
    if (row.studentUid !== responseKey) {
      tx.update(responseRef, { studentUid: responseKey });
      // A "Let in now" pass is keyed by uid and would also keep the old device past the period gate.
      const live: Record<string, unknown> = liveSession.data() ?? {};
      const access = live.studentAccess;
      const oldUid: unknown = row.studentUid;
      if (
        typeof oldUid === 'string' &&
        access !== null &&
        typeof access === 'object' &&
        oldUid in access
      ) {
        const rest = { ...(access as Record<string, unknown>) };
        delete rest[oldUid];
        const from = live.studentAccessFrom;
        if (from !== null && typeof from === 'object' && oldUid in from) {
          const restFrom = { ...(from as Record<string, unknown>) };
          delete restFrom[oldUid];
          tx.update(sessionRef, {
            studentAccess: rest,
            studentAccessFrom: restFrom,
          });
        } else {
          tx.update(sessionRef, { studentAccess: rest });
        }
      }
    }
    return { released: true } as const;
  });
}

export const releasePaperResponseV1 = onCall(
  { memory: '256MiB', invoker: 'public', cors: ALLOWED_ORIGINS },
  async (request) => {
    await assertViewAsAllowed(request);
    const auth = request.auth;
    const caller = auth
      ? {
          uid: auth.uid,
          anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
          studentRole: auth.token.studentRole === true,
        }
      : null;
    return handleReleasePaperResponse(admin.firestore(), caller, request.data);
  }
);
