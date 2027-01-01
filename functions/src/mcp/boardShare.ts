import type * as admin from '../firebaseAdmin';
import { ToolError, type ToolContext } from './activity';
import { boardWidgets } from './boardStore';
import { piiKeys } from '../widgetPii';
import { connectionsOf, withOwnRuns } from './boardConnections';
import { isRecord, finiteOrZero } from '../utils/guards';

type Doc = Record<string, unknown>;
type Snapshot = admin.firestore.DocumentSnapshot;
type WriteBatch = admin.firestore.WriteBatch;

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export { PII_WIDGET_FIELDS, piiKeys } from '../widgetPii';

const isLegacyHiddenWordKey = (key: unknown): boolean =>
  typeof key === 'string' && key.includes('#') && !key.includes(':');

export function scrubWidgetsPII(widgets: Doc[]): Doc[] {
  return widgets.map((widget) => {
    const config: Doc = isRecord(widget.config) ? { ...widget.config } : {};
    const keys = piiKeys(str(widget.type), config);
    for (const key of keys) delete config[key];
    if (keys.includes('teams')) config.teams = [];
    if (Array.isArray(config.hiddenResponses))
      config.hiddenResponses = config.hiddenResponses.filter(
        (key: unknown) => !isLegacyHiddenWordKey(key)
      );
    return { ...widget, config };
  });
}

export function sharedWidgets(widgets: Doc[]): Doc[] {
  return scrubWidgetsPII(widgets.filter((w) => w.transient !== true)).map(
    (widget) => {
      const out: Doc = { ...widget };
      delete out.lastUse;
      return out;
    }
  );
}

export const SHARED_BOARD_FIELDS = [
  'settings',
  'globalStyle',
  'annotationOverlay',
] as const;

const LIVE_MODES = new Set(['synced', 'view-only']);

export interface LiveShare {
  ref: admin.firestore.DocumentReference;
  snap: Snapshot;
  data: Doc;
}

export interface LinkedEntry {
  ref: admin.firestore.DocumentReference;
  snap: Snapshot;
  boards: Doc[];
}

export interface ShareState {
  share: LiveShare | null;
  link: LinkedEntry | null;
}

const NOT_OWNER =
  'Another teacher owns this board and shares it with this teacher, so Claude cannot change it. Make changes in Spartboard.';

async function shareStillLive(
  ctx: ToolContext,
  board: Doc,
  boardCreatedMs: number | undefined
): Promise<boolean> {
  const snap = await ctx.db
    .doc(`shared_boards/${str(board.linkedShareId)}`)
    .get();
  if (!snap.exists) return false;
  const host = str(board.linkedShareHostUid);
  if (host) return str(snap.get('originalAuthor')) === host;
  const shareCreatedMs = snap.createTime?.toMillis();
  if (shareCreatedMs === undefined || boardCreatedMs === undefined) return true;
  return shareCreatedMs <= boardCreatedMs;
}

async function readLiveShare(
  ctx: ToolContext,
  shareId: string
): Promise<LiveShare | null> {
  const ref = ctx.db.doc(`shared_boards/${shareId}`);
  const snap = await ref.get();
  const data = snap.data();
  if (!snap.exists || !isRecord(data)) return null;
  if (str(data.originalAuthor) !== ctx.uid) return null;
  const mode = str(data.intendedMode);
  if (mode && !LIVE_MODES.has(mode)) return null;
  return { ref, snap, data };
}

const MAX_COLLECTION_DEPTH = 20;

async function linkedCollectionIdOf(
  ctx: ToolContext,
  collectionId: string
): Promise<string | null> {
  const seen = new Set<string>();
  let id = collectionId;
  while (id && !seen.has(id) && seen.size < MAX_COLLECTION_DEPTH) {
    seen.add(id);
    const snap = await ctx.db.doc(`users/${ctx.uid}/collections/${id}`).get();
    const data = snap.data();
    if (!snap.exists || !isRecord(data)) return null;
    if (str(data.linkedCollectionId) && data.linkedCollectionEnded !== true)
      return str(data.linkedCollectionId);
    id = str(data.parentCollectionId);
  }
  return null;
}

const canEditLink = (link: Doc, uid: string): boolean => {
  if (link.ended === true) return false;
  if (str(link.hostUid) === uid) return true;
  const participants = isRecord(link.participants) ? link.participants : {};
  const me = participants[uid];
  return (
    str(link.mode) === 'synced' &&
    isRecord(me) &&
    str(me.role) === 'collaborator'
  );
};

async function readLinkedEntry(
  ctx: ToolContext,
  collectionId: string,
  shareId: string
): Promise<LinkedEntry | null> {
  const linkId = await linkedCollectionIdOf(ctx, collectionId);
  if (!linkId || linkId.includes('/')) return null;
  const ref = ctx.db.doc(`linked_collections/${linkId}`);
  const snap = await ref.get();
  const data = snap.data();
  if (!snap.exists || !isRecord(data) || !canEditLink(data, ctx.uid))
    return null;
  const boards = Array.isArray(data.boards) ? data.boards.filter(isRecord) : [];
  if (!boards.some((b) => str(b.shareId) === shareId)) return null;
  return { ref, snap, boards };
}

export async function shareStateOf(
  ctx: ToolContext,
  board: Doc,
  boardCreatedMs?: number
): Promise<ShareState> {
  const shareId = str(board.linkedShareId);
  if (!shareId) return { share: null, link: null };
  const role = str(board.linkedShareRole);
  if (role !== 'owner') {
    if (
      role === 'viewer' ||
      board.linkedShareEnded !== true ||
      (await shareStillLive(ctx, board, boardCreatedMs))
    )
      throw new ToolError(NOT_OWNER);
    return { share: null, link: null };
  }
  if (board.linkedShareEnded === true || shareId.includes('/'))
    return { share: null, link: null };
  const share = await readLiveShare(ctx, shareId);
  if (!share) return { share: null, link: null };
  const collectionId = str(board.collectionId);
  const link = collectionId
    ? await readLinkedEntry(ctx, collectionId, shareId)
    : null;
  return { share, link };
}

export function withShareContent(board: Doc, share: LiveShare | null): Doc {
  if (!share || !Array.isArray(share.data.widgets)) return board;
  const own = new Map(boardWidgets(board).map((w) => [str(w.id), w]));
  const widgets = boardWidgets(share.data).map((shared) => {
    const mine = own.get(str(shared.id));
    if (!mine) return shared;
    const out: Doc = { ...shared };
    const version = Math.max(
      finiteOrZero(shared.version),
      finiteOrZero(mine.version)
    );
    if (version > 0) out.version = version;
    if (mine.lastUse !== undefined) out.lastUse = mine.lastUse;
    const mineConfig = isRecord(mine.config) ? mine.config : {};
    const config: Doc = isRecord(shared.config) ? { ...shared.config } : {};
    for (const key of piiKeys(str(mine.type), mineConfig))
      if (key in mineConfig) config[key] = mineConfig[key];
    out.config = config;
    return out;
  });
  const updatedAt = Math.max(
    finiteOrZero(board.updatedAt),
    finiteOrZero(share.data.updatedAt)
  );
  const connections = Array.isArray(share.data.shareConnections)
    ? share.data.shareConnections
    : share.data.connections;
  const coEdited: Doc = {};
  for (const key of SHARED_BOARD_FIELDS)
    if (share.data[key] !== undefined) coEdited[key] = share.data[key];
  return {
    ...board,
    ...coEdited,
    ...(Array.isArray(connections)
      ? {
          connections: withOwnRuns(
            connectionsOf({ connections }),
            connectionsOf(board)
          ),
        }
      : {}),
    widgets,
    ...(str(share.data.background)
      ? { background: str(share.data.background) }
      : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export async function liveBoardView<T extends Doc>(
  ctx: ToolContext,
  board: T
): Promise<T> {
  const shareId = str(board.linkedShareId);
  if (
    !shareId ||
    shareId.includes('/') ||
    str(board.linkedShareRole) !== 'owner' ||
    board.linkedShareEnded === true
  )
    return board;
  return withShareContent(board, await readLiveShare(ctx, shareId)) as T;
}

export function mirrorToShare(
  ctx: ToolContext,
  batch: WriteBatch,
  state: ShareState,
  board: {
    name: string;
    background: string;
    widgets: Doc[];
    connections?: Doc[];
  },
  now: number
): void {
  if (!state.share) return;
  batch.update(
    state.share.ref,
    {
      name: board.name,
      ...(board.background ? { background: board.background } : {}),
      ...(board.connections
        ? {
            connections: board.connections,
            shareConnections: board.connections,
          }
        : {}),
      widgets: sharedWidgets(board.widgets),
      updatedAt: now,
      updatedBy: ctx.uid,
    },
    { lastUpdateTime: state.share.snap.updateTime }
  );
  const link = state.link;
  if (!link) return;
  const shareId = state.share.ref.id;
  if (
    !link.boards.some(
      (b) => str(b.shareId) === shareId && str(b.name) !== board.name
    )
  )
    return;
  batch.update(
    link.ref,
    {
      boards: link.boards.map((b) =>
        str(b.shareId) === shareId ? { ...b, name: board.name } : b
      ),
      updatedAt: now,
      updatedBy: ctx.uid,
    },
    { lastUpdateTime: link.snap.updateTime }
  );
}
