import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { pointerMembers } from './pollCodeMembers';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

interface Change {
  before: { exists: boolean; data: () => Doc | undefined };
  after: { exists: boolean; data: () => Doc | undefined };
}

const CODE_RE = /^[A-Z0-9]{1,16}$/;

export function codeOfSessionId(sessionId: string): string | null {
  const at = sessionId.lastIndexOf('_');
  if (at <= 0) return null;
  const code = sessionId.slice(at + 1);
  return CODE_RE.test(code) ? code : null;
}

function isJoinable(data: Doc | undefined): data is Doc {
  if (!data) return false;
  return !(
    data.active !== true &&
    Array.isArray(data.questions) &&
    data.questions.length === 0
  );
}

function outranks(mine: Doc, other: Doc | undefined): boolean {
  if (!isJoinable(other)) return true;
  if (other.active === true) return false;
  if (mine.active === true) return true;
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  return n(mine.updatedAt) > n(other.updatedAt);
}

const RESERVATION_TTL_MS = 15 * 60 * 1000;

const ownerOf = (sessionId: string, code: string) =>
  sessionId.slice(0, sessionId.length - code.length - 1);

function mayHold(
  pointer: Doc | undefined,
  sessionId: string,
  code: string
): boolean {
  if (!pointer) return true;
  return pointerMembers(pointer).includes(ownerOf(sessionId, code));
}

function abandonedReservation(pointer: Doc | undefined, now: number): boolean {
  const at = pointer?.reservedAt ?? pointer?.updatedAt;
  return typeof at === 'number' && now - at > RESERVATION_TTL_MS;
}

function pointerFor(sessionId: string, code: string, previous?: Doc) {
  const teacherUid = ownerOf(sessionId, code);
  const members = previous ? pointerMembers(previous) : [];
  const memberUids =
    members.includes(teacherUid) && members.length > 1 ? members : null;
  const shareId: unknown = previous?.shareId;
  return {
    sessionId,
    teacherUid,
    updatedAt: Date.now(),
    ...(memberUids ? { memberUids } : {}),
    ...(typeof shareId === 'string' ? { shareId } : {}),
  };
}

function parked(p: ReturnType<typeof pointerFor>) {
  const { sessionId: _unused, ...rest } = p;
  void _unused;
  return rest;
}

async function dropVoterSaltOfEndedSession(
  db: Firestore,
  sessionId: string,
  change: Change
): Promise<void> {
  if (!change.before.exists || !isJoinable(change.before.data())) return;
  const now = await db.collection('poll_sessions').doc(sessionId).get();
  if (now.exists && isJoinable(now.data())) return;
  await db.collection('poll_voter_salts').doc(sessionId).delete();
}

const CLEAR_PAGE = 400;

async function deleteAll(db: Firestore, query: admin.firestore.Query) {
  for (;;) {
    const page = await query.limit(CLEAR_PAGE).get();
    if (page.empty) return;
    const batch = db.batch();
    for (const d of page.docs) batch.delete(d.ref);
    await batch.commit();
    if (page.size < CLEAR_PAGE) return;
  }
}

async function clearVotersOfRevivedSession(
  db: Firestore,
  sessionId: string,
  change: Change
): Promise<void> {
  if (change.before.exists && isJoinable(change.before.data())) return;
  const sessionRef = db.collection('poll_sessions').doc(sessionId);
  const now = await sessionRef.get();
  if (!now.exists || !isJoinable(now.data())) return;
  const salt = await db.collection('poll_voter_salts').doc(sessionId).get();
  if (salt.exists) return;
  await deleteAll(
    db,
    db.collection('poll_joins').where('sessionId', '==', sessionId)
  );
  await deleteAll(db, sessionRef.collection('votes'));
}

export async function handlePollSessionWrite(
  db: Firestore,
  sessionId: string,
  change: Change | undefined
): Promise<void> {
  if (!change) return;
  await dropVoterSaltOfEndedSession(db, sessionId, change);
  await clearVotersOfRevivedSession(db, sessionId, change);
  const code = codeOfSessionId(sessionId);
  if (!code) return;
  const pointerRef = db.collection('poll_codes').doc(code);
  const sessions = db.collection('poll_sessions');
  await db.runTransaction(async (tx) => {
    const pointer = await tx.get(pointerRef);
    const ptr = pointer.exists ? pointer.data() : undefined;
    const snap = await tx.get(sessions.doc(sessionId));
    const mine = snap.exists ? snap.data() : undefined;
    if (mine && mine.code !== undefined && mine.code !== code) return;
    const current = ptr ? (ptr.sessionId as unknown) : null;
    const holds = current === sessionId;
    if (isJoinable(mine) && !holds && typeof current === 'string') {
      const other = await tx.get(sessions.doc(current));
      if (!outranks(mine, other.exists ? other.data() : undefined)) return;
      if (
        !mayHold(ptr, sessionId, code) &&
        !(!other.exists && abandonedReservation(ptr, Date.now()))
      ) {
        return;
      }
    }
    if (isJoinable(mine) && !holds) {
      if (!ptr) return;
      if (typeof current !== 'string' && !mayHold(ptr, sessionId, code)) return;
      tx.set(pointerRef, pointerFor(sessionId, code, ptr));
      return;
    }
    if (!holds) return;
    if (isJoinable(mine) && mine.active === true) return;
    const rivals = await tx.get(sessions.where('code', '==', code));
    let best: { id: string; data: Doc } | null = isJoinable(mine)
      ? { id: sessionId, data: mine }
      : null;
    for (const d of rivals.docs) {
      const data = d.data();
      if (d.id === sessionId) continue;
      if (codeOfSessionId(d.id) !== code || !isJoinable(data)) continue;
      if (!mayHold(ptr, d.id, code)) continue;
      if (!best || outranks(data, best.data)) best = { id: d.id, data };
    }
    if (isJoinable(mine) && (!best || best.id === sessionId)) return;
    if (!best) tx.set(pointerRef, parked(pointerFor(sessionId, code, ptr)));
    else tx.set(pointerRef, pointerFor(best.id, code, ptr));
  });
}

export const pollCodePointer = onDocumentWritten(
  {
    document: 'poll_sessions/{sessionId}',
    memory: '256MiB',
    maxInstances: 10,
    retry: true,
  },
  async (event) => {
    await handlePollSessionWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data
    );
  }
);
