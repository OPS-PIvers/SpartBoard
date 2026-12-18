import { createHash, createHmac, randomBytes, randomInt } from 'crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isTeacherShapedToken, type AiCallerToken } from './aiCallerGate';
import { isLiveAdmin, OPERATOR_ORG_ID } from './authz';
import { isStaffMemberData } from './districtStaff';
import { assertViewAsAllowed } from './viewAsGuard';
import { pointerMembers } from './pollCodeMembers';
import { safeErr } from './safeLog';
import { clientKey } from './clientKey';

type Firestore = admin.firestore.Firestore;
type DocRef = admin.firestore.DocumentReference;

const LIMITS = 'poll_code_limits';
const JOINS = 'poll_joins';
const MINUTE_MS = 60 * 1000;
export const CALLER_WINDOW_MS = 60 * MINUTE_MS;
export const GLOBAL_WINDOW_MS = 10 * MINUTE_MS;
const JOIN_TTL_MS = 7 * 24 * 60 * MINUTE_MS;
export const POLL_CODE_CALLER_MAX_MISSES = 10;
export const POLL_CODE_GLOBAL_MAX_MISSES = 300;
export const POLL_CODE_GLOBAL_SHARDS = 100;
export const POLL_CODE_SHARD_MAX_MISSES = Math.floor(
  POLL_CODE_GLOBAL_MAX_MISSES / POLL_CODE_GLOBAL_SHARDS
);
export const POLL_CODE_SHARD_PROBES = 5;
export const POLL_CODE_OVERFLOW_PER_IP = 30;
export const POLL_CODE_OVERFLOW_GLOBAL_MAX = 300;
const ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
const CODE_LENGTH = 5;
const MINT_TRIES = 5;

export function normalizePollCodeInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const code = raw
    .trim()
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  return /^[A-Z0-9]{1,16}$/.test(code) ? code : '';
}

export const pollJoinId = (sessionId: string, uid: string): string =>
  `${sessionId}__${uid}`;

const expireAt = (ms: number) => admin.firestore.Timestamp.fromMillis(ms);

let warnedGlobalBucket = -1;

const tooMany = () =>
  new HttpsError('resource-exhausted', 'Too many poll code lookups.');

interface LookupSlot {
  callerRef: DocRef;
  shardRef: DocRef | null;
}

const codesOf = (data: Record<string, unknown> | undefined): string[] =>
  Array.isArray(data?.codes)
    ? (data.codes as unknown[]).filter(
        (c): c is string => typeof c === 'string'
      )
    : [];

const countOf = (data: Record<string, unknown> | undefined): number =>
  typeof data?.misses === 'number' ? data.misses : 0;

async function reserveOnShard(
  db: Firestore,
  callerRef: DocRef,
  shardRef: DocRef,
  code: string,
  now: number
): Promise<LookupSlot | null> {
  return db.runTransaction(async (tx) => {
    const codes = codesOf((await tx.get(callerRef)).data());
    if (codes.includes(code)) return { callerRef, shardRef: null };
    if (codes.length >= POLL_CODE_CALLER_MAX_MISSES) throw tooMany();
    const misses = countOf((await tx.get(shardRef)).data());
    if (misses >= POLL_CODE_SHARD_MAX_MISSES) return null;
    tx.set(
      callerRef,
      {
        codes: [...codes, code],
        expireAt: expireAt(now + 2 * CALLER_WINDOW_MS),
      },
      { merge: true }
    );
    tx.set(
      shardRef,
      { misses: misses + 1, expireAt: expireAt(now + 2 * GLOBAL_WINDOW_MS) },
      { merge: true }
    );
    return { callerRef, shardRef };
  });
}

export function addressKey(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::')
    ? [
        ...left,
        ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'),
        ...right,
      ]
    : left;
  return groups
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(':');
}

async function reserveOverflow(
  db: Firestore,
  callerRef: DocRef,
  ip: string,
  code: string,
  now: number
): Promise<LookupSlot | null> {
  const bucket = Math.floor(now / GLOBAL_WINDOW_MS);
  const ipKey = createHash('sha256')
    .update(addressKey(ip))
    .digest('hex')
    .slice(0, 32);
  const ipRef = db.collection(LIMITS).doc(`ip__${ipKey}__${bucket}`);
  const allRef = db.collection(LIMITS).doc(`overflow__${bucket}`);
  return db.runTransaction(async (tx) => {
    const codes = codesOf((await tx.get(callerRef)).data());
    if (codes.includes(code)) return { callerRef, shardRef: null };
    if (codes.length > 0) return null;
    const [ipSnap, allSnap] = await Promise.all([
      tx.get(ipRef),
      tx.get(allRef),
    ]);
    const misses = countOf(ipSnap.data());
    const all = countOf(allSnap.data());
    if (
      misses >= POLL_CODE_OVERFLOW_PER_IP ||
      all >= POLL_CODE_OVERFLOW_GLOBAL_MAX
    )
      return null;
    tx.set(
      allRef,
      { misses: all + 1, expireAt: expireAt(now + 2 * GLOBAL_WINDOW_MS) },
      { merge: true }
    );
    tx.set(
      callerRef,
      {
        codes: [code],
        expireAt: expireAt(now + 2 * CALLER_WINDOW_MS),
      },
      { merge: true }
    );
    tx.set(
      ipRef,
      { misses: misses + 1, expireAt: expireAt(now + 2 * GLOBAL_WINDOW_MS) },
      { merge: true }
    );
    return { callerRef, shardRef: ipRef };
  });
}

export async function takeLookupSlot(
  db: Firestore,
  uid: string,
  code: string,
  now: number,
  pickShard: () => number = () => randomInt(POLL_CODE_GLOBAL_SHARDS),
  ip = ''
): Promise<LookupSlot> {
  const bucket = Math.floor(now / GLOBAL_WINDOW_MS);
  const callerRef = db
    .collection(LIMITS)
    .doc(`uid__${uid}__${Math.floor(now / CALLER_WINDOW_MS)}`);
  const tried = new Set<number>();
  for (let probe = 0; probe < POLL_CODE_SHARD_PROBES; probe += 1) {
    let shard = Math.abs(Math.trunc(pickShard())) % POLL_CODE_GLOBAL_SHARDS;
    while (tried.has(shard)) shard = (shard + 1) % POLL_CODE_GLOBAL_SHARDS;
    tried.add(shard);
    const slot = await reserveOnShard(
      db,
      callerRef,
      db.collection(LIMITS).doc(`global__${bucket}__${shard}`),
      code,
      now
    );
    if (slot) return slot;
  }
  const overflow = ip
    ? await reserveOverflow(db, callerRef, ip, code, now)
    : null;
  if (overflow) return overflow;
  if (warnedGlobalBucket !== bucket) {
    warnedGlobalBucket = bucket;
    logger.warn('[pollCode] global miss cap reached; refusing new codes', {
      probes: POLL_CODE_SHARD_PROBES,
    });
  }
  throw tooMany();
}

export async function refundSlot(
  db: Firestore,
  slot: LookupSlot,
  code: string
): Promise<void> {
  try {
    await db.runTransaction(async (tx) => {
      const codes = codesOf((await tx.get(slot.callerRef)).data());
      const shard = slot.shardRef ? await tx.get(slot.shardRef) : null;
      if (codes.includes(code)) {
        tx.set(
          slot.callerRef,
          { codes: codes.filter((c) => c !== code) },
          { merge: true }
        );
      }
      if (slot.shardRef && shard) {
        tx.set(
          slot.shardRef,
          { misses: Math.max(0, countOf(shard.data()) - 1) },
          { merge: true }
        );
      }
    });
  } catch (err) {
    logger.warn('[pollCode] slot refund failed', safeErr(err));
  }
}

export interface PollJoin {
  sessionId: string;
  voterId: string;
}

const SALTS = 'poll_voter_salts';

async function recordJoin(
  db: Firestore,
  sessionId: string,
  uid: string,
  now: number
): Promise<string> {
  const ref = db.collection(JOINS).doc(pollJoinId(sessionId, uid));
  const saltRef = db.collection(SALTS).doc(sessionId);
  let held: unknown = (await saltRef.get()).data()?.salt;
  if (typeof held !== 'string' || !held) {
    try {
      await saltRef.create({
        salt: randomBytes(16).toString('hex'),
        createdAt: now,
      });
    } catch {
      // Another join created it first.
    }
    held = (await saltRef.get()).data()?.salt;
  }
  if (typeof held !== 'string' || !held) throw new Error('No voter salt.');
  const voterId = createHmac('sha256', held)
    .update(uid)
    .digest('hex')
    .slice(0, 20);
  const code = sessionId.slice(sessionId.lastIndexOf('_') + 1);
  await ref.set({
    sessionId,
    uid,
    code,
    voterId,
    joinedAt: now,
    expireAt: expireAt(now + JOIN_TTL_MS),
  });
  return voterId;
}

async function rejoinExisting(
  db: Firestore,
  uid: string,
  code: string,
  now: number
): Promise<PollJoin | null> {
  const joins = await db
    .collection(JOINS)
    .where('uid', '==', uid)
    .where('code', '==', code)
    .limit(5)
    .get();
  const held = new Set(
    joins.docs
      .map((d) => d.data().sessionId as unknown)
      .filter((id): id is string => typeof id === 'string')
  );
  if (held.size === 0) return null;
  const sessionId: unknown = (
    await db.collection('poll_codes').doc(code).get()
  ).data()?.sessionId;
  if (typeof sessionId !== 'string' || !held.has(sessionId)) return null;
  if (!(await db.collection('poll_sessions').doc(sessionId).get()).exists) {
    return null;
  }
  return { sessionId, voterId: await recordJoin(db, sessionId, uid, now) };
}

export async function resolvePollCode(
  db: Firestore,
  uid: string,
  code: string,
  now: number = Date.now(),
  pickShard?: () => number,
  ip = ''
): Promise<PollJoin | null> {
  if (!code) return null;
  let slot: LookupSlot;
  try {
    slot = await takeLookupSlot(db, uid, code, now, pickShard, ip);
  } catch (err) {
    if (err instanceof HttpsError && err.code === 'resource-exhausted') {
      const rejoin = await rejoinExisting(db, uid, code, now);
      if (rejoin) return rejoin;
    }
    throw err;
  }
  const pointer = await db.collection('poll_codes').doc(code).get();
  const sessionId: unknown = pointer.data()?.sessionId;
  const session =
    typeof sessionId === 'string' && sessionId
      ? await db.collection('poll_sessions').doc(sessionId).get()
      : null;
  if (typeof sessionId !== 'string' || !session?.exists) return null;
  await refundSlot(db, slot, code);
  try {
    return { sessionId, voterId: await recordJoin(db, sessionId, uid, now) };
  } catch (err) {
    logger.warn('[resolvePollCodeV1] join write failed', safeErr(err));
    throw new HttpsError('unavailable', 'Could not join the poll.');
  }
}

export const POLL_CODE_MINT_MAX_PER_HOUR = 30;
export const RESERVATION_TTL_MS = 15 * MINUTE_MS;
export const PARKED_CODE_TTL_MS = 90 * 24 * 60 * MINUTE_MS;

export const boardShareIdOf = (raw: unknown): string =>
  typeof raw === 'string' && raw && !raw.includes('/') && raw.length <= 128
    ? raw
    : '';

export async function mintPollCode(
  db: Firestore,
  teacherUid: string,
  now: number = Date.now(),
  pick: () => number = () => randomInt(ALPHABET.length),
  shareId = ''
): Promise<string> {
  const capRef = db
    .collection(LIMITS)
    .doc(`mint__${teacherUid}__${Math.floor(now / CALLER_WINDOW_MS)}`);
  const minted: unknown = (await capRef.get()).data()?.count;
  if (typeof minted === 'number' && minted >= POLL_CODE_MINT_MAX_PER_HOUR) {
    throw new HttpsError('resource-exhausted', 'Too many poll codes minted.');
  }
  try {
    await capRef.set(
      {
        count: admin.firestore.FieldValue.increment(1),
        expireAt: expireAt(now + 2 * CALLER_WINDOW_MS),
      },
      { merge: true }
    );
  } catch (err) {
    logger.warn('[mintPollCodeV1] mint counter write failed', safeErr(err));
  }
  for (let attempt = 0; attempt < MINT_TRIES; attempt += 1) {
    let code = '';
    while (code.length < CODE_LENGTH) code += ALPHABET[pick()];
    const ref = db.collection('poll_codes').doc(code);
    const reserved = await db.runTransaction(async (tx) => {
      const pointer = await tx.get(ref);
      if (pointer.exists) {
        const data = pointer.data() ?? {};
        const sid: unknown = data.sessionId;
        const at: unknown = data.reservedAt ?? data.updatedAt;
        const age = typeof at === 'number' ? now - at : 0;
        if (typeof sid !== 'string' || !sid) {
          if (age <= PARKED_CODE_TTL_MS) return false;
        } else {
          if (age <= RESERVATION_TTL_MS) return false;
          if ((await tx.get(db.collection('poll_sessions').doc(sid))).exists) {
            return false;
          }
        }
      }
      tx.set(ref, {
        sessionId: `${teacherUid}_${code}`,
        teacherUid,
        updatedAt: now,
        reservedAt: now,
        shareId,
      });
      return true;
    });
    if (reserved) return code;
  }
  throw new HttpsError(
    'resource-exhausted',
    'Could not generate a unique poll join code.'
  );
}

export const resolvePollCodeV1 = onCall(
  {
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    maxInstances: 5,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const data = (request.data ?? {}) as { code?: unknown };
    const join = await resolvePollCode(
      admin.firestore(),
      request.auth.uid,
      normalizePollCodeInput(data.code),
      Date.now(),
      undefined,
      clientKey(
        request.rawRequest?.get?.('x-forwarded-for'),
        request.rawRequest?.ip
      )
    );
    return {
      sessionId: join?.sessionId ?? null,
      voterId: join?.voterId ?? null,
    };
  }
);

export async function isPollStaffCaller(
  db: Firestore,
  token: AiCallerToken
): Promise<boolean> {
  if (!isTeacherShapedToken(token)) return false;
  const email = (token.email as string).toLowerCase();
  const member = await db
    .doc(`organizations/${OPERATOR_ORG_ID}/members/${email}`)
    .get();
  return (
    isStaffMemberData(member.data()) ||
    (await isLiveAdmin(db, email, token, member))
  );
}

export const mintPollCodeV1 = onCall(
  {
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    maxInstances: 5,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (
      !request.auth ||
      !(await isPollStaffCaller(admin.firestore(), request.auth.token))
    ) {
      throw new HttpsError('permission-denied', 'Teacher sign-in required.');
    }
    const data = (request.data ?? {}) as { shareId?: unknown };
    return {
      code: await mintPollCode(
        admin.firestore(),
        request.auth.uid,
        Date.now(),
        undefined,
        boardShareIdOf(data.shareId)
      ),
    };
  }
);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

type BoardRole = 'host' | 'collaborator' | 'viewer' | null;

function boardRole(
  share: Record<string, unknown>,
  link: Record<string, unknown> | null,
  uid: string
): BoardRole {
  if (share.originalAuthor === uid || link?.hostUid === uid) return 'host';
  const roles = [share.participants, link?.participants].map((p) =>
    isRecord(p) && isRecord(p[uid]) ? p[uid].role : undefined
  );
  if (roles.includes('collaborator')) return 'collaborator';
  return roles.some((r) => r !== undefined) ? 'viewer' : null;
}

const boardShowsCode = (share: Record<string, unknown>, code: string) =>
  Array.isArray(share.widgets) &&
  share.widgets.some(
    (w: unknown) =>
      isRecord(w) &&
      w.type === 'poll' &&
      isRecord(w.config) &&
      w.config.joinCode === code
  );

const notOnBoard = () =>
  new HttpsError('permission-denied', 'Not on this board.');

export async function claimPollCode(
  db: Firestore,
  uid: string,
  code: string,
  shareId: string,
  now: number = Date.now(),
  pickShard?: () => number,
  ip = ''
): Promise<true> {
  if (!code || !shareId || shareId.includes('/') || shareId.length > 128) {
    throw new HttpsError('invalid-argument', 'A code and board are required.');
  }
  const slot = await takeLookupSlot(db, uid, code, now, pickShard, ip);
  let claimed = false;
  try {
    claimed = await claimPollCodeTx(db, uid, code, shareId);
  } catch (err) {
    if (!(err instanceof HttpsError) || err.code !== 'permission-denied') {
      throw err;
    }
  }
  if (!claimed) throw notOnBoard();
  await refundSlot(db, slot, code);
  return true;
}

async function claimPollCodeTx(
  db: Firestore,
  uid: string,
  code: string,
  shareId: string
): Promise<boolean> {
  const pointerRef = db.collection('poll_codes').doc(code);
  const shareRef = db.collection('shared_boards').doc(shareId);
  return db.runTransaction(async (tx) => {
    const [pointer, shareSnap] = await Promise.all([
      tx.get(pointerRef),
      tx.get(shareRef),
    ]);
    if (!pointer.exists) return false;
    const members = pointerMembers(pointer.data());
    if (members.includes(uid)) return true;
    if (pointer.data()?.shareId !== shareId) throw notOnBoard();
    const share: Record<string, unknown> = shareSnap.data() ?? {};
    const mode = share.intendedMode;
    if (!shareSnap.exists || mode === 'substitute' || mode === 'copy') {
      throw notOnBoard();
    }
    const linkId = share.linkedCollectionId;
    const linkSnap =
      typeof linkId === 'string' && linkId && !linkId.includes('/')
        ? await tx.get(db.collection('linked_collections').doc(linkId))
        : null;
    const linkData = linkSnap?.data();
    const link =
      linkData &&
      linkData.ended !== true &&
      Array.isArray(linkData.boards) &&
      linkData.boards.some((b: unknown) => isRecord(b) && b.shareId === shareId)
        ? linkData
        : null;
    const role = boardRole(share, link, uid);
    const holder: unknown = pointer.data()?.teacherUid;
    if (
      (role !== 'host' && role !== 'collaborator') ||
      typeof holder !== 'string' ||
      !boardShowsCode(share, code)
    ) {
      throw notOnBoard();
    }
    const holderBoards = await tx.get(
      db
        .collection('users')
        .doc(holder)
        .collection('dashboards')
        .where('linkedShareId', '==', shareId)
        .limit(20)
    );
    const holderRows = holderBoards.docs
      .map((d) => d.data())
      .filter((d) => d.linkedShareEnded !== true && boardShowsCode(d, code));
    if (holderRows.length === 0) throw notOnBoard();
    const holderLinked =
      share.originalAuthor === holder ||
      link?.hostUid === holder ||
      (link?.mode === 'synced' &&
        isRecord(link.participants) &&
        isRecord(link.participants[holder]) &&
        link.participants[holder].role === 'collaborator');
    if (
      !holderLinked &&
      !holderRows.some((d) => d.linkedShareRole === 'collaborator')
    ) {
      throw notOnBoard();
    }
    tx.update(pointerRef, { memberUids: [...members, uid] });
    return true;
  });
}

export const claimPollCodeV1 = onCall(
  {
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    maxInstances: 5,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (
      !request.auth ||
      !(await isPollStaffCaller(admin.firestore(), request.auth.token))
    ) {
      throw new HttpsError('permission-denied', 'Teacher sign-in required.');
    }
    const data = (request.data ?? {}) as { code?: unknown; shareId?: unknown };
    const claimed = await claimPollCode(
      admin.firestore(),
      request.auth.uid,
      normalizePollCodeInput(data.code),
      typeof data.shareId === 'string' ? data.shareId : '',
      Date.now(),
      undefined,
      clientKey(
        request.rawRequest?.get?.('x-forwarded-for'),
        request.rawRequest?.ip
      )
    ).catch((err: unknown) => {
      if (err instanceof HttpsError && err.code === 'permission-denied') {
        return false;
      }
      throw err;
    });
    return { claimed };
  }
);
