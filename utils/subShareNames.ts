import {
  extractDashboardPII,
  type DashboardPiiSupplement,
  type WidgetConfigOverlay,
} from '@/utils/dashboardPII';
import {
  resolveSubShareDriveGrants,
  type RosterGrantingDrive,
} from '@/utils/subShareDriveGrants';
import { logError } from '@/utils/logError';
import {
  assertNextUpQueueFile,
  type NextUpBoardRef,
  nextUpSessionId,
} from '@/components/widgets/NextUp/nextUpDriveFile';
import type {
  ActivityWallConfig,
  ActivityWallSubmission,
  Dashboard,
  NextUpConfig,
  NextUpQueueItem,
  SubstituteShareDriveGrant,
  WidgetData,
} from '@/types';

export const SUB_SHARE_NAMES_FOLDER = 'Data/SubShares';

export function subShareNamesFileName(shareId: string): string {
  return `${shareId}-names.json`;
}

export interface SubShareNamesFile {
  version: 1;
  boards: Record<string, DashboardPiiSupplement | WidgetConfigOverlay>;
}

const QUEUE_OVERLAY_KEY = 'subShareQueue';

export function extractSubShareNames(boards: Dashboard[]): SubShareNamesFile {
  const byBoard: Record<string, DashboardPiiSupplement> = {};
  for (const board of boards) {
    const supplement = extractDashboardPII(board);
    if (Object.keys(supplement).length > 0) byBoard[board.id] = supplement;
  }
  return { version: 1, boards: byBoard };
}

function liveNextUpWidgets(board: Dashboard): WidgetData[] {
  return (board.widgets ?? []).filter((widget) => {
    if (widget.type !== 'nextUp') return false;
    const config = widget.config as NextUpConfig | undefined;
    return Boolean(config?.isActive && config.activeDriveFileId);
  });
}

export async function withSubShareQueues(
  names: SubShareNamesFile,
  boards: Dashboard[],
  readQueue:
    | ((
        fileId: string,
        widgetId: string,
        board: NextUpBoardRef
      ) => Promise<unknown>)
    | undefined
): Promise<{ names: SubShareNamesFile; unreadable: string[] }> {
  const unreadable = new Set<string>();
  const withQueues: SubShareNamesFile = {
    version: 1,
    boards: { ...names.boards },
  };
  const reads = boards.flatMap((board) =>
    liveNextUpWidgets(board).map(async (widget) => {
      const config = widget.config as NextUpConfig;
      const label = config.sessionName
        ? `Next Up "${config.sessionName}" on ${board.name}`
        : `Next Up on ${board.name}`;
      if (!readQueue) return { board, widget, label, queue: null };
      try {
        const queue = parseNextUpQueue(
          await readQueue(config.activeDriveFileId as string, widget.id, board)
        );
        return { board, widget, label, queue };
      } catch (err) {
        logError('withSubShareQueues', err, { widgetId: widget.id });
        return { board, widget, label, queue: null };
      }
    })
  );
  for (const read of await Promise.all(reads)) {
    if (!read.queue) {
      unreadable.add(read.label);
      continue;
    }
    withQueues.boards[read.board.id] = {
      ...withQueues.boards[read.board.id],
      [read.widget.id]: { [QUEUE_OVERLAY_KEY]: read.queue },
    };
  }
  return { names: withQueues, unreadable: [...unreadable] };
}

const WALL_POSTS_OVERLAY_KEY = 'subSharePosts';

function openWallWidgets(board: Dashboard): WidgetData[] {
  return (board.widgets ?? []).filter((widget) => {
    if (widget.type !== 'activity-wall') return false;
    const config = widget.config as ActivityWallConfig | undefined;
    return Boolean(config?.activeActivityId);
  });
}

export async function withSubShareWallPosts(
  names: SubShareNamesFile,
  boards: Dashboard[],
  readPosts: ((activityId: string) => Promise<unknown>) | undefined
): Promise<{ names: SubShareNamesFile; unreadable: string[] }> {
  const unreadable = new Set<string>();
  const withPosts: SubShareNamesFile = {
    version: 1,
    boards: { ...names.boards },
  };
  const reads = boards.flatMap((board) =>
    openWallWidgets(board).map(async (widget) => {
      const config = widget.config as ActivityWallConfig;
      const label = `Activity Wall on ${board.name}`;
      if (!readPosts) return { board, widget, label, posts: null };
      try {
        const posts = parseWallPosts(
          await readPosts(config.activeActivityId as string)
        );
        return { board, widget, label, posts };
      } catch (err) {
        logError('withSubShareWallPosts', err, { widgetId: widget.id });
        return { board, widget, label, posts: null };
      }
    })
  );
  for (const read of await Promise.all(reads)) {
    if (!read.posts) {
      unreadable.add(read.label);
      continue;
    }
    if (read.posts.length === 0) continue;
    withPosts.boards[read.board.id] = {
      ...withPosts.boards[read.board.id],
      [read.widget.id]: { [WALL_POSTS_OVERLAY_KEY]: read.posts },
    };
  }
  return { names: withPosts, unreadable: [...unreadable] };
}

function parseWallPosts(body: unknown): ActivityWallSubmission[] {
  if (!Array.isArray(body)) throw new Error('wall posts are not a list');
  const posts: ActivityWallSubmission[] = [];
  for (const raw of body as ActivityWallSubmission[]) {
    if (typeof raw !== 'object' || raw === null) continue;
    if (raw.status !== 'approved') continue;
    posts.push({
      id: raw.id,
      content: raw.content,
      submittedAt: raw.submittedAt,
      status: 'approved',
      ...(raw.participantLabel
        ? { participantLabel: raw.participantLabel }
        : {}),
      ...(raw.type ? { type: raw.type } : {}),
      ...(raw.title ? { title: raw.title } : {}),
      ...(raw.storagePath ? { storagePath: raw.storagePath } : {}),
      ...(raw.driveUrl ? { driveUrl: raw.driveUrl } : {}),
      ...(raw.drivePermission ? { drivePermission: raw.drivePermission } : {}),
      ...(raw.archiveStatus ? { archiveStatus: raw.archiveStatus } : {}),
      ...(raw.sectionId ? { sectionId: raw.sectionId } : {}),
      ...(raw.cellKey ? { cellKey: raw.cellKey } : {}),
      ...(typeof raw.order === 'number' ? { order: raw.order } : {}),
      ...(raw.label ? { label: raw.label } : {}),
      ...(typeof raw.lat === 'number' ? { lat: raw.lat } : {}),
      ...(typeof raw.lng === 'number' ? { lng: raw.lng } : {}),
      ...(raw.pinned ? { pinned: raw.pinned } : {}),
      ...(raw.linkPreview ? { linkPreview: raw.linkPreview } : {}),
      ...(raw.fileName ? { fileName: raw.fileName } : {}),
      ...(raw.mimeType ? { mimeType: raw.mimeType } : {}),
      ...(typeof raw.sizeBytes === 'number'
        ? { sizeBytes: raw.sizeBytes }
        : {}),
      ...(raw.authorRole ? { authorRole: raw.authorRole } : {}),
    });
  }
  return posts;
}

function parseNextUpQueue(body: unknown): NextUpQueueItem[] {
  if (!Array.isArray(body)) throw new Error('queue file is not a list');
  return body
    .filter(
      (item): item is NextUpQueueItem =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as NextUpQueueItem).name === 'string'
    )
    .map(({ id, name, status, joinedAt }) => ({ id, name, status, joinedAt }));
}

export function subShareNamesIsEmpty(file: SubShareNamesFile): boolean {
  return Object.keys(file.boards).length === 0;
}

export function parseSubShareNames(body: unknown): SubShareNamesFile {
  const empty: SubShareNamesFile = { version: 1, boards: {} };
  if (typeof body !== 'object' || body === null) return empty;
  const boards = (body as { boards?: unknown }).boards;
  if (typeof boards !== 'object' || boards === null) return empty;
  const parsed: Record<string, DashboardPiiSupplement> = {};
  for (const [boardId, supplement] of Object.entries(
    boards as Record<string, unknown>
  )) {
    if (typeof supplement === 'object' && supplement !== null) {
      parsed[boardId] = supplement as DashboardPiiSupplement;
    }
  }
  return { version: 1, boards: parsed };
}

export interface SubShareNamesWrite {
  driveFileId: string;
  driveGrants: SubstituteShareDriveGrant[];
  failedEmails: string[];
}

export interface NamesFileDrive extends RosterGrantingDrive {
  uploadFile: (
    content: Blob,
    name: string,
    folderPath: string
  ) => Promise<{ id: string }>;
  updateFileContent: (fileId: string, content: Blob) => Promise<void>;
}

export async function writeSubShareNamesFile({
  drive,
  shareId,
  names,
  emails,
  existingFileId,
}: {
  drive: NamesFileDrive | null | undefined;
  shareId: string;
  names: SubShareNamesFile;
  emails: string[];
  existingFileId?: string;
}): Promise<SubShareNamesWrite | null> {
  if (!drive) return null;
  const blob = new Blob([JSON.stringify(names)], {
    type: 'application/json',
  });
  let driveFileId = existingFileId;
  try {
    if (driveFileId) {
      await drive.updateFileContent(driveFileId, blob);
    } else {
      const file = await drive.uploadFile(
        blob,
        subShareNamesFileName(shareId),
        SUB_SHARE_NAMES_FOLDER
      );
      driveFileId = file.id;
    }
  } catch (err) {
    logError('writeSubShareNamesFile', err, { shareId });
    return null;
  }
  const { driveGrants, failedPairs } = await resolveSubShareDriveGrants({
    driveService: drive,
    fileIds: [driveFileId],
    emails,
    scope: 'writeSubShareNamesFile',
  });
  return {
    driveFileId,
    driveGrants,
    failedEmails: failedPairs.map((p) => p.email),
  };
}

export type SubShareNamesWriter = (
  shareId: string,
  names: SubShareNamesFile,
  existingFileId?: string
) => Promise<SubShareNamesWrite | null>;

export function driveQueueReader(
  drive:
    | {
        downloadFile: (fileId: string) => Promise<Blob>;
        isInAppFolder: (
          fileId: string,
          folderPaths: readonly string[]
        ) => Promise<boolean>;
      }
    | null
    | undefined,
  teacherUid?: string
):
  | ((
      fileId: string,
      widgetId: string,
      board: NextUpBoardRef
    ) => Promise<unknown>)
  | undefined {
  if (!drive || !teacherUid) return undefined;
  return async (fileId, widgetId, board) => {
    await assertNextUpQueueFile(
      drive,
      fileId,
      nextUpSessionId(teacherUid, widgetId),
      board
    );
    const blob = await drive.downloadFile(fileId);
    return JSON.parse(await blob.text()) as unknown;
  };
}

export interface SubShareNamesServices {
  write: SubShareNamesWriter;
  readQueue?: (
    fileId: string,
    widgetId: string,
    board: NextUpBoardRef
  ) => Promise<unknown>;
  readWallPosts?: (activityId: string) => Promise<unknown>;
  onIncomplete?: (labels: string[]) => void;
}
