// Removes a board share's read-only item copies and its members' item picks when the share ends, and a member's when they leave it.
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';

export const SHARED_BOARD_ITEMS = 'items';

type ShareData = Record<string, unknown> | undefined;

function participantUids(data: ShareData): string[] {
  const p = data?.participants;
  return p && typeof p === 'object' && !Array.isArray(p) ? Object.keys(p) : [];
}

/** What a share write leaves orphaned: every copy (share ended) or the copies of members who left. */
export function orphanedCopies(
  before: ShareData,
  after: ShareData
): { all: true } | { all: false; ownerUids: string[] } {
  if (!after) return { all: true };
  if (!before) return { all: false, ownerUids: [] };
  const stay = new Set(participantUids(after));
  const author = after.originalAuthor;
  if (typeof author === 'string') stay.add(author);
  return {
    all: false,
    ownerUids: participantUids(before).filter((uid) => !stay.has(uid)),
  };
}

/** Mirrors the rules' sbItemNonceOk: the share's nonce, or a previous-release tab's no-nonce copy written since. */
function isThisInstanceCopy(
  copy: admin.firestore.QueryDocumentSnapshot,
  share: Record<string, unknown>
): boolean {
  const nonce: unknown = copy.get('shareNonce');
  if (nonce !== undefined) return nonce === (share.createdNonce ?? null);
  if (share.createdNonce === undefined) return true;
  const at: unknown = copy.get('publishedAt');
  const sharedAt = typeof share.sharedAt === 'number' ? share.sharedAt : 0;
  return typeof at === 'number' && at >= sharedAt;
}

const picksDocs = (
  db: admin.firestore.Firestore,
  shareId: string,
  uids: string[]
) =>
  Promise.all(
    uids.map((uid) =>
      db.doc(`users/${uid}/board_item_picks/${shareId}`).delete()
    )
  );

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
    // Re-created at the same id: keep only the new instance's copies owned by its members.
    const keep = new Set(participantUids(now));
    if (typeof now.originalAuthor === 'string') keep.add(now.originalAuthor);
    const snap = await items.get();
    const gone = snap.docs.filter(
      (d) => !keep.has(String(d.get('ownerUid'))) || !isThisInstanceCopy(d, now)
    );
    await Promise.all(gone.map((d) => d.ref.delete()));
    return gone.length;
  }
  if (plan.all) {
    // Only the host and members can have a picks doc.
    const author = before?.originalAuthor;
    await picksDocs(db, shareId, [
      ...new Set([
        ...participantUids(before),
        ...(typeof author === 'string' ? [author] : []),
      ]),
    ]);
    let removed = 0;
    const writer = db.bulkWriter();
    writer.onWriteResult(() => {
      removed++;
    });
    await db.recursiveDelete(items, writer);
    return removed;
  }
  // A member who rejoined before this ran keeps the copies they publish again.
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
  { document: 'shared_boards/{shareId}', maxInstances: 10, retry: true },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    const plan = orphanedCopies(before, after);
    if (!plan.all && plan.ownerUids.length === 0) return;
    const { shareId } = event.params;
    const removed = await cleanupSharedBoardItems(
      admin.firestore(),
      shareId,
      before,
      after
    );
    if (removed > 0) {
      logger.info('[sharedBoardItemsCleanup] removed copies', {
        shareId,
        removed,
        ended: plan.all,
      });
    }
  }
);
