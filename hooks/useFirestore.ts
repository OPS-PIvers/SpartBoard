import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  type DocumentReference,
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  runTransaction,
  updateDoc,
  waitForPendingWrites,
  writeBatch,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { BoardSaveError } from '@/utils/boardSaveError';
import { assertViewAsCanWrite, isViewAsTab } from '@/utils/viewAsTab';
import { logError } from '@/utils/logError';
import { callShareMembership } from '@/utils/shareMembershipClient';
import {
  mergeDashboardForSave,
  type SaveBaseline,
} from '@/utils/dashboardSaveMerge';
import { migrateBoardForCollections } from '@/utils/collectionsMigration';
import {
  noteBoardItemPicksSeeding,
  boardItemPickOf,
  ownBoardItemPicks,
  readBoardItemPicks,
  recordBoardItemPicks,
} from '@/utils/boardItemPicks';
import { migrateDashboardWidgets } from '@/utils/migrateProportionalLayout';
import { migrateBoardWidgets } from '@/utils/migration';
import {
  mergeSharedBoard,
  sharedConnections,
  type SharedBoardBaseline,
} from '@/utils/sharedBoardMerge';
import { isValidConnection } from '@/utils/dashboardSanitize';
import {
  Dashboard,
  SharedBoardIntendedMode,
  SharedBoardParticipant,
  SubstituteShareDriveGrant,
  SubstituteShareRoster,
  WidgetConnection,
  WidgetData,
} from '@/types';
import {
  fillBoardMiniAppsFromCache,
  fillBoardMiniAppsFromWidgets,
  hasSlimMiniApp,
  hydrateBoardMiniApps,
  MAX_HYDRATED_BOARD_BYTES,
} from '@/utils/hydrateMiniAppHtml';

const usesMockBoards =
  isAuthBypass && import.meta.env.VITE_FIREBASE_EMULATORS !== 'true';

export type SharedBoardSnapshot = Dashboard & {
  intendedMode?: SharedBoardIntendedMode;
  linkedCollectionId?: string;
  originalAuthor?: string;
  hostDashboardId?: string;
  participants?: Record<string, SharedBoardParticipant>;
};

class MockDashboardStore {
  private static instance: MockDashboardStore;
  private dashboards: Dashboard[] = [];
  private listeners = new Map<
    number,
    (dashboards: Dashboard[], hasPendingWrites: boolean) => void
  >();
  private nextListenerId = 0;

  private constructor() {
    // Private constructor for singleton
  }

  static getInstance(): MockDashboardStore {
    if (!MockDashboardStore.instance) {
      MockDashboardStore.instance = new MockDashboardStore();
    }
    return MockDashboardStore.instance;
  }

  getDashboards(): Dashboard[] {
    return [...this.dashboards].sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }

  saveDashboard(dashboard: Dashboard, echoAfterReturn = false): void {
    const index = this.dashboards.findIndex((d) => d.id === dashboard.id);
    if (index >= 0) {
      this.dashboards[index] = { ...dashboard };
    } else {
      this.dashboards.push({ ...dashboard });
    }
    if (echoAfterReturn) setTimeout(() => this.notifyListeners(), 0);
    else this.notifyListeners();
  }

  saveDashboards(dashboards: Dashboard[]): void {
    dashboards.forEach((dashboard) => {
      const index = this.dashboards.findIndex((d) => d.id === dashboard.id);
      if (index >= 0) {
        this.dashboards[index] = { ...dashboard };
      } else {
        this.dashboards.push({ ...dashboard });
      }
    });
    this.notifyListeners();
  }

  deleteDashboard(dashboardId: string): void {
    const index = this.dashboards.findIndex((d) => d.id === dashboardId);
    if (index >= 0) {
      this.dashboards.splice(index, 1);
      this.notifyListeners();
    }
  }

  addListener(
    callback: (dashboards: Dashboard[], hasPendingWrites: boolean) => void
  ): () => void {
    const id = this.nextListenerId++;
    this.listeners.set(id, callback);
    return () => {
      this.listeners.delete(id);
    };
  }

  private notifyListeners(): void {
    const sorted = this.getDashboards();
    this.listeners.forEach((callback) => callback(sorted, false));
  }
}

class MockSharedStore {
  private static instance: MockSharedStore;
  private shared: Map<string, Record<string, unknown>> = new Map();
  private listeners: Map<
    string,
    Map<number, (d: Record<string, unknown> | null) => void>
  > = new Map();
  private nextListenerId = 0;

  private constructor() {
    // Private constructor for singleton
  }

  static getInstance(): MockSharedStore {
    if (!MockSharedStore.instance) {
      MockSharedStore.instance = new MockSharedStore();
    }
    return MockSharedStore.instance;
  }

  add(
    dashboard: Dashboard | Record<string, unknown>,
    fixedId?: string
  ): string {
    if (fixedId && this.shared.has(fixedId)) return fixedId;
    const id = fixedId ?? 'share-' + Date.now();
    const data = { ...(dashboard as Record<string, unknown>), id };
    this.shared.set(id, data);
    this.persist(id, data);
    return id;
  }

  update(
    id: string,
    patch: Partial<Dashboard> | Record<string, unknown>
  ): void {
    const existing = this.get(id);
    if (!existing) return;
    const updated = {
      ...existing,
      ...(patch as Record<string, unknown>),
      id,
    };
    this.shared.set(id, updated);
    this.persist(id, updated);
    this.notify(id, updated);
  }

  remove(id: string): void {
    this.shared.delete(id);
    try {
      sessionStorage.removeItem('mock_shared_' + id);
    } catch {
      /* no-op */
    }
    this.notify(id, null);
  }

  get(id: string): Record<string, unknown> | undefined {
    if (this.shared.has(id)) return this.shared.get(id);
    try {
      const item = sessionStorage.getItem('mock_shared_' + id);
      if (item) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const data = JSON.parse(item);
        this.shared.set(id, data as Record<string, unknown>);
        return data as Record<string, unknown>;
      }
    } catch (e) {
      console.error('Failed to load mock share from storage', e);
    }
    return undefined;
  }

  subscribe(
    id: string,
    cb: (d: Record<string, unknown> | null) => void
  ): () => void {
    let bucket = this.listeners.get(id);
    if (!bucket) {
      bucket = new Map();
      this.listeners.set(id, bucket);
    }
    const listenerId = this.nextListenerId++;
    bucket.set(listenerId, cb);
    cb(this.get(id) ?? null);
    return () => {
      this.listeners.get(id)?.delete(listenerId);
    };
  }

  private persist(id: string, data: Record<string, unknown>): void {
    try {
      sessionStorage.setItem('mock_shared_' + id, JSON.stringify(data));
    } catch (e) {
      console.error('Failed to save mock share to storage', e);
    }
  }

  private notify(id: string, data: Record<string, unknown> | null): void {
    this.listeners.get(id)?.forEach((cb) => cb(data));
  }
}

const mockStore = MockDashboardStore.getInstance();
const mockSharedStore = MockSharedStore.getInstance();

const shareConnectionFields = (
  board: Pick<Dashboard, 'connections'>,
  replacing = true
): {
  connections?: WidgetConnection[];
  shareConnections?: WidgetConnection[];
} => {
  const connections = sharedConnections(board);
  return {
    ...(board.connections &&
      (replacing || connections.length > 0) && { connections }),
    shareConnections: connections,
  };
};

function mapSharedDocToDashboard(
  data: unknown,
  shareId: string
): SharedBoardSnapshot {
  const record = (data ?? {}) as Record<string, unknown>;
  const originalAuthorName =
    typeof record.originalAuthorName === 'string'
      ? record.originalAuthorName
      : undefined;
  const rawIntendedMode = record.intendedMode;
  const intendedMode: SharedBoardIntendedMode | undefined =
    rawIntendedMode === 'copy' ||
    rawIntendedMode === 'synced' ||
    rawIntendedMode === 'view-only'
      ? rawIntendedMode
      : undefined;
  const base = record as unknown as Dashboard;
  const {
    linkedCollectionId: rawLinkId,
    shareConnections: rawShareConnections,
    connections: rawConnections,
    ...rest
  } = record;
  const rawConns = Array.isArray(rawShareConnections)
    ? rawShareConnections
    : rawConnections;
  const hostUid =
    typeof record.originalAuthor === 'string' && record.originalAuthor
      ? record.originalAuthor
      : undefined;
  return {
    ...(rest as unknown as Dashboard),
    widgets: migrateBoardWidgets(base.widgets ?? []),
    id: shareId,
    ...(originalAuthorName ? { linkedShareHostName: originalAuthorName } : {}),
    ...(hostUid ? { linkedShareHostUid: hostUid } : {}),
    ...(intendedMode ? { intendedMode } : {}),
    ...(typeof rawLinkId === 'string' ? { linkedCollectionId: rawLinkId } : {}),
    ...(Array.isArray(rawConns) && {
      connections: rawConns.filter(isValidConnection),
    }),
  };
}

const normalizeServerBoard = (board: Dashboard): Dashboard => {
  const withCollections = migrateBoardForCollections(board);
  const typeMigrated = migrateBoardWidgets(withCollections.widgets ?? []);
  const widgets = migrateDashboardWidgets(
    typeMigrated,
    withCollections.viewportWidth,
    withCollections.viewportHeight
  );
  return { ...withCollections, widgets };
};

const OFFLINE_ERROR_CODES = new Set(['unavailable', 'deadline-exceeded']);

const isOfflineError = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && OFFLINE_ERROR_CODES.has(code);
};

interface DeferredSave {
  dashboard: Dashboard;
  baseline: SaveBaseline;
  updatedAt: number;
  onFailed?: (err: unknown) => void;
}

const commitMergedSave = (
  docRef: DocumentReference,
  dashboard: Dashboard,
  baseline: SaveBaseline,
  updatedAt: number,
  shouldWrite?: () => boolean
) =>
  runTransaction(db, async (tx) => {
    const snap = await tx.get(docRef);
    if (shouldWrite && !shouldWrite()) return;
    const server = snap.exists()
      ? normalizeServerBoard({ ...snap.data(), id: snap.id } as Dashboard)
      : null;
    const toWrite = server
      ? mergeDashboardForSave(dashboard, server, baseline)
      : dashboard;
    tx.set(docRef, { ...toWrite, updatedAt });
  });

interface BoardWrite {
  docRef: DocumentReference;
  dashboard: Dashboard;
  baseline?: SaveBaseline;
}

const MAX_BOARDS_PER_TRANSACTION = 400;
const MAX_TRANSACTION_CHARS = 8 * 1024 * 1024;

const chunkBoardWrites = (writes: BoardWrite[]): BoardWrite[][] => {
  const chunks: BoardWrite[][] = [];
  let chunk: BoardWrite[] = [];
  let chars = 0;
  for (const write of writes) {
    const size = JSON.stringify(write.dashboard).length;
    if (
      chunk.length > 0 &&
      (chunk.length >= MAX_BOARDS_PER_TRANSACTION ||
        chars + size > MAX_TRANSACTION_CHARS)
    ) {
      chunks.push(chunk);
      chunk = [];
      chars = 0;
    }
    chunk.push(write);
    chars += size;
  }
  if (chunk.length > 0) chunks.push(chunk);
  return chunks;
};

const commitMergedSaves = (writes: BoardWrite[], updatedAt: number) =>
  runTransaction(db, async (tx) => {
    const snaps = await Promise.all(
      writes.map((w) => (w.baseline ? tx.get(w.docRef) : Promise.resolve(null)))
    );
    writes.forEach((w, i) => {
      const snap = snaps[i];
      const server = snap?.exists()
        ? normalizeServerBoard({ ...snap.data(), id: snap.id } as Dashboard)
        : null;
      const toWrite =
        server && w.baseline
          ? mergeDashboardForSave(w.dashboard, server, w.baseline)
          : w.dashboard;
      tx.set(w.docRef, { ...toWrite, updatedAt });
    });
  });

const settleWithin = (promise: Promise<unknown>, ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    void Promise.resolve(promise)
      .catch(() => undefined)
      .then(() => {
        clearTimeout(timer);
        resolve();
      });
  });

const waitToRetry = (attempt: number) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      resolve();
    };
    const timer = setTimeout(done, Math.min(30_000, 2000 * 2 ** attempt));
    window.addEventListener('online', done);
  });

const withoutLinkFields = ({
  id: _id,
  linkedShareId: _ls,
  linkedShareRole: _lsr,
  linkedShareHostName: _lsh,
  linkedShareHostUid: _lshu,
  linkedShareHostDashboardId: _lshd,
  linkedShareEnded: _lse,
  ...data
}: Dashboard) => data;

export const useFirestore = (
  userId: string | null,
  legacyPickFallback = true
) => {
  const dashboardsRef = useMemo(
    () =>
      !usesMockBoards && userId
        ? collection(db, 'users', userId, 'dashboards')
        : null,
    [userId]
  );

  const deferredSavesRef = useRef(new Map<string, DeferredSave[]>());
  useEffect(() => {
    const queues = deferredSavesRef.current;
    return () => queues.clear();
  }, [dashboardsRef]);

  const deferSave = useCallback(
    (
      docRef: DocumentReference,
      dashboard: Dashboard,
      baseline: SaveBaseline,
      updatedAt: number,
      onFailed?: (err: unknown) => void
    ) => {
      const queues = deferredSavesRef.current;
      const job: DeferredSave = { dashboard, baseline, updatedAt, onFailed };
      const existing = queues.get(dashboard.id);
      if (existing) {
        existing.push(job);
        return;
      }
      const queue = [job];
      queues.set(dashboard.id, queue);
      void (async () => {
        let attempt = 0;
        await waitToRetry(attempt++);
        while (queues.get(dashboard.id) === queue && queue.length > 0) {
          const next = queue[0];
          try {
            await settleWithin(waitForPendingWrites(db), 30_000);
            await commitMergedSave(
              docRef,
              next.dashboard,
              next.baseline,
              next.updatedAt,
              () => queues.get(dashboard.id) === queue
            );
          } catch (err) {
            if (isOfflineError(err)) {
              await waitToRetry(attempt++);
              continue;
            }
            console.error('[useFirestore] Deferred offline save failed:', err);
            next.onFailed?.(err);
          }
          attempt = 0;
          queue.shift();
        }
        if (queues.get(dashboard.id) === queue) queues.delete(dashboard.id);
      })();
    },
    []
  );

  const saveWithBaseline = useCallback(
    async (
      docRef: DocumentReference,
      dashboard: Dashboard,
      baseline: SaveBaseline,
      updatedAt: number,
      onDeferredWriteFailed?: (err: unknown) => void,
      shouldWrite?: () => boolean
    ): Promise<void> => {
      if (deferredSavesRef.current.has(dashboard.id)) {
        deferSave(
          docRef,
          dashboard,
          baseline,
          updatedAt,
          onDeferredWriteFailed
        );
        return;
      }
      try {
        await commitMergedSave(
          docRef,
          dashboard,
          baseline,
          updatedAt,
          shouldWrite
        );
      } catch (err) {
        if (!isOfflineError(err)) throw err;
        if (shouldWrite && !shouldWrite()) return;
        deferSave(
          docRef,
          dashboard,
          baseline,
          updatedAt,
          onDeferredWriteFailed
        );
      }
    },
    [deferSave]
  );

  const hasDeferredSave = useCallback(
    (dashboardId: string) => deferredSavesRef.current.has(dashboardId),
    []
  );

  const deferredSaveBaseline = useCallback(
    (dashboardId: string): SaveBaseline | undefined =>
      deferredSavesRef.current.get(dashboardId)?.[0]?.baseline,
    []
  );

  const saveDashboard = useCallback(
    async (
      dashboard: Dashboard,
      baseline?: SaveBaseline,
      onDeferredWriteFailed?: (err: unknown) => void,
      createOnly = false,
      shouldWrite?: () => boolean
    ): Promise<number> => {
      if (isViewAsTab) return Date.now();
      if (usesMockBoards) {
        if (
          createOnly &&
          mockStore.getDashboards().some((d) => d.id === dashboard.id)
        )
          return 0;
        mockStore.saveDashboard(dashboard, baseline !== undefined);
        return Date.now();
      }

      if (!dashboardsRef) throw new Error('User not authenticated');
      const docRef = doc(dashboardsRef, dashboard.id);
      const updatedAt = Date.now();
      if (createOnly) {
        return runTransaction(db, async (tx) => {
          if ((await tx.get(docRef)).exists()) return 0;
          tx.set(docRef, { ...dashboard, updatedAt });
          return updatedAt;
        });
      }
      if (!baseline) {
        deferredSavesRef.current.delete(dashboard.id);
        await setDoc(docRef, { ...dashboard, updatedAt });
        return updatedAt;
      }
      await saveWithBaseline(
        docRef,
        dashboard,
        baseline,
        updatedAt,
        onDeferredWriteFailed,
        shouldWrite
      );
      return updatedAt;
    },
    [dashboardsRef, saveWithBaseline]
  );

  const saveDashboards = useCallback(
    async (
      dashboards: Dashboard[],
      baselines?: ReadonlyMap<string, SaveBaseline>,
      onDeferredWriteFailed?: (err: unknown) => void
    ): Promise<void> => {
      if (isViewAsTab) return;
      if (usesMockBoards) {
        mockStore.saveDashboards(dashboards);
        return Promise.resolve();
      }

      if (!dashboardsRef) throw new Error('User not authenticated');
      const updatedAt = Date.now();
      const writes: BoardWrite[] = [];
      for (const d of dashboards) {
        const docRef = doc(dashboardsRef, d.id);
        const baseline = baselines?.get(d.id);
        if (!baseline) {
          deferredSavesRef.current.delete(d.id);
          writes.push({ docRef, dashboard: d });
        } else if (deferredSavesRef.current.has(d.id)) {
          deferSave(docRef, d, baseline, updatedAt, onDeferredWriteFailed);
        } else {
          writes.push({ docRef, dashboard: d, baseline });
        }
      }
      if (writes.length === 0) return;

      if (writes.every((w) => !w.baseline)) {
        const batch = writeBatch(db);
        for (const w of writes)
          batch.set(w.docRef, { ...w.dashboard, updatedAt });
        await batch.commit();
        return;
      }

      const results = await Promise.allSettled(
        chunkBoardWrites(writes).map(async (chunk) => {
          try {
            await commitMergedSaves(chunk, updatedAt);
          } catch (err) {
            if (!isOfflineError(err)) {
              throw new BoardSaveError(
                err,
                chunk.map((w) => w.dashboard.id)
              );
            }
            const whole = chunk.filter((w) => !w.baseline);
            for (const w of chunk) {
              if (w.baseline)
                deferSave(
                  w.docRef,
                  w.dashboard,
                  w.baseline,
                  updatedAt,
                  onDeferredWriteFailed
                );
            }
            if (whole.length > 0) {
              const batch = writeBatch(db);
              for (const w of whole)
                batch.set(w.docRef, { ...w.dashboard, updatedAt });
              await batch.commit();
            }
          }
        })
      );
      const failures = results.flatMap((r) =>
        r.status === 'rejected' ? [r.reason as unknown] : []
      );
      if (failures.length === 0) return;
      const failedIds = failures.flatMap((f) =>
        f instanceof BoardSaveError ? f.failedIds : []
      );
      const first = failures[0];
      throw new BoardSaveError(
        first instanceof BoardSaveError ? first.original : first,
        failedIds.length > 0 ? failedIds : writes.map((w) => w.dashboard.id)
      );
    },
    [dashboardsRef, deferSave]
  );

  const deleteDashboard = useCallback(
    async (dashboardId: string): Promise<void> => {
      if (isViewAsTab) return;
      if (usesMockBoards) {
        mockStore.deleteDashboard(dashboardId);
        return Promise.resolve();
      }

      if (!dashboardsRef) throw new Error('User not authenticated');
      deferredSavesRef.current.delete(dashboardId);
      await deleteDoc(doc(dashboardsRef, dashboardId));
    },
    [dashboardsRef]
  );

  const subscribeToDashboards = useCallback(
    (
      callback: (
        dashboards: Dashboard[],
        hasPendingWrites: boolean,
        pendingDashboardIds?: ReadonlySet<string>,
        fromCache?: boolean
      ) => void,
      onError?: () => void
    ) => {
      if (usesMockBoards) {
        const unsubscribe = mockStore.addListener(callback);
        callback(mockStore.getDashboards(), false);
        return unsubscribe;
      }

      if (!dashboardsRef)
        return () => {
          /* no-op */
        };
      const boardsQuery = query(dashboardsRef, orderBy('createdAt', 'desc'));
      let stopConfirming: (() => void) | null = null;
      const endConfirming = () => {
        stopConfirming?.();
        stopConfirming = null;
      };
      const confirmEmptyList = () => {
        stopConfirming ??= onSnapshot(
          boardsQuery,
          { includeMetadataChanges: true },
          (snapshot) => {
            const { fromCache, hasPendingWrites } = snapshot.metadata;
            if (fromCache || hasPendingWrites) return;
            endConfirming();
            if (snapshot.docs.length === 0)
              callback([], false, new Set(), false);
          },
          () => endConfirming()
        );
      };
      const stopListening = onSnapshot(
        boardsQuery,
        (snapshot) => {
          const dashboards = snapshot.docs.map(
            (doc) => ({ ...doc.data(), id: doc.id }) as Dashboard
          );
          const pendingIds = new Set(
            snapshot.docs
              .filter((d) => d.metadata.hasPendingWrites)
              .map((d) => d.id)
          );
          callback(
            dashboards,
            snapshot.metadata.hasPendingWrites,
            pendingIds,
            snapshot.metadata.fromCache
          );
          if (dashboards.length === 0 && snapshot.metadata.fromCache)
            confirmEmptyList();
        },
        (error) => {
          logError('useFirestore.subscribeToDashboards', error, {
            code: error.code,
          });
          onError?.();
        }
      );
      return () => {
        endConfirming();
        stopListening();
      };
    },
    [dashboardsRef]
  );

  const shareDashboard = useCallback(
    async (
      dashboard: Dashboard,
      intendedMode?: SharedBoardIntendedMode,
      hostDisplayName?: string,
      plcId?: string,
      linkedCollectionId?: string,
      shareId?: string
    ): Promise<string> => {
      assertViewAsCanWrite();
      if (usesMockBoards) {
        return mockSharedStore.add(
          {
            ...dashboard,
            originalAuthor: userId,
            ...(hostDisplayName ? { originalAuthorName: hostDisplayName } : {}),
            ...(intendedMode ? { intendedMode } : {}),
            ...(plcId ? { plcId } : {}),
            ...(linkedCollectionId ? { linkedCollectionId } : {}),
            ...(intendedMode === 'synced' || intendedMode === 'view-only'
              ? { hostDashboardId: dashboard.id }
              : {}),
          },
          shareId
        );
      }

      const shareRef = collection(db, 'shared_boards');
      const data = withoutLinkFields(
        await hydrateBoardMiniApps(dashboard, userId ?? undefined)
      );

      const payload = {
        ...data,
        ...shareConnectionFields(data, false),
        sharedAt: Date.now(),
        createdNonce: crypto.randomUUID(),
        originalAuthor: userId,
        ...(hostDisplayName ? { originalAuthorName: hostDisplayName } : {}),
        ...(intendedMode ? { intendedMode } : {}),
        ...(plcId ? { plcId } : {}),
        ...(linkedCollectionId ? { linkedCollectionId } : {}),
        ...(intendedMode === 'synced' || intendedMode === 'view-only'
          ? { hostDashboardId: dashboard.id }
          : {}),
        participants: {},
        updatedAt: Date.now(),
        updatedBy: userId,
      };
      const seedPicks = async (id: string) => {
        if (!userId || intendedMode === 'copy') return;
        const oldShareId = dashboard.linkedShareId;
        const own = () =>
          ownBoardItemPicks(dashboard.widgets ?? [], userId, true);
        if (oldShareId) {
          const old = await readBoardItemPicks(userId, oldShareId);
          if (dashboard.linkedShareRole !== 'owner') {
            await recordBoardItemPicks(userId, id, old ?? []);
            return;
          }
          await recordBoardItemPicks(
            userId,
            id,
            old ?? (legacyPickFallback ? own() : [])
          );
          return;
        }
        const all = (dashboard.widgets ?? [])
          .map((w) =>
            boardItemPickOf(
              w.type,
              w.config as Record<string, unknown> | undefined
            )
          )
          .filter((k): k is string => !!k);
        await recordBoardItemPicks(userId, id, [...new Set(all)]);
      };
      const startSeed = (id: string) => {
        if (userId) noteBoardItemPicksSeeding(userId, id, seedPicks(id));
      };
      if (shareId) {
        const ref = doc(shareRef, shareId);
        const created = await runTransaction(db, async (tx) => {
          const existing = await tx.get(ref);
          if (!existing.exists()) {
            tx.set(ref, payload);
            return true;
          }
          if (existing.data()?.originalAuthor !== userId) {
            throw Object.assign(
              new Error('Missing or insufficient permissions.'),
              {
                code: 'permission-denied',
              }
            );
          }
          return false;
        });
        if (created) startSeed(shareId);
        return shareId;
      }
      const docRef = await addDoc(shareRef, payload);
      startSeed(docRef.id);
      return docRef.id;
    },
    [userId, legacyPickFallback]
  );

  const shareSubstituteDashboard = useCallback(
    async (params: {
      shareId?: string;
      dashboard: Dashboard;
      expiresAt: number;
      buildingId: string;
      subEmails?: string[];
      driveGrants?: SubstituteShareDriveGrant[];
      sharedRosters?: SubstituteShareRoster[];
      hostDisplayName?: string;
    }): Promise<string> => {
      const {
        dashboard,
        expiresAt,
        buildingId,
        subEmails,
        driveGrants,
        sharedRosters,
        hostDisplayName,
      } = params;

      assertViewAsCanWrite();
      if (usesMockBoards) {
        return mockSharedStore.add({
          ...dashboard,
          originalAuthor: userId,
          ...(hostDisplayName ? { originalAuthorName: hostDisplayName } : {}),
          intendedMode: 'substitute',
          ...(sharedRosters?.length ? { sharedRosters } : {}),
        });
      }

      const shareRef = collection(db, 'shared_boards');
      const data = withoutLinkFields(
        await hydrateBoardMiniApps(
          dashboard,
          userId ?? undefined,
          MAX_HYDRATED_BOARD_BYTES / 2
        )
      );

      const initialState = JSON.parse(
        JSON.stringify(data.widgets ?? [])
      ) as WidgetData[];

      const payload = {
        ...data,
        sharedAt: Date.now(),
        originalAuthor: userId,
        ...(hostDisplayName ? { originalAuthorName: hostDisplayName } : {}),
        intendedMode: 'substitute' as SharedBoardIntendedMode,
        expiresAt,
        buildingId,
        initialState,
        ...(subEmails && subEmails.length > 0 ? { subEmails } : {}),
        ...(driveGrants && driveGrants.length > 0 ? { driveGrants } : {}),
        ...(sharedRosters && sharedRosters.length > 0 ? { sharedRosters } : {}),
        participants: {},
        updatedAt: Date.now(),
        updatedBy: userId,
      };
      if (params.shareId) {
        await setDoc(doc(shareRef, params.shareId), payload);
        return params.shareId;
      }
      const docRef = await addDoc(shareRef, payload);
      return docRef.id;
    },
    [userId]
  );

  const mirrorSharedBoard = useCallback(
    async (
      shareId: string,
      dashboard: Dashboard,
      baseline?: SharedBoardBaseline
    ): Promise<Dashboard | undefined> => {
      if (isViewAsTab) return undefined;
      const withServer = (raw: unknown): Dashboard =>
        baseline && raw
          ? {
              ...dashboard,
              ...mergeSharedBoard(
                dashboard,
                mapSharedDocToDashboard(raw, shareId),
                baseline
              ),
            }
          : dashboard;
      if (usesMockBoards) {
        const written = withServer(mockSharedStore.get(shareId));
        const { triggerClaims: _tc, ...patch } = withoutLinkFields(written);
        mockSharedStore.update(shareId, {
          ...patch,
          ...shareConnectionFields(patch),
          updatedAt: Date.now(),
          updatedBy: userId ?? 'mock',
        });
        return written;
      }

      if (!userId) return undefined;
      const docRef = doc(db, 'shared_boards', shareId);
      const toPatch = (
        raw: Dashboard,
        serverWidgets?: unknown,
        serverMode?: unknown
      ) => {
        const cacheFilled = fillBoardMiniAppsFromCache(raw, userId);
        const board =
          raw.linkedShareRole === 'owner'
            ? cacheFilled
            : fillBoardMiniAppsFromWidgets(cacheFilled, serverWidgets);
        const { triggerClaims: _tc, ...patch } = withoutLinkFields(board);
        return {
          ...patch,
          ...shareConnectionFields(board),
          ...(board.linkedShareRole === 'owner' &&
          (serverMode === 'synced' || serverMode === 'view-only')
            ? { hostDashboardId: board.id }
            : {}),
          updatedAt: Date.now(),
          updatedBy: userId,
        };
      };
      await hydrateBoardMiniApps(dashboard, userId);
      if (!baseline) {
        let serverWidgets: unknown;
        if (
          dashboard.linkedShareRole !== 'owner' &&
          hasSlimMiniApp(fillBoardMiniAppsFromCache(dashboard, userId))
        ) {
          try {
            serverWidgets = (await getDoc(docRef)).data()?.widgets;
          } catch (err) {
            logError('useFirestore.mirrorShareRead', err, { shareId });
          }
        }
        await updateDoc(docRef, toPatch(dashboard, serverWidgets));
        return dashboard;
      }
      try {
        return await runTransaction(db, async (tx) => {
          const snap = await tx.get(docRef);
          const serverData = snap.exists() ? snap.data() : null;
          const written = withServer(serverData);
          tx.update(
            docRef,
            toPatch(written, serverData?.widgets, serverData?.intendedMode)
          );
          return written;
        });
      } catch (err) {
        if (!isOfflineError(err)) throw err;
        await updateDoc(docRef, toPatch(dashboard, baseline.widgets));
        return dashboard;
      }
    },
    [userId]
  );

  const subscribeToSharedBoard = useCallback(
    (
      shareId: string,
      callback: (
        dashboard: SharedBoardSnapshot | null,
        meta?: { pending: boolean; fromCache: boolean }
      ) => void
    ): (() => void) => {
      if (usesMockBoards) {
        return mockSharedStore.subscribe(shareId, (raw) => {
          callback(raw ? mapSharedDocToDashboard(raw, shareId) : null, {
            pending: false,
            fromCache: false,
          });
        });
      }
      const docRef = doc(db, 'shared_boards', shareId);
      let unsubscribe: () => void = () => {
        // no-op until onSnapshot (below) returns the real unsubscribe
      };
      unsubscribe = onSnapshot(
        docRef,
        (snap) => {
          const meta = {
            pending: snap.metadata.hasPendingWrites,
            fromCache: snap.metadata.fromCache,
          };
          if (!snap.exists()) {
            callback(null, meta);
            return;
          }
          callback(mapSharedDocToDashboard(snap.data(), snap.id), meta);
        },
        (err) => {
          console.error('Failed to subscribe to shared board:', err);
          unsubscribe();
          callback(null, { pending: false, fromCache: false });
        }
      );
      return unsubscribe;
    },
    []
  );

  const joinSharedBoard = useCallback(
    async (
      shareId: string,
      role: SharedBoardParticipant['role'],
      displayName?: string
    ): Promise<void> => {
      if (!userId) return;
      const entry: SharedBoardParticipant = {
        role,
        joinedAt: Date.now(),
        ...(displayName ? { displayName } : {}),
      };
      assertViewAsCanWrite();
      if (usesMockBoards) {
        const existing = mockSharedStore.get(shareId);
        if (!existing) return;
        const participants = {
          ...(existing.participants as
            Record<string, SharedBoardParticipant> | undefined),
          [userId]: entry,
        };
        mockSharedStore.update(shareId, { participants });
        return;
      }
      await callShareMembership({
        action: 'joinBoard',
        shareId,
        role,
        ...(displayName ? { displayName } : {}),
      });
    },
    [userId]
  );

  const leaveSharedBoard = useCallback(
    async (shareId: string): Promise<void> => {
      if (!userId) return;
      assertViewAsCanWrite();
      if (usesMockBoards) {
        const existing = mockSharedStore.get(shareId);
        if (!existing) return;
        const participants = {
          ...(existing.participants as
            Record<string, SharedBoardParticipant> | undefined),
        };
        delete participants[userId];
        mockSharedStore.update(shareId, { participants });
        return;
      }
      await callShareMembership({ action: 'leaveBoard', shareId });
    },
    [userId]
  );

  const stopSharingBoard = useCallback(
    async (shareId: string): Promise<void> => {
      assertViewAsCanWrite();
      if (usesMockBoards) {
        mockSharedStore.remove(shareId);
        return;
      }
      const docRef = doc(db, 'shared_boards', shareId);
      await deleteDoc(docRef);
    },
    []
  );

  const loadSharedDashboard = useCallback(
    async (shareId: string): Promise<SharedBoardSnapshot | null> => {
      if (usesMockBoards) {
        const mock = mockSharedStore.get(shareId) ?? null;
        return mock ? mapSharedDocToDashboard(mock, shareId) : null;
      }

      const docRef = doc(db, 'shared_boards', shareId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return mapSharedDocToDashboard(snap.data(), snap.id);
      }
      return null;
    },
    []
  );

  return {
    saveDashboard,
    saveDashboards,
    hasDeferredSave,
    deferredSaveBaseline,
    deleteDashboard,
    subscribeToDashboards,
    shareDashboard,
    shareSubstituteDashboard,
    loadSharedDashboard,
    mirrorSharedBoard,
    subscribeToSharedBoard,
    joinSharedBoard,
    leaveSharedBoard,
    stopSharingBoard,
  };
};
