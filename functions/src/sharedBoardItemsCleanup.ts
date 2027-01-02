import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { keepMemberDrawings } from './keepMemberDrawings';

export const SHARED_BOARD_ITEMS = 'items';

type ShareData = Record<string, unknown> | undefined;

function participantUids(data: ShareData): string[] {
  const p = data?.participants;
  return p && typeof p === 'object' && !Array.isArray(p) ? Object.keys(p) : [];
}

function memberUids(data: ShareData): Set<string> {
  const members = new Set(participantUids(data));
  const author = data?.originalAuthor;
  if (typeof author === 'string') members.add(author);
  return members;
}

export function orphanedCopies(
  before: ShareData,
  after: ShareData
): { all: true } | { all: false; ownerUids: string[] } {
  if (!after) return { all: true };
  if (!before) return { all: false, ownerUids: [] };
  const stay = memberUids(after);
  return {
    all: false,
    ownerUids: participantUids(before).filter((uid) => !stay.has(uid)),
  };
}

function isThisInstanceCopy(
  copy: admin.firestore.QueryDocumentSnapshot,
  share: Record<string, unknown>
): boolean {
  const nonce: unknown = copy.get('shareNonce');
  return (nonce ?? null) === (share.createdNonce ?? null);
}

const picksRef = (
  db: admin.firestore.Firestore,
  shareId: string,
  uid: string
) => db.doc(`users/${uid}/board_item_picks/${shareId}`);

const picksDocs = (
  db: admin.firestore.Firestore,
  shareId: string,
  uids: string[]
) => Promise.all(uids.map((uid) => picksRef(db, shareId, uid).delete()));

const deletePicksOfNonMembers = (
  db: admin.firestore.Firestore,
  shareId: string,
  uids: Set<string>
) =>
  db.runTransaction(async (tx) => {
    const share = await tx.get(db.collection('shared_boards').doc(shareId));
    const members = memberUids(share.data());
    for (const uid of uids) {
      if (!members.has(uid)) tx.delete(picksRef(db, shareId, uid));
    }
  });

export async function cleanupSharedBoardItems(
  db: admin.firestore.Firestore,
  shareId: string,
  before: ShareData,
  after: ShareData
): Promise<number> {
  const plan = orphanedCopies(before, after);
  const items = db
    .collection('shared_boards')
    .doc(shareId)
    .collection(SHARED_BOARD_ITEMS);
  const now = (await db.collection('shared_boards').doc(shareId).get()).data();
  if (plan.all && now) {
    await deletePicksOfNonMembers(db, shareId, memberUids(before));
    const keep = memberUids(now);
    const snap = await items.get();
    const gone = snap.docs.filter(
      (d) => !keep.has(String(d.get('ownerUid'))) || !isThisInstanceCopy(d, now)
    );
    await Promise.all(gone.map((d) => d.ref.delete()));
    return gone.length;
  }
  if (plan.all) {
    await picksDocs(db, shareId, [...memberUids(before)]);
    let removed = 0;
    const writer = db.bulkWriter();
    writer.onWriteResult(() => {
      removed++;
    });
    await db.recursiveDelete(items, writer);
    return removed;
  }
  if (!now) return 0;
  const back = new Set(participantUids(now));
  let removed = 0;
  const left = plan.ownerUids.filter((u) => !back.has(u));
  await picksDocs(db, shareId, left);
  for (const uid of left) {
    const snap = await items.where('ownerUid', '==', uid).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
    removed += snap.size;
  }
  return removed;
}

export const sharedBoardItemsCleanup = onDocumentWritten(
  {
    document: 'shared_boards/{shareId}',
    maxInstances: 10,
    retry: true,
    timeoutSeconds: 300,
  },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    const plan = orphanedCopies(before, after);
    if (!plan.all && plan.ownerUids.length === 0) return;
    const { shareId } = event.params;
    const db = admin.firestore();
    const [cleanup, drawings] = await Promise.allSettled([
      cleanupSharedBoardItems(db, shareId, before, after),
      keepMemberDrawings(db, shareId, before, after),
    ]);
    const removed = cleanup.status === 'fulfilled' ? cleanup.value : 0;
    const copied = drawings.status === 'fulfilled' ? drawings.value : 0;
    if (removed > 0 || copied > 0) {
      logger.info('[sharedBoardItemsCleanup] tidied a share', {
        shareId,
        removed,
        copiedDrawings: copied,
        ended: plan.all,
      });
    }
    if (cleanup.status === 'rejected') throw cleanup.reason;
    if (drawings.status === 'rejected') throw drawings.reason;
  }
);
