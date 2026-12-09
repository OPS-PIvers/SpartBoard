// Share with PLC for a whole library folder: the dialog, Copy or Sync, and the Sync pass that keeps synced folders shared.
import React, {
  use,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { DashboardActionsContext } from '@/context/dashboardCanvasStore';
import { DashboardContext } from '@/context/DashboardContextValue';
import { PlcShareTargetModal } from '@/components/plc/PlcShareTargetModal';
import { logError } from '@/utils/logError';
import type { LibraryFolder, LibraryFolderPlcSync, Plc } from '@/types';
import {
  folderSharePlan,
  itemsInFolderTree,
  markShared,
  syncTargets,
  withPlcSync,
  type FolderPlcShareAdapter,
  type FolderShareMode,
} from './folderShare';

export const FOLDER_SHARING_FEATURE = 'library-folder-sharing';
// Waits for a burst of moves or edits to settle before a Sync pass.
const SYNC_DELAY_MS = 1500;

interface Options {
  folders: LibraryFolder[];
  setFolderPlcSync: (
    folderId: string,
    plcSync: LibraryFolderPlcSync[]
  ) => Promise<void>;
  /** The library's own PLC share paths; omit where the library has none. */
  adapter?: FolderPlcShareAdapter;
}

export interface LibraryFolderShare {
  /** Pass to FolderSidebar's `onShareFolder`; undefined hides the menu item. */
  onShareFolder?: (folder: LibraryFolder) => void;
  /** The Share with PLC dialog; render it once beside the library. */
  dialog: React.ReactNode;
}

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

export function useLibraryFolderShare({
  folders,
  setFolderPlcSync,
  adapter,
}: Options): LibraryFolderShare {
  const auth = useContext(AuthContext);
  const enabled =
    adapter != null &&
    auth?.user != null &&
    auth.canAccessFeature?.(FOLDER_SHARING_FEATURE) === true;
  // PLC pages render outside DashboardProvider, where there is nowhere to toast.
  const addToast =
    useContext(DashboardActionsContext)?.addToast ??
    use(DashboardContext)?.addToast;

  const [targetId, setTargetId] = useState<string | null>(null);
  const [mode, setMode] = useState<FolderShareMode>('copy');
  const target = targetId
    ? (folders.find((f) => f.id === targetId) ?? null)
    : null;

  // Shared item ids per PLC, read once and kept current by this hook's own writes.
  const sharedCache = useRef(new Map<string, Map<string, number>>());
  const failedSync = useRef(new Set<string>());
  const syncRunning = useRef(false);
  const syncAgain = useRef(false);
  const [syncTick, setSyncTick] = useState(0);

  // Share passes run one at a time, so a Sync pass and a dialog share never both share an item.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const serial = <T,>(run: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(run, run);
    queue.current = next.catch(() => undefined);
    return next;
  };

  const sharedFor = async (
    a: FolderPlcShareAdapter,
    plc: Plc
  ): Promise<Map<string, number>> => {
    const cached = sharedCache.current.get(plc.id);
    if (cached) return cached;
    const loaded = new Map(await a.loadShared(plc));
    sharedCache.current.set(plc.id, loaded);
    return loaded;
  };

  /** Shares new items and pushes newer edits; resolves to the titles that failed. */
  const sharePass = async (
    a: FolderPlcShareAdapter,
    plc: Plc,
    itemIds: ReadonlySet<string>,
    pushEdits: boolean
  ): Promise<{ shared: number; failedIds: string[]; failed: string[] }> => {
    const shared = await sharedFor(a, plc);
    const items = a.items.filter((i) => itemIds.has(i.id));
    const plan = folderSharePlan(items, shared, pushEdits && !!a.update);
    const failedIds = plan.toShare.length
      ? await a.share(plan.toShare, plc)
      : [];
    if (plan.toUpdate.length && a.update) {
      failedIds.push(...(await a.update(plan.toUpdate, plc)));
    }
    markShared(
      shared,
      [...plan.toShare, ...plan.toUpdate].filter(
        (id) => !failedIds.includes(id)
      )
    );
    const titleOf = new Map(items.map((i) => [i.id, i.title || 'Untitled']));
    return {
      shared: plan.toShare.filter((id) => !failedIds.includes(id)).length,
      failedIds,
      failed: failedIds.map((id) => titleOf.get(id) ?? 'Untitled'),
    };
  };

  const syncKey = useMemo(() => {
    if (!enabled || !adapter) return '';
    const plcIds = new Set(adapter.plcs.map((p) => p.id));
    const parts: string[] = [];
    for (const [plcId, items] of syncTargets(folders, adapter.items, plcIds)) {
      for (const item of items)
        parts.push(`${plcId}:${item.id}:${item.updatedAt ?? 0}`);
    }
    return parts.sort().join('|');
  }, [enabled, adapter, folders]);

  const runSync = useEffectEvent(async () => {
    if (!enabled || !adapter) return;
    if (syncRunning.current) {
      syncAgain.current = true;
      return;
    }
    syncRunning.current = true;
    try {
      await serial(async () => {
        const byId = new Map(adapter.plcs.map((p) => [p.id, p]));
        const targets = syncTargets(
          folders,
          adapter.items,
          new Set(byId.keys())
        );
        for (const [plcId, items] of targets) {
          const plc = byId.get(plcId);
          if (!plc) continue;
          const ids = new Set(
            items
              .map((i) => i.id)
              .filter((id) => !failedSync.current.has(`${plcId}:${id}`))
          );
          if (ids.size === 0) continue;
          try {
            const { failedIds } = await sharePass(adapter, plc, ids, true);
            for (const id of failedIds)
              failedSync.current.add(`${plcId}:${id}`);
          } catch (err) {
            logError('useLibraryFolderShare.sync', err, { plcId });
          }
        }
      });
    } finally {
      syncRunning.current = false;
      // A change that landed mid-pass gets its own pass with fresh data.
      if (syncAgain.current) {
        syncAgain.current = false;
        setSyncTick((t) => t + 1);
      }
    }
  });

  useEffect(() => {
    if (!syncKey) return;
    const timer = setTimeout(() => void runSync(), SYNC_DELAY_MS);
    return () => clearTimeout(timer);
  }, [syncKey, syncTick]);

  if (!enabled || !adapter) return { dialog: null };

  const onShareFolder = (folder: LibraryFolder) => {
    if (adapter.plcs.length === 0) {
      addToast?.('Join a PLC to share with teammates.', 'info');
      return;
    }
    setMode((folder.plcSync?.length ?? 0) > 0 ? 'sync' : 'copy');
    setTargetId(folder.id);
  };

  const confirm = async (plcId: string) => {
    if (!target) return;
    const plc = adapter.plcs.find((p) => p.id === plcId);
    if (!plc) throw new Error('That PLC is no longer available.');
    const inFolder = itemsInFolderTree(target.id, folders, adapter.items);
    let result: { shared: number; failed: string[] };
    try {
      result = await serial(() =>
        sharePass(
          adapter,
          plc,
          new Set(inFolder.map((i) => i.id)),
          mode === 'sync'
        )
      );
    } catch (err) {
      logError('useLibraryFolderShare.share', err, { plcId });
      throw new Error(`Could not share. ${errorText(err)}`, { cause: err });
    }
    if (mode === 'sync') {
      await setFolderPlcSync(
        target.id,
        withPlcSync(target.plcSync, plc.id, true)
      );
    }
    if (result.failed.length > 0) {
      if (result.shared > 0) {
        addToast?.(
          `Shared ${result.shared} of ${result.shared + result.failed.length} items with ${plc.name}.`,
          'warning'
        );
      }
      throw new Error(
        `Could not share ${result.failed.join(', ')}. Try again.`
      );
    }
    addToast?.(
      mode === 'sync'
        ? `"${target.name}" syncs with ${plc.name}.`
        : result.shared === 0
          ? `Everything in "${target.name}" is already shared with ${plc.name}.`
          : `Shared ${result.shared} ${result.shared === 1 ? 'item' : 'items'} with ${plc.name}.`,
      'success'
    );
    setTargetId(null);
  };

  const stopSync = async (plcId: string) => {
    if (!target) return;
    await setFolderPlcSync(
      target.id,
      withPlcSync(target.plcSync, plcId, false)
    );
    const name = adapter.plcs.find((p) => p.id === plcId)?.name ?? 'the PLC';
    addToast?.(
      `"${target.name}" stopped syncing with ${name}. Shared items stay shared.`,
      'success'
    );
  };

  const dialog = target ? (
    <PlcShareTargetModal
      plcs={adapter.plcs}
      quizTitle={target.name}
      onConfirm={confirm}
      onClose={() => setTargetId(null)}
      folder={{
        mode,
        onModeChange: setMode,
        itemCount: itemsInFolderTree(target.id, folders, adapter.items).length,
        syncedPlcIds: (target.plcSync ?? []).map((s) => s.plcId),
        onStopSync: stopSync,
      }}
    />
  ) : null;

  return { onShareFolder, dialog };
}
