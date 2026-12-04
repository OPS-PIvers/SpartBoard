import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import type { Dashboard, NextUpSession } from '@/types';

export const NEXTUP_FOLDER_NAME = 'NextUp';

type FolderCheck = Pick<GoogleDriveService, 'isInAppFolder'>;

// One Drive lookup per queue file per signed-in Drive; a failed lookup is retried next time.
let verdictsByDrive = new WeakMap<FolderCheck, Map<string, Promise<boolean>>>();

/** `nextup_sessions` id for a teacher's widget: [teacherUid]_[widgetId], widget id sanitized. */
export const nextUpSessionId = (uid: string, widgetId: string): string =>
  `${uid}_${widgetId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

/** The board a Next Up widget sits on, as far as the session binding needs. */
export type NextUpBoardRef = Pick<Dashboard, 'id'> &
  Partial<Pick<Dashboard, 'createdAt' | 'linkedShareId' | 'linkedShareRole'>>;

/** True when the owner's session record binds the widget to this board; a copy of its ids on any other board fails. */
function recordBindsBoard(
  data: Partial<NextUpSession> | undefined,
  board: NextUpBoardRef
): boolean {
  if (!data) return false;
  if (typeof data.boardId === 'string') return data.boardId === board.id;
  // A record from before boards were bound: only the owner's own board that predates the session.
  const joinedShare =
    !!board.linkedShareId && board.linkedShareRole !== 'owner';
  return (
    !joinedShare &&
    (typeof board.createdAt !== 'number' ||
      board.createdAt <= (data.createdAt ?? 0))
  );
}

async function readSession(
  sessionId: string
): Promise<Partial<NextUpSession> | undefined> {
  const snap = await getDoc(doc(db, 'nextup_sessions', sessionId));
  return snap.exists() ? snap.data() : undefined;
}

/** True when the owner's session record binds this widget's session to this board, so its writes may touch the record. */
export async function isNextUpSessionOnBoard(
  sessionId: string,
  board: NextUpBoardRef
): Promise<boolean> {
  return recordBindsBoard(await readSession(sessionId), board);
}

/** True when the queue file is in the teacher's NextUp folder and this widget's own session record names it on this board. */
export function isNextUpQueueFile(
  drive: FolderCheck,
  fileId: string,
  sessionId: string,
  board: NextUpBoardRef
): Promise<boolean> {
  let verdicts = verdictsByDrive.get(drive);
  if (!verdicts) {
    verdicts = new Map();
    verdictsByDrive.set(drive, verdicts);
  }
  const key = `${sessionId}/${fileId}/${board.id}`;
  const cached = verdicts.get(key);
  if (cached) return cached;
  const check = readSession(sessionId).then(
    (data) =>
      data?.activeDriveFileId === fileId &&
      recordBindsBoard(data, board) &&
      drive.isInAppFolder(fileId, [NEXTUP_FOLDER_NAME])
  );
  verdicts.set(key, check);
  const forget = () => verdicts.delete(key);
  void check.then((owned) => {
    if (!owned) forget();
  }, forget);
  return check;
}

/** Throws unless the file is the queue file this teacher's session record binds to the widget on this board. */
export async function assertNextUpQueueFile(
  drive: FolderCheck,
  fileId: string,
  sessionId: string,
  board: NextUpBoardRef
): Promise<void> {
  if (!(await isNextUpQueueFile(drive, fileId, sessionId, board)))
    throw new Error('Queue file is not bound to this Next Up session');
}

// Test hook.
export const resetNextUpQueueFileCache = (): void => {
  verdictsByDrive = new WeakMap();
};
