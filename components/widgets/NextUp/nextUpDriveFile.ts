import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import type { Dashboard, NextUpSession } from '@/types';

export const NEXTUP_FOLDER_NAME = 'NextUp';

type FolderCheck = Pick<GoogleDriveService, 'isInAppFolder'>;

let verdictsByDrive = new WeakMap<FolderCheck, Map<string, Promise<boolean>>>();

export const nextUpSessionId = (uid: string, widgetId: string): string =>
  `${uid}_${widgetId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

export type NextUpBoardRef = Pick<Dashboard, 'id'> &
  Partial<Pick<Dashboard, 'createdAt' | 'linkedShareId' | 'linkedShareRole'>>;

function recordBindsBoard(
  data: Partial<NextUpSession> | undefined,
  board: NextUpBoardRef
): boolean {
  if (!data) return false;
  if (typeof data.boardId === 'string') return data.boardId === board.id;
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

export async function isNextUpSessionOnBoard(
  sessionId: string,
  board: NextUpBoardRef
): Promise<boolean> {
  return recordBindsBoard(await readSession(sessionId), board);
}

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

export async function assertNextUpQueueFile(
  drive: FolderCheck,
  fileId: string,
  sessionId: string,
  board: NextUpBoardRef
): Promise<void> {
  if (!(await isNextUpQueueFile(drive, fileId, sessionId, board)))
    throw new Error('Queue file is not bound to this Next Up session');
}

export const resetNextUpQueueFileCache = (): void => {
  verdictsByDrive = new WeakMap();
};
