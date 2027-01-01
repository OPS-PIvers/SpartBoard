import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import i18n from '@/i18n';
import { logError } from '@/utils/logError';
import { closeWallsToBoard } from '@/utils/activityWallBoardAccess';
import {
  linkedBoardFromShare,
  safeName,
  sharedBoardBelongsToLink,
  uniqueLinkedBoards,
} from '@/utils/linkedCollectionImport';
import {
  isLinkedCollectionImporting,
  linkedCollectionImportsVersion,
  subscribeLinkedCollectionImports,
} from '@/utils/linkedCollectionImportLock';
import {
  boardBelongsToShare,
  canEditLinkedCollection,
  collectionTreeIds,
  isLinkMember,
  isLiveLinkedRoot,
  linkedRootOf,
  liveLinkedRoots,
  liveShareIdOf,
  planLocalSync,
  planRemoteSync,
  sectionKey,
  linkedSubtreeKeys,
  sectionReparents,
  sectionsAfterMove,
  sectionsAfterRemove,
  subtreeSectionKeys,
} from '@/utils/linkedCollectionSync';
import type { DeleteCollectionMode } from '@/hooks/useCollections';
import type { SharedBoardSnapshot } from '@/hooks/useFirestore';
import type { useLinkedCollection } from '@/hooks/useLinkedCollection';
import type { UseCollectionsResult } from '@/hooks/useCollections';
import type {
  Collection,
  Dashboard,
  DashboardShareRole,
  LinkedCollection,
  LinkedCollectionBoard,
  LinkedCollectionMode,
} from '@/types';

const BATCH = 10;
const MAX_IMPORT_ATTEMPTS = 3;

const isNotFound = (err: unknown): boolean =>
  (err as { code?: unknown } | null)?.code === 'not-found';

const isPermissionDenied = (err: unknown): boolean =>
  (err as { code?: unknown } | null)?.code === 'permission-denied';

export interface BoardLinkFields {
  linkedShareId: string;
  linkedShareRole: DashboardShareRole;
  linkedShareHostName?: string;
  linkedShareHostUid?: string;
  linkedShareEnded: false;
}

export interface LinkedCollectionSyncDeps {
  enabled: boolean;
  uid: string | null;
  displayName?: string;
  collections: Collection[];
  dashboards: Dashboard[];
  collectionsApi: Pick<
    UseCollectionsResult,
    | 'createCollection'
    | 'setCollectionMetadata'
    | 'setCollectionLink'
    | 'moveCollection'
    | 'deleteCollection'
  >;
  linkedCollectionApi: Pick<
    ReturnType<typeof useLinkedCollection>,
    | 'subscribeLinkedCollection'
    | 'editLinkedCollection'
    | 'updateLinkedCollection'
    | 'endLinkedCollection'
    | 'leaveLinkedCollection'
  >;
  loadSharedBoard: (shareId: string) => Promise<SharedBoardSnapshot | null>;
  joinSharedBoard: (
    shareId: string,
    role: 'collaborator' | 'viewer',
    displayName?: string
  ) => Promise<void>;
  leaveSharedBoard: (shareId: string) => Promise<void>;
  keepDrawings: (board: Dashboard) => Promise<void>;
  stopSharingBoard: (shareId: string) => Promise<void>;
  shareBoard: (
    board: Dashboard,
    mode: LinkedCollectionMode,
    linkId: string
  ) => Promise<string>;
  createBoard: (
    data: Dashboard,
    collectionId: string
  ) => Promise<string | undefined>;
  deleteBoard: (boardId: string) => Promise<void>;
  setBoardLink: (
    boardId: string,
    link: BoardLinkFields | null
  ) => Promise<void>;
  moveBoard: (boardId: string, collectionId: string) => Promise<void>;
  notify?: (message: string) => void;
  renameBoard: (boardId: string, name: string) => Promise<void>;
}

export type BoardDestination =
  { kind: 'delete' } | { kind: 'move'; collectionId: string | null };

interface RemovalTarget {
  board: Dashboard;
  shareId: string;
  linkId: string;
  change: { kind: 'remove' } | { kind: 'move'; sectionId?: string };
}

const boardsOfLink = (
  d: Pick<LinkedCollectionSyncDeps, 'collections' | 'dashboards'>,
  root: Collection,
  linkId: string,
  link: LinkedCollection | null | undefined
): Dashboard[] => {
  const tree = collectionTreeIds(root.id, d.collections);
  const listed = new Set((link?.boards ?? []).map((b) => b.shareId));
  return d.dashboards.filter(
    (b) =>
      !!b.linkedShareId &&
      tree.has(b.collectionId ?? '') &&
      (listed.has(b.linkedShareId) ||
        boardBelongsToShare(b, b.linkedShareId, linkId))
  );
};

interface LinkShare {
  shareId: string;
  mine: boolean;
}

const confirmLinkShares = async (
  d: Pick<LinkedCollectionSyncDeps, 'loadSharedBoard'>,
  linkId: string,
  uid: string,
  ids: Iterable<string>,
  created: ReadonlySet<string>,
  ownIds: ReadonlySet<string>,
  host = false,
  joinedIds: ReadonlySet<string> = new Set()
): Promise<LinkShare[]> => {
  const list = [...new Set(ids)].filter(Boolean);
  const found: LinkShare[] = [];
  for (let i = 0; i < list.length; i += BATCH) {
    const results = await Promise.allSettled(
      list
        .slice(i, i + BATCH)
        .map(async (shareId): Promise<LinkShare | null> => {
          if (created.has(shareId)) return { shareId, mine: true };
          const ownPrefix = shareId.startsWith(`${linkId}_`);
          let snap: SharedBoardSnapshot | null;
          try {
            snap = await d.loadSharedBoard(shareId);
          } catch (err) {
            if (host && ownPrefix) {
              return { shareId, mine: ownIds.has(shareId) };
            }
            if (!host && joinedIds.has(shareId))
              return { shareId, mine: false };
            throw err;
          }
          if (!snap) {
            return ownPrefix ? { shareId, mine: ownIds.has(shareId) } : null;
          }
          if (snap.linkedCollectionId !== linkId) return null;
          return { shareId, mine: snap.originalAuthor === uid };
        })
    );
    results.forEach((r) => {
      if (r.status === 'fulfilled') {
        if (r.value) found.push(r.value);
      } else {
        logError('useLinkedCollectionSync.confirmShare', r.reason, { linkId });
      }
    });
  }
  return found;
};

const closeWallsToShares = async (
  uid: string,
  linkId: string,
  shareIds: string[]
): Promise<void> => {
  for (const id of shareIds) {
    try {
      await closeWallsToBoard(uid, id, new Set());
    } catch (err) {
      logError('useLinkedCollectionSync.closeWalls', err, { linkId });
    }
  }
};

export const useLinkedCollectionSync = (deps: LinkedCollectionSyncDeps) => {
  const depsRef = useRef(deps);
  useLayoutEffect(() => {
    depsRef.current = deps;
  });

  const [links, setLinks] = useState<ReadonlyMap<string, LinkedCollection>>(
    () => new Map()
  );
  const linksRef = useRef(links);

  const queues = useRef(new Map<string, Promise<void>>());
  const scheduled = useRef(new Set<string>());
  const pendingAdds = useRef(new Set<string>());
  const handledImports = useRef(new Set<string>());
  const importFailures = useRef(new Map<string, number>());
  const sharedAs = useRef(new Map<string, string>());
  const pushedSections = useRef(new Set<string>());
  const createdSections = useRef(new Map<string, string>());
  const leaving = useRef(new Set<string>());
  const notOurs = useRef(new Set<string>());
  const deletedLocally = useRef(new Set<string>());
  const deletedBoards = useRef(new Set<string>());
  const closing = useRef(new Set<string>());
  const closedRoots = useRef(new Set<string>());
  const settlingCollections = useRef(new Set<string>());
  const seenNames = useRef(new Map<string, Map<string, string>>());
  const pendingRenames = useRef(
    new Map<string, { name: string; written: boolean }>()
  );

  const importsVersion = useSyncExternalStore(
    subscribeLinkedCollectionImports,
    linkedCollectionImportsVersion
  );

  const runQueued = useCallback(
    <T>(linkId: string, job: () => Promise<T>): Promise<T> => {
      const prev = queues.current.get(linkId) ?? Promise.resolve();
      const result = prev.then(job);
      queues.current.set(
        linkId,
        result.then(
          () => undefined,
          (err: unknown) => {
            logError('useLinkedCollectionSync', err, { linkId });
          }
        )
      );
      return result;
    },
    []
  );

  const enqueue = useCallback(
    (linkId: string, job: () => Promise<void>) => {
      runQueued(linkId, job).catch(() => undefined);
    },
    [runQueued]
  );

  const contextFor = useCallback((linkId: string) => {
    const d = depsRef.current;
    const link = linksRef.current.get(linkId);
    if (!d.enabled || !d.uid || !link) return null;
    if (isLinkedCollectionImporting(linkId) || closing.current.has(linkId)) {
      return null;
    }
    if (link.ended || !isLinkMember(link, d.uid)) return null;
    const root = d.collections.find(
      (c) => isLiveLinkedRoot(c) && c.linkedCollectionId === linkId
    );
    if (!root) return null;
    const tree = collectionTreeIds(root.id, d.collections);
    const keyToLocal = new Map<string, string>();
    for (const c of d.collections) {
      if (!tree.has(c.id) || c.id === root.id) continue;
      keyToLocal.set(sectionKey(c), c.id);
      createdSections.current.delete(sectionKey(c));
    }
    for (const [key, id] of createdSections.current) {
      if (!keyToLocal.has(key)) keyToLocal.set(key, id);
    }
    return { d, uid: d.uid, link, root, keyToLocal };
  }, []);

  const importMissing = useCallback(
    async (
      ctx: NonNullable<ReturnType<typeof contextFor>>,
      entries: LinkedCollectionBoard[]
    ) => {
      const { d, uid, link, root, keyToLocal } = ctx;
      const todo = entries.filter(
        (e) =>
          !handledImports.current.has(e.shareId) &&
          !pendingAdds.current.has(e.shareId) &&
          !deletedLocally.current.has(e.shareId)
      );
      if (todo.length === 0) return;
      todo.forEach((e) => handledImports.current.add(e.shareId));
      const role = link.mode === 'synced' ? 'collaborator' : 'viewer';
      let order = d.dashboards.reduce((m, b) => Math.max(m, b.order ?? 0), 0);
      const claimed = new Set<string>();
      for (let i = 0; i < todo.length; i += BATCH) {
        const batch = todo.slice(i, i + BATCH);
        const results = await Promise.allSettled(
          batch.map(async (entry) => {
            const snap = await d.loadSharedBoard(entry.shareId);
            if (!snap || !sharedBoardBelongsToLink(snap, link)) return;
            const current = depsRef.current.dashboards;
            if (current.some((b) => liveShareIdOf(b) === entry.shareId)) return;
            const takenIds = new Set([...current.map((b) => b.id), ...claimed]);
            order += 1;
            const data = linkedBoardFromShare(entry, snap, {
              uid,
              role,
              fallbackName: root.name,
              order,
              takenIds,
            });
            claimed.add(data.id);
            const collectionId =
              (entry.sectionId ? keyToLocal.get(entry.sectionId) : undefined) ??
              root.id;
            const boardId = await d.createBoard(data, collectionId);
            if (!boardId) return;
            if (data.linkedShareRole !== 'owner' && !snap.participants?.[uid]) {
              await d
                .joinSharedBoard(entry.shareId, role, d.displayName)
                .catch((err: unknown) =>
                  logError('useLinkedCollectionSync.joinBoard', err, {
                    shareId: entry.shareId,
                  })
                );
            }
          })
        );
        results.forEach((r, j) => {
          if (r.status !== 'rejected') return;
          const shareId = batch[j].shareId;
          const failures = (importFailures.current.get(shareId) ?? 0) + 1;
          importFailures.current.set(shareId, failures);
          logError('useLinkedCollectionSync.import', r.reason, { shareId });
          if (!isPermissionDenied(r.reason) && failures < MAX_IMPORT_ATTEMPTS) {
            handledImports.current.delete(shareId);
          }
        });
      }
    },
    []
  );

  const removeDropped = useCallback(
    async (
      ctx: NonNullable<ReturnType<typeof contextFor>>,
      candidates: Dashboard[]
    ) => {
      const { d, link } = ctx;
      for (const board of candidates) {
        const shareId = board.linkedShareId;
        if (
          !shareId ||
          pendingAdds.current.has(shareId) ||
          notOurs.current.has(shareId) ||
          leaving.current.has(board.id)
        ) {
          continue;
        }
        let snap: SharedBoardSnapshot | null;
        try {
          snap = await d.loadSharedBoard(shareId);
        } catch {
          notOurs.current.add(shareId);
          continue;
        }
        if (snap && snap.linkedCollectionId !== link.linkId) {
          notOurs.current.add(shareId);
          continue;
        }
        leaving.current.add(board.id);
        try {
          if (!snap && !boardBelongsToShare(board, shareId, link.linkId)) {
            await d.setBoardLink(board.id, null);
            leaving.current.delete(board.id);
            continue;
          }
          await d.deleteBoard(board.id);
          deletedLocally.current.add(shareId);
          if (snap && board.linkedShareRole === 'owner') {
            await d.stopSharingBoard(shareId);
          } else if (snap && snap.originalAuthor !== ctx.uid) {
            await d.leaveSharedBoard(shareId).catch((err: unknown) => {
              if (!isNotFound(err) && !isPermissionDenied(err)) {
                logError('useLinkedCollectionSync.leaveDropped', err, {
                  shareId,
                });
              }
            });
          }
          await closeWallsToShares(ctx.uid, link.linkId, [shareId]);
        } catch (err) {
          leaving.current.delete(board.id);
          logError('useLinkedCollectionSync.remove', err, { shareId });
        }
      }
    },
    []
  );

  const applyRemoteRef = useRef<
    ((linkId: string, fresh: boolean, retry?: boolean) => Promise<void>) | null
  >(null);
  const applyRemote = useCallback(
    async (linkId: string, fresh: boolean, retry = true): Promise<void> => {
      const ctx = contextFor(linkId);
      if (!ctx) return;
      const { d, link, root, keyToLocal } = ctx;
      for (const e of uniqueLinkedBoards(link.boards)) {
        pendingAdds.current.delete(e.shareId);
      }
      const plan = planRemoteSync({
        link,
        root,
        collections: d.collections,
        dashboards: d.dashboards,
      });
      if (plan.metadata) {
        await d.collectionsApi.setCollectionMetadata(root.id, plan.metadata);
      }
      for (const { collectionId, patch } of plan.updateSections) {
        await d.collectionsApi.setCollectionMetadata(collectionId, patch);
      }
      for (const section of plan.createSections) {
        if (keyToLocal.has(section.id)) continue;
        const parent =
          (section.parentId ? keyToLocal.get(section.parentId) : undefined) ??
          root.id;
        const id = await d.collectionsApi.createCollection(
          safeName(section.name, root.name),
          parent,
          {
            color: section.color,
            order: section.order,
            linkedSectionId: section.id,
          }
        );
        createdSections.current.set(section.id, id);
        keyToLocal.set(section.id, id);
      }
      let unsettled = false;
      const api = () => depsRef.current.collectionsApi;
      for (const { collectionId, parentId } of sectionReparents({
        link,
        rootId: root.id,
        keyToLocal,
        collections: depsRef.current.collections,
      })) {
        if (settlingCollections.current.has(collectionId)) continue;
        try {
          await api().moveCollection(collectionId, parentId);
        } catch (err) {
          unsettled = true;
          logError('useLinkedCollectionSync.reparent', err, { linkId });
        }
      }
      for (const move of plan.moves) {
        if (leaving.current.has(move.boardId)) continue;
        await d.moveBoard(move.boardId, move.collectionId);
      }
      const listedNames = new Map(link.boards.map((b) => [b.shareId, b.name]));
      for (const [boardId, pending] of pendingRenames.current) {
        const shareId = d.dashboards.find(
          (b) => b.id === boardId
        )?.linkedShareId;
        const shown = shareId && listedNames.get(shareId) === pending.name;
        if (shown || (pending.written && link.updatedBy !== ctx.uid)) {
          pendingRenames.current.delete(boardId);
        }
      }
      const editor = canEditLinkedCollection(link, ctx.uid);
      const lastSeen = seenNames.current.get(linkId);
      seenNames.current.set(linkId, listedNames);
      for (const { boardId, name } of plan.renames) {
        const shareId = d.dashboards.find(
          (b) => b.id === boardId
        )?.linkedShareId;
        if (
          !editor &&
          (!lastSeen || !shareId || lastSeen.get(shareId) === name)
        ) {
          continue;
        }
        if (
          leaving.current.has(boardId) ||
          pendingRenames.current.has(boardId)
        ) {
          continue;
        }
        try {
          await d.renameBoard(boardId, name);
        } catch (err) {
          logError('useLinkedCollectionSync.renameBoard', err, { linkId });
        }
      }
      await importMissing(ctx, plan.missingEntries);
      if (fresh) {
        await removeDropped(ctx, plan.removalCandidates);
        for (const section of plan.staleSections) {
          if (settlingCollections.current.has(section.id)) continue;
          if (!depsRef.current.collections.some((c) => c.id === section.id)) {
            continue;
          }
          settlingCollections.current.add(section.id);
          try {
            await api().deleteCollection(section.id, 'move-to-parent');
          } catch (err) {
            settlingCollections.current.delete(section.id);
            unsettled = true;
            logError('useLinkedCollectionSync.deleteSection', err, { linkId });
          }
        }
      }
      if (unsettled && retry) {
        setTimeout(() => {
          const again = applyRemoteRef.current;
          if (again) enqueue(linkId, () => again(linkId, fresh, false));
        }, 1000);
      }
    },
    [contextFor, importMissing, removeDropped, enqueue]
  );

  useLayoutEffect(() => {
    applyRemoteRef.current = applyRemote;
  });

  const reconcile = useCallback(
    async (linkId: string) => {
      scheduled.current.delete(linkId);
      const ctx = contextFor(linkId);
      if (!ctx) return;
      const { d, uid, link, root } = ctx;
      const remote = planRemoteSync({
        link,
        root,
        collections: d.collections,
        dashboards: d.dashboards,
      });
      await importMissing(ctx, remote.missingEntries);
      if (!canEditLinkedCollection(link, uid)) return;

      const local = planLocalSync({
        link,
        root,
        collections: d.collections,
        dashboards: d.dashboards,
      });
      const sections = local.newSections.filter(
        (s) => !pushedSections.current.has(s.id)
      );
      const boards = local.boardsToShare.filter(
        ({ board }) =>
          !sharedAs.current.has(board.id) && !leaving.current.has(board.id)
      );
      if (sections.length === 0 && boards.length === 0) return;
      sections.forEach((s) => pushedSections.current.add(s.id));

      const shared: {
        board: Dashboard;
        shareId: string;
        sectionId?: string;
      }[] = [];
      for (let i = 0; i < boards.length; i += BATCH) {
        const batch = boards.slice(i, i + BATCH);
        const results = await Promise.allSettled(
          batch.map(async ({ board, sectionId }) => {
            sharedAs.current.set(board.id, '');
            const shareId = await d.shareBoard(board, link.mode, link.linkId);
            sharedAs.current.set(board.id, shareId);
            pendingAdds.current.add(shareId);
            return { board, shareId, sectionId };
          })
        );
        for (const r of results) {
          if (r.status === 'fulfilled') shared.push(r.value);
          else logError('useLinkedCollectionSync.share', r.reason, { linkId });
        }
      }

      const undo = async () => {
        for (const s of shared) {
          pendingAdds.current.delete(s.shareId);
          await d.stopSharingBoard(s.shareId).catch(() => undefined);
        }
      };
      let listed: boolean;
      try {
        listed = await d.linkedCollectionApi.editLinkedCollection(
          link.linkId,
          uid,
          (current) => {
            if (!canEditLinkedCollection(current, uid)) return null;
            const have = new Set(current.boards.map((b) => b.shareId));
            const haveSections = new Set(
              (current.sections ?? []).map((s) => s.id)
            );
            const maxOrder = current.boards.reduce(
              (m, b) => Math.max(m, typeof b.order === 'number' ? b.order : 0),
              -1
            );
            const added = shared
              .filter((s) => !have.has(s.shareId))
              .map((s, i) => ({
                shareId: s.shareId,
                name: safeName(s.board.name, root.name),
                order: maxOrder + 1 + i,
                ...(s.sectionId ? { sectionId: s.sectionId } : {}),
              }));
            const newSections = sections.filter((s) => !haveSections.has(s.id));
            if (added.length === 0 && newSections.length === 0) return null;
            return {
              boards: [...current.boards, ...added],
              ...(newSections.length > 0 && {
                sections: [...(current.sections ?? []), ...newSections],
              }),
            };
          }
        );
      } catch (err) {
        logError('useLinkedCollectionSync.list', err, { linkId });
        sections.forEach((s) => pushedSections.current.delete(s.id));
        await undo();
        return;
      }
      if (!listed && shared.length > 0) {
        await undo();
        return;
      }
      const gone = shared.filter(
        (s) =>
          deletedBoards.current.has(s.board.id) ||
          !depsRef.current.dashboards.some((b) => b.id === s.board.id)
      );
      for (const s of shared) {
        if (gone.includes(s)) continue;
        await d.setBoardLink(s.board.id, {
          linkedShareId: s.shareId,
          linkedShareRole: 'owner',
          linkedShareHostName: d.displayName,
          linkedShareHostUid: uid,
          linkedShareEnded: false,
        });
      }
      if (gone.length > 0) {
        const goneIds = new Set(gone.map((s) => s.shareId));
        gone.forEach((s) => deletedLocally.current.add(s.shareId));
        await d.linkedCollectionApi
          .editLinkedCollection(link.linkId, uid, (current) =>
            canEditLinkedCollection(current, uid)
              ? {
                  boards: current.boards.filter((b) => !goneIds.has(b.shareId)),
                }
              : null
          )
          .catch((err: unknown) =>
            logError('useLinkedCollectionSync.unlistGone', err, { linkId })
          );
        for (const s of gone) {
          await d.stopSharingBoard(s.shareId).catch(() => undefined);
        }
      }
    },
    [contextFor, importMissing]
  );

  const runExclusive = useCallback(
    <T>(linkId: string, job: () => Promise<T>): Promise<T> => {
      const prev = queues.current.get(linkId) ?? Promise.resolve();
      const result = prev.then(job);
      queues.current.set(
        linkId,
        result.then(
          () => undefined,
          () => undefined
        )
      );
      return result;
    },
    []
  );

  const closeLocally = useCallback(
    async (
      root: Collection,
      linkId: string,
      link?: LinkedCollection | null
    ) => {
      const d = depsRef.current;
      const boards = boardsOfLink(d, root, linkId, link);
      const ids = new Set(boards.map((b) => b.id));
      for (const [boardId, shareId] of sharedAs.current) {
        if (shareId.startsWith(`${linkId}_`)) ids.add(boardId);
      }
      ids.forEach((id) => leaving.current.add(id));
      const host = root.linkedCollectionRole === 'owner';
      try {
        if (root.linkedCollectionRole === 'viewer') {
          for (const id of ids) await d.deleteBoard(id);
          const tree = collectionTreeIds(root.id, d.collections);
          const othersLeft = depsRef.current.dashboards.some(
            (b) => tree.has(b.collectionId ?? '') && !ids.has(b.id)
          );
          if (!othersLeft) {
            await d.collectionsApi.deleteCollection(root.id, 'delete-all');
            closedRoots.current.add(root.id);
            return;
          }
        } else {
          for (const id of ids) await d.setBoardLink(id, null);
        }
        await d.collectionsApi.setCollectionLink(root.id, {
          linkedCollectionId: linkId,
          linkedCollectionRole: root.linkedCollectionRole ?? 'viewer',
          linkedCollectionEnded: true,
        });
        closedRoots.current.add(root.id);
      } finally {
        const created = new Set(
          [...sharedAs.current.values()].filter((id) =>
            id.startsWith(`${linkId}_`)
          )
        );
        const ownIds = new Set(
          boards
            .filter((b) => b.linkedShareRole === 'owner')
            .map((b) => b.linkedShareId ?? '')
        );
        const joinedIds = new Set(
          boards
            .filter((b) => b.linkedShareId && b.linkedShareRole !== 'owner')
            .map((b) => b.linkedShareId ?? '')
        );
        const shares = await confirmLinkShares(
          d,
          linkId,
          d.uid ?? '',
          [
            ...uniqueLinkedBoards(link?.boards).map((b) => b.shareId),
            ...boards.map((b) => b.linkedShareId ?? ''),
            ...created,
          ],
          created,
          ownIds,
          host,
          joinedIds
        );
        const act = shares.filter((s) => host || !s.mine);
        for (let i = 0; i < act.length; i += BATCH) {
          const results = await Promise.allSettled(
            act.slice(i, i + BATCH).map((s) =>
              host
                ? d.stopSharingBoard(s.shareId).catch((err: unknown) => {
                    if (s.mine || !isPermissionDenied(err)) throw err;
                    return d.leaveSharedBoard(s.shareId);
                  })
                : d.leaveSharedBoard(s.shareId)
            )
          );
          results.forEach((r) => {
            if (
              r.status === 'rejected' &&
              !(!host && (isNotFound(r.reason) || isPermissionDenied(r.reason)))
            ) {
              logError('useLinkedCollectionSync.stopBoard', r.reason, {
                linkId,
              });
            }
          });
        }
        if (d.uid) {
          await closeWallsToShares(
            d.uid,
            linkId,
            shares.map((s) => s.shareId)
          );
        }
      }
    },
    []
  );

  const applyEnded = useCallback(
    async (linkId: string, link: LinkedCollection | null) => {
      const d = depsRef.current;
      if (!d.enabled || !d.uid || closing.current.has(linkId)) return;
      if (isLinkedCollectionImporting(linkId)) return;
      const latest = linksRef.current.get(linkId);
      if (latest && !latest.ended && isLinkMember(latest, d.uid)) return;
      const root = d.collections.find(
        (c) =>
          isLiveLinkedRoot(c) &&
          c.linkedCollectionId === linkId &&
          !closedRoots.current.has(c.id)
      );
      if (!root) return;
      closing.current.add(linkId);
      try {
        await closeLocally(root, linkId, link ?? latest);
      } catch (err) {
        logError('useLinkedCollectionSync.ended', err, { linkId });
        return;
      } finally {
        closing.current.delete(linkId);
      }
      if (root.linkedCollectionRole === 'owner' || (link && !link.ended)) {
        return;
      }
      const hostName = link?.hostName?.trim();
      d.notify?.(
        hostName
          ? i18n.t('linkedCollection.hostStopped', {
              name: hostName,
              defaultValue: '{{name}} stopped sharing this folder.',
            })
          : i18n.t('linkedCollection.hostStoppedNoName', {
              defaultValue: 'The host stopped sharing this folder.',
            })
      );
    },
    [closeLocally]
  );

  const endOwnShare = useCallback(
    async (
      collectionId: string,
      asHost: boolean,
      write: (linkId: string, uid: string) => Promise<void>
    ): Promise<void> => {
      const d = depsRef.current;
      const uid = d.uid;
      if (!uid) throw new Error('Not authenticated');
      const root = d.collections.find((c) => c.id === collectionId);
      const linkId = root?.linkedCollectionId;
      if (!root || !linkId || !isLiveLinkedRoot(root)) return;
      if ((root.linkedCollectionRole === 'owner') !== asHost) {
        throw new Error(
          asHost
            ? 'Only the host can stop sharing'
            : 'The host stops sharing instead of leaving'
        );
      }
      closing.current.add(linkId);
      try {
        if (!asHost) {
          const boards = boardsOfLink(
            d,
            root,
            linkId,
            linksRef.current.get(linkId)
          );
          for (const board of boards) await d.keepDrawings(board);
        }
        try {
          await write(linkId, uid);
        } catch (err) {
          if (!isNotFound(err)) throw err;
        }
        await runExclusive(linkId, async () => {
          const now = depsRef.current;
          const link = linksRef.current.get(linkId);
          const current =
            now.collections.find((c) => c.id === collectionId) ?? root;
          await closeLocally(current, linkId, link);
        });
      } finally {
        closing.current.delete(linkId);
      }
    },
    [closeLocally, runExclusive]
  );

  const stopSharingCollection = useCallback(
    (collectionId: string): Promise<void> =>
      endOwnShare(collectionId, true, (linkId, uid) =>
        depsRef.current.linkedCollectionApi.endLinkedCollection(linkId, uid)
      ),
    [endOwnShare]
  );

  const leaveSharedCollection = useCallback(
    (collectionId: string): Promise<void> =>
      endOwnShare(collectionId, false, async (linkId, uid) => {
        const link = linksRef.current.get(linkId);
        if (link && !isLinkMember(link, uid)) return;
        await depsRef.current.linkedCollectionApi.leaveLinkedCollection(
          linkId,
          uid
        );
      }),
    [endOwnShare]
  );

  const rootKey =
    deps.enabled && deps.uid
      ? liveLinkedRoots(deps.collections)
          .map((c) => c.linkedCollectionId)
          .sort()
          .join('|')
      : '';

  useEffect(() => {
    if (!rootKey) return;
    const linkIds = [...new Set(rootKey.split('|'))];
    const { linkedCollectionApi, uid: uidNow } = depsRef.current;
    if (!uidNow) return;
    const unsubs = linkIds.map((linkId) =>
      linkedCollectionApi.subscribeLinkedCollection(linkId, (link, meta) => {
        const next = new Map(linksRef.current);
        if (link) next.set(linkId, link);
        else next.delete(linkId);
        linksRef.current = next;
        setLinks(next);
        const fresh = !meta?.fromCache;
        if (link?.ended || (fresh && (!link || !isLinkMember(link, uidNow)))) {
          enqueue(linkId, () => applyEnded(linkId, link));
        } else if (link) {
          enqueue(linkId, () => applyRemote(linkId, fresh));
        }
      })
    );
    return () => unsubs.forEach((u) => u());
  }, [rootKey, enqueue, applyRemote, applyEnded]);

  const { enabled, uid, dashboards, collections } = deps;
  useEffect(() => {
    if (!enabled || !uid) return;
    for (const [linkId, link] of links) {
      if (scheduled.current.has(linkId) || closing.current.has(linkId))
        continue;
      if (link.ended || !isLinkMember(link, uid)) continue;
      const root = collections.find(
        (c) => isLiveLinkedRoot(c) && c.linkedCollectionId === linkId
      );
      if (!root || isLinkedCollectionImporting(linkId)) continue;
      const remote = planRemoteSync({ link, root, collections, dashboards });
      const needsImport = remote.missingEntries.some(
        (e) =>
          !handledImports.current.has(e.shareId) &&
          !pendingAdds.current.has(e.shareId) &&
          !deletedLocally.current.has(e.shareId)
      );
      let needsPush = false;
      if (canEditLinkedCollection(link, uid)) {
        const local = planLocalSync({ link, root, collections, dashboards });
        needsPush =
          local.newSections.some((s) => !pushedSections.current.has(s.id)) ||
          local.boardsToShare.some(
            ({ board }) =>
              !sharedAs.current.has(board.id) && !leaving.current.has(board.id)
          );
      }
      if (!needsImport && !needsPush) continue;
      scheduled.current.add(linkId);
      enqueue(linkId, () => reconcile(linkId));
    }
  }, [
    enabled,
    uid,
    dashboards,
    collections,
    links,
    importsVersion,
    enqueue,
    reconcile,
  ]);

  const removalTargets = useCallback(
    (boardIds: string[], destination: BoardDestination): RemovalTarget[] => {
      const d = depsRef.current;
      if (!d.enabled || !d.uid) return [];
      const targets: RemovalTarget[] = [];
      for (const id of boardIds) {
        const board = d.dashboards.find((b) => b.id === id);
        const shareId = board && liveShareIdOf(board);
        if (!board || !shareId) continue;
        const root = linkedRootOf(board, d.collections);
        const linkId = root?.linkedCollectionId;
        const link = linkId ? linksRef.current.get(linkId) : undefined;
        if (!root || !linkId || !link) continue;
        if (!canEditLinkedCollection(link, d.uid)) continue;
        if (!link.boards.some((b) => b.shareId === shareId)) continue;
        const tree = collectionTreeIds(root.id, d.collections);
        if (
          destination.kind === 'move' &&
          tree.has(destination.collectionId ?? '')
        ) {
          const dest = d.collections.find(
            (c) => c.id === destination.collectionId
          );
          const sectionId =
            dest && dest.id !== root.id ? sectionKey(dest) : undefined;
          targets.push({
            board,
            shareId,
            linkId,
            change: { kind: 'move', sectionId },
          });
        } else {
          targets.push({ board, shareId, linkId, change: { kind: 'remove' } });
        }
      }
      return targets;
    },
    []
  );

  const countRemovedForEveryone = useCallback(
    (boardIds: string[], destination: BoardDestination): number =>
      removalTargets(boardIds, destination).filter(
        (t) => t.change.kind === 'remove'
      ).length,
    [removalTargets]
  );

  const editEntries = useCallback(
    async (
      uid: string,
      targets: RemovalTarget[],
      removed?: Map<string, LinkedCollectionBoard[]>
    ) => {
      const byLink = new Map<string, RemovalTarget[]>();
      for (const t of targets) {
        byLink.set(t.linkId, [...(byLink.get(t.linkId) ?? []), t]);
      }
      for (const [linkId, list] of byLink) {
        const changes = new Map(list.map((t) => [t.shareId, t.change]));
        await depsRef.current.linkedCollectionApi.editLinkedCollection(
          linkId,
          uid,
          (current) => {
            if (!canEditLinkedCollection(current, uid)) return null;
            const dropped: LinkedCollectionBoard[] = [];
            const boards = current.boards.flatMap((b) => {
              const change = changes.get(b.shareId);
              if (!change) return [b];
              if (change.kind === 'remove') {
                dropped.push(b);
                return [];
              }
              const { sectionId: _old, ...rest } = b;
              return [
                change.sectionId
                  ? { ...rest, sectionId: change.sectionId }
                  : rest,
              ];
            });
            removed?.set(linkId, dropped);
            return { boards };
          }
        );
      }
    },
    []
  );

  const relistEntries = useCallback(
    async (uid: string, removed: Map<string, LinkedCollectionBoard[]>) => {
      for (const [linkId, entries] of removed) {
        if (entries.length === 0) continue;
        await depsRef.current.linkedCollectionApi.editLinkedCollection(
          linkId,
          uid,
          (current) => {
            if (!canEditLinkedCollection(current, uid)) return null;
            const listed = new Set(current.boards.map((b) => b.shareId));
            const back = entries.filter((e) => !listed.has(e.shareId));
            return back.length > 0
              ? { boards: [...current.boards, ...back] }
              : null;
          }
        );
      }
    },
    []
  );

  const beforeBoardsLeave = useCallback(
    async (
      boardIds: string[],
      destination: BoardDestination
    ): Promise<(landed: boolean) => Promise<void>> => {
      const noop = () => Promise.resolve();
      const d = depsRef.current;
      if (!d.enabled || !d.uid) return noop;
      const uid = d.uid;
      if (destination.kind === 'delete') {
        for (const id of boardIds) {
          deletedBoards.current.add(id);
          const board = d.dashboards.find((b) => b.id === id);
          const shareId = board?.linkedShareId;
          if (board && shareId && linkedRootOf(board, d.collections)) {
            deletedLocally.current.add(shareId);
          }
        }
      }
      const targets = removalTargets(boardIds, destination);
      if (targets.length === 0) return noop;
      const removes = targets.filter((t) => t.change.kind === 'remove');
      removes.forEach((t) => leaving.current.add(t.board.id));
      const first =
        destination.kind === 'delete'
          ? targets
          : targets.filter((t) => t.change.kind === 'move');
      const later = destination.kind === 'delete' ? [] : removes;
      const removed = new Map<string, LinkedCollectionBoard[]>();
      try {
        for (const t of later) await d.keepDrawings(t.board);
        if (first.length > 0) await editEntries(uid, first, removed);
      } catch (err) {
        removes.forEach((t) => leaving.current.delete(t.board.id));
        throw err;
      }
      return async (landed: boolean) => {
        try {
          if (!landed) {
            if (destination.kind !== 'delete') return;
            for (const id of boardIds) deletedBoards.current.delete(id);
            for (const t of targets) deletedLocally.current.delete(t.shareId);
            try {
              await relistEntries(uid, removed);
            } catch (err) {
              logError('useLinkedCollectionSync.relist', err, {});
            }
            return;
          }
          if (later.length > 0) {
            try {
              await editEntries(uid, later);
            } catch (err) {
              logError('useLinkedCollectionSync.unlist', err, {});
              return;
            }
          }
          for (const t of removes) {
            sharedAs.current.delete(t.board.id);
            try {
              if (t.board.linkedShareRole === 'owner') {
                await d.stopSharingBoard(t.shareId);
              } else {
                await d.leaveSharedBoard(t.shareId);
              }
              if (destination.kind === 'move') {
                await d.setBoardLink(t.board.id, null);
              }
            } catch (err) {
              logError('useLinkedCollectionSync.detach', err, {
                shareId: t.shareId,
              });
            }
          }
        } finally {
          removes.forEach((t) => leaving.current.delete(t.board.id));
        }
      };
    },
    [removalTargets, editEntries, relistEntries]
  );

  const pushCollectionMetadata = useCallback(
    async (
      collectionId: string,
      patch: Partial<Pick<Collection, 'name' | 'color' | 'icon'>>
    ) => {
      const d = depsRef.current;
      if (!d.enabled || !d.uid) return;
      const uid = d.uid;
      const target = d.collections.find((c) => c.id === collectionId);
      if (!target) return;
      const root = isLiveLinkedRoot(target)
        ? target
        : linkedRootOf({ collectionId: target.id }, d.collections);
      const linkId = root?.linkedCollectionId;
      const link = linkId ? linksRef.current.get(linkId) : undefined;
      if (!root || !linkId || !link || !canEditLinkedCollection(link, uid)) {
        return;
      }
      try {
        if (root.id === target.id) {
          await d.linkedCollectionApi.updateLinkedCollection(
            linkId,
            uid,
            patch
          );
          return;
        }
        const key = sectionKey(target);
        await d.linkedCollectionApi.editLinkedCollection(
          linkId,
          uid,
          (current) => {
            const sections = current.sections ?? [];
            if (!sections.some((s) => s.id === key)) return null;
            return {
              sections: sections.map((s) =>
                s.id === key
                  ? {
                      ...s,
                      ...(patch.name !== undefined && { name: patch.name }),
                      ...(patch.color !== undefined && { color: patch.color }),
                    }
                  : s
              ),
            };
          }
        );
      } catch (err) {
        logError('useLinkedCollectionSync.metadata', err, { linkId });
      }
    },
    []
  );

  const editableLinkOf = useCallback(
    (collectionId: string | null, orRoot = false) => {
      const d = depsRef.current;
      if (!d.enabled || !d.uid || !collectionId) return null;
      const target = d.collections.find((c) => c.id === collectionId);
      if (!target || (!orRoot && isLiveLinkedRoot(target))) return null;
      const root = isLiveLinkedRoot(target)
        ? target
        : linkedRootOf({ collectionId: target.id }, d.collections);
      const linkId = root?.linkedCollectionId;
      const link = linkId ? linksRef.current.get(linkId) : undefined;
      if (!root || !linkId || !link || !canEditLinkedCollection(link, d.uid)) {
        return null;
      }
      return { d, uid: d.uid, target, root, linkId };
    },
    []
  );

  const collectionMoveRemovals = useCallback(
    (collectionId: string, destination: string | null) => {
      const ctx = editableLinkOf(collectionId);
      if (!ctx) return null;
      const { d, root } = ctx;
      if (collectionTreeIds(root.id, d.collections).has(destination ?? '')) {
        return null;
      }
      const inside = collectionTreeIds(collectionId, d.collections);
      const boardIds = d.dashboards
        .filter((b) => inside.has(b.collectionId ?? ''))
        .map((b) => b.id);
      return { ctx, boardIds };
    },
    [editableLinkOf]
  );

  const countCollectionMoveRemovals = useCallback(
    (collectionId: string, destination: string | null): number => {
      const out = collectionMoveRemovals(collectionId, destination);
      return out
        ? removalTargets(out.boardIds, {
            kind: 'move',
            collectionId: destination,
          }).length
        : 0;
    },
    [collectionMoveRemovals, removalTargets]
  );

  const moveCollectionSynced = useCallback(
    async (
      collectionId: string,
      destination: string | null,
      move: () => Promise<void>
    ): Promise<void> => {
      const d = depsRef.current;
      const into = editableLinkOf(destination, true);
      const keysMoving = subtreeSectionKeys(collectionId, d.collections);
      const relist = (linkId: string, uid: string) =>
        d.linkedCollectionApi.editLinkedCollection(linkId, uid, (current) => {
          if (!canEditLinkedCollection(current, uid)) return null;
          const was = current.deletedSections ?? [];
          const next = was.filter((k) => !keysMoving.has(k));
          return next.length === was.length ? null : { deletedSections: next };
        });
      const out = collectionMoveRemovals(collectionId, destination);
      if (out) {
        if (into) {
          await relist(into.linkId, into.uid).catch((err: unknown) =>
            logError('useLinkedCollectionSync.relistSection', err, {})
          );
        }
        const { d, uid, target, linkId } = out.ctx;
        const moving = collectionTreeIds(collectionId, d.collections);
        moving.forEach((id) => settlingCollections.current.add(id));
        try {
          const finish = await beforeBoardsLeave(out.boardIds, {
            kind: 'move',
            collectionId: destination,
          });
          let landed = false;
          try {
            await move();
            landed = true;
          } finally {
            await finish(landed);
          }
          const key = sectionKey(target);
          const localKeys = subtreeSectionKeys(collectionId, d.collections);
          await d.linkedCollectionApi
            .editLinkedCollection(linkId, uid, (current) => {
              if (!canEditLinkedCollection(current, uid)) return null;
              const keys = new Set([
                ...localKeys,
                ...linkedSubtreeKeys(current.sections ?? [], key),
              ]);
              return sectionsAfterRemove(current, keys);
            })
            .catch((err: unknown) =>
              logError('useLinkedCollectionSync.unlistSection', err, { linkId })
            );
        } finally {
          moving.forEach((id) => settlingCollections.current.delete(id));
        }
        return;
      }
      const from = editableLinkOf(collectionId);
      if (into && into.root.id !== from?.root.id) {
        await runQueued(into.linkId, async () => {
          await relist(into.linkId, into.uid).catch((err: unknown) =>
            logError('useLinkedCollectionSync.relistSection', err, {})
          );
          await move();
        });
        return;
      }
      if (
        !from ||
        into?.root.id !== from.root.id ||
        collectionTreeIds(collectionId, d.collections).has(destination ?? '')
      ) {
        return move();
      }
      const { uid, target, root, linkId } = from;
      const dest = d.collections.find((c) => c.id === destination);
      const parentKey = dest && dest.id !== root.id ? sectionKey(dest) : null;
      const key = sectionKey(target);
      await runQueued(linkId, async () => {
        settlingCollections.current.add(collectionId);
        try {
          await d.linkedCollectionApi
            .editLinkedCollection(linkId, uid, (current) => {
              if (!canEditLinkedCollection(current, uid)) return null;
              const sections = sectionsAfterMove(
                current.sections ?? [],
                key,
                parentKey
              );
              return sections ? { sections } : null;
            })
            .catch((err: unknown) =>
              logError('useLinkedCollectionSync.moveSection', err, { linkId })
            );
          await move();
        } finally {
          settlingCollections.current.delete(collectionId);
        }
      });
    },
    [collectionMoveRemovals, editableLinkOf, beforeBoardsLeave, runQueued]
  );

  const deleteCollectionSynced = useCallback(
    async (
      collectionId: string,
      mode: DeleteCollectionMode,
      remove: () => Promise<void>
    ): Promise<void> => {
      const ctx = editableLinkOf(collectionId);
      if (!ctx) return remove();
      const { uid, linkId } = ctx;
      await runQueued(linkId, async () => {
        const d = depsRef.current;
        const target = d.collections.find((c) => c.id === collectionId);
        if (!target) return remove();
        const key = sectionKey(target);
        const localKeys =
          mode === 'delete-all'
            ? subtreeSectionKeys(collectionId, d.collections)
            : new Set([key]);
        const ids =
          mode === 'delete-all'
            ? collectionTreeIds(collectionId, d.collections)
            : new Set([collectionId]);
        ids.forEach((id) => settlingCollections.current.add(id));
        try {
          await d.linkedCollectionApi
            .editLinkedCollection(linkId, uid, (current) => {
              if (!canEditLinkedCollection(current, uid)) return null;
              const keys =
                mode === 'delete-all'
                  ? new Set([
                      ...localKeys,
                      ...linkedSubtreeKeys(current.sections ?? [], key),
                    ])
                  : localKeys;
              return sectionsAfterRemove(current, keys);
            })
            .catch((err: unknown) =>
              logError('useLinkedCollectionSync.deleteSection', err, { linkId })
            );
          await remove();
        } catch (err) {
          ids.forEach((id) => settlingCollections.current.delete(id));
          throw err;
        }
      });
    },
    [editableLinkOf, runQueued]
  );

  const holdBoardName = useCallback((boardId: string, name: string) => {
    pendingRenames.current.set(boardId, { name, written: false });
    return () => {
      if (pendingRenames.current.get(boardId)?.written === false) {
        pendingRenames.current.delete(boardId);
      }
    };
  }, []);

  const pushBoardName = useCallback(async (boardId: string, name: string) => {
    const d = depsRef.current;
    const release = () => pendingRenames.current.delete(boardId);
    if (!d.enabled || !d.uid) return void release();
    const uid = d.uid;
    const board = d.dashboards.find((b) => b.id === boardId);
    const shareId = board && liveShareIdOf(board);
    const linkId =
      board && linkedRootOf(board, d.collections)?.linkedCollectionId;
    const link = linkId ? linksRef.current.get(linkId) : undefined;
    if (
      !board ||
      !shareId ||
      !linkId ||
      !link ||
      !canEditLinkedCollection(link, uid)
    ) {
      return void release();
    }
    const listedName = safeName(name, board.name);
    pendingRenames.current.set(boardId, { name: listedName, written: false });
    try {
      const listed = await d.linkedCollectionApi.editLinkedCollection(
        linkId,
        uid,
        (current) => {
          if (!canEditLinkedCollection(current, uid)) return null;
          const entry = current.boards.find((b) => b.shareId === shareId);
          if (!entry || entry.name === listedName) return null;
          return {
            boards: current.boards.map((b) =>
              b.shareId === shareId ? { ...b, name: listedName } : b
            ),
          };
        }
      );
      const pending = pendingRenames.current.get(boardId);
      if (!listed) release();
      else if (pending?.name === listedName) pending.written = true;
    } catch (err) {
      release();
      logError('useLinkedCollectionSync.rename', err, { linkId });
    }
  }, []);

  return {
    links,
    countCollectionMoveRemovals,
    moveCollectionSynced,
    deleteCollectionSynced,
    holdBoardName,
    pushBoardName,
    countRemovedForEveryone,
    beforeBoardsLeave,
    pushCollectionMetadata,
    stopSharingCollection,
    leaveSharedCollection,
  };
};
