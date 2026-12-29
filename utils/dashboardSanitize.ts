import type { Dashboard, WidgetConnection } from '@/types';
import { scrubDashboardPII } from '@/utils/dashboardPII';

export const stripConnectionRuns = (
  connections: WidgetConnection[]
): WidgetConnection[] =>
  connections.map((c) =>
    c.kind === 'sequence' && c.run ? { ...c, run: null } : c
  );

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

export const isValidConnection = (c: unknown): c is WidgetConnection => {
  if (!isObj(c) || typeof c.id !== 'string') return false;
  if (c.kind === 'follow')
    return typeof c.leaderId === 'string' && typeof c.followerId === 'string';
  if (c.kind !== 'sequence' || !Array.isArray(c.steps)) return false;
  return c.steps.every(
    (s) =>
      isObj(s) &&
      typeof s.id === 'string' &&
      Array.isArray(s.actions) &&
      s.actions.every(
        (a) =>
          isObj(a) &&
          typeof a.widgetId === 'string' &&
          typeof a.action === 'string'
      )
  );
};

export const importedConnections = (
  connections: unknown
): { connections?: WidgetConnection[] } => {
  const valid = Array.isArray(connections)
    ? connections.filter(isValidConnection)
    : [];
  return valid.length > 0 ? { connections: stripConnectionRuns(valid) } : {};
};

export const sanitizeBoardSnapshot = (board: Dashboard): Dashboard => {
  const {
    linkedShareId: _linkedShareId,
    linkedShareRole: _linkedShareRole,
    linkedShareHostName: _linkedShareHostName,
    linkedShareHostUid: _linkedShareHostUid,
    linkedShareHostDashboardId: _linkedShareHostDashboardId,
    linkedShareEnded: _linkedShareEnded,
    driveFileId: _driveFileId,
    thumbnailUrl: _thumbnailUrl,
    sharedGroups: _sharedGroups,
    annotationOverlay: _annotationOverlay,
    isDefault: _isDefault,
    isPinned: _isPinned,
    updatedAt: _updatedAt,
    collectionId: _collectionId,
    claudeEditedAt: _claudeEditedAt,
    claudeAction: _claudeAction,
    claudeUnseen: _claudeUnseen,
    triggerClaims: _triggerClaims,
    ...rest
  } = board;
  if (rest.connections) {
    rest.connections = stripConnectionRuns(rest.connections);
  }
  return rest;
};

export const sanitizeBoardForRecipient = (board: Dashboard): Dashboard =>
  scrubDashboardPII(sanitizeBoardSnapshot(board));

export const sanitizeBoardForSubShare = (board: Dashboard): Dashboard => {
  const cleaned = sanitizeBoardForRecipient(board);
  return {
    ...cleaned,
    ...(board.annotationOverlay !== undefined && {
      annotationOverlay: board.annotationOverlay,
    }),
    ...(board.sharedGroups !== undefined && {
      sharedGroups: board.sharedGroups,
    }),
  };
};

export const withoutDriveFileId = (board: Dashboard): Dashboard => {
  const { driveFileId: _driveFileId, ...rest } = board;
  return rest;
};

export const sharesDriveBackup = (
  board: Dashboard,
  boards: Dashboard[]
): boolean =>
  Boolean(board.driveFileId) &&
  boards.some(
    (other) => other.id !== board.id && other.driveFileId === board.driveFileId
  );

export const forDriveBackup = (
  board: Dashboard,
  boards: Dashboard[]
): Dashboard =>
  sharesDriveBackup(board, boards) ? withoutDriveFileId(board) : board;
