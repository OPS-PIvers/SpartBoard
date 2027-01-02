import * as logger from 'firebase-functions/logger';
import type * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';
import { isDocumentId } from './utils/ids';

type Data = Record<string, unknown>;
type Db = admin.firestore.Firestore;
type BoardDoc = admin.firestore.QueryDocumentSnapshot;

const COPY_PAGE = 50;
const ALREADY_EXISTS = 6;

interface HostCanvas {
  hostUid: string;
  hostBoardId: string;
}

const mapOf = (v: unknown): Data =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : {};

const listOf = (v: unknown): Data[] => (Array.isArray(v) ? v.map(mapOf) : []);

const participantOf = (share: Data | undefined, uid: string): Data | null => {
  const participants = mapOf(share?.participants);
  return Object.prototype.hasOwnProperty.call(participants, uid)
    ? mapOf(participants[uid])
    : null;
};

function hostCanvasOf(share: Data | undefined): HostCanvas | null {
  const hostUid = share?.originalAuthor;
  const hostBoardId = share?.hostDashboardId;
  return share?.intendedMode === 'synced' &&
    isDocumentId(hostUid) &&
    isDocumentId(hostBoardId)
    ? { hostUid, hostBoardId }
    : null;
}

export function endedCollaborators(
  before: Data | undefined,
  after: Data | undefined
): string[] {
  if (!hostCanvasOf(before)) return [];
  return Object.keys(mapOf(before?.participants)).filter(
    (uid) =>
      isDocumentId(uid) &&
      participantOf(before, uid)?.role === 'collaborator' &&
      !participantOf(after, uid)
  );
}

function stillOnCanvas(
  share: Data | undefined,
  uid: string,
  canvas: HostCanvas
): boolean {
  const current = hostCanvasOf(share);
  return (
    !!participantOf(share, uid) &&
    current?.hostUid === canvas.hostUid &&
    current.hostBoardId === canvas.hostBoardId
  );
}

async function memberBoards(
  db: Db,
  uid: string,
  shareId: string
): Promise<BoardDoc[]> {
  const boards = db.collection(`users/${uid}/dashboards`);
  const linked = await boards.where('linkedShareId', '==', shareId).get();
  const joined = linked.docs.filter(
    (d) => d.get('linkedShareRole') === 'collaborator'
  );
  if (joined.length > 0) return joined;
  const folderBoardId = `linked-${shareId}`;
  const detached = await boards
    .where('__name__', '>=', folderBoardId)
    .where('__name__', '<', `${folderBoardId}.`)
    .get();
  const createdAt = (d: BoardDoc) => Number(d.get('createdAt')) || 0;
  return detached.docs
    .filter(
      (d) =>
        (d.id === folderBoardId || d.id.startsWith(`${folderBoardId}-`)) &&
        !d.get('linkedShareId')
    )
    .sort((a, b) => createdAt(b) - createdAt(a))
    .slice(0, 1);
}

async function createIfMissing(
  ref: admin.firestore.DocumentReference,
  data: Data
): Promise<boolean> {
  try {
    await ref.create(data);
    return true;
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === ALREADY_EXISTS) {
      return false;
    }
    throw err;
  }
}

async function copyPage(
  db: Db,
  uid: string,
  from: string,
  to: string
): Promise<number> {
  const drawn = db
    .collection(from)
    .where('authorUid', '==', uid)
    .orderBy('__name__')
    .limit(COPY_PAGE);
  let copied = 0;
  let last: BoardDoc | undefined;
  for (;;) {
    const { docs } = await (last ? drawn.startAfter(last) : drawn).get();
    const created = await Promise.all(
      docs.map((d) => {
        const object: Data = { ...d.data(), id: d.id };
        delete object.authorUid;
        return createIfMissing(db.doc(`${to}/${d.id}`), object);
      })
    );
    copied += created.filter(Boolean).length;
    if (docs.length < COPY_PAGE) return copied;
    last = docs[docs.length - 1];
  }
}

async function copyToBoard(
  db: Db,
  uid: string,
  canvas: HostCanvas,
  board: BoardDoc
): Promise<number> {
  let copied = 0;
  for (const widget of listOf(board.get('widgets'))) {
    if (widget.type !== 'drawing' || !isDocumentId(widget.id)) continue;
    for (const page of listOf(mapOf(widget.config).pages)) {
      if (!isDocumentId(page.id)) continue;
      const objects = `drawings/${widget.id}/pages/${page.id}/objects`;
      copied += await copyPage(
        db,
        uid,
        `users/${canvas.hostUid}/dashboards/${canvas.hostBoardId}/${objects}`,
        `users/${uid}/dashboards/${board.id}/${objects}`
      );
    }
  }
  return copied;
}

export async function keepMemberDrawings(
  db: Db,
  shareId: string,
  before: Data | undefined,
  after: Data | undefined
): Promise<number> {
  const canvas = hostCanvasOf(before);
  const uids = endedCollaborators(before, after);
  if (!canvas || uids.length === 0) return 0;
  const now = (await db.doc(`shared_boards/${shareId}`).get()).data();
  let copied = 0;
  let failed = 0;
  for (const uid of uids) {
    if (stillOnCanvas(now, uid, canvas)) continue;
    try {
      for (const board of await memberBoards(db, uid, shareId)) {
        copied += await copyToBoard(db, uid, canvas, board);
      }
    } catch (err) {
      failed++;
      logger.error('[keepMemberDrawings] copy failed', {
        shareId,
        uid,
        err: safeErr(err),
      });
    }
  }
  if (failed > 0) {
    throw new Error(`Drawings not copied for ${failed} collaborator(s)`);
  }
  return copied;
}
