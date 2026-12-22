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
  syncTargets,
  withPlcSync,
  type FolderPlcShareAdapter,
  type FolderShareMode,
} from './folderShare';
import { publishFolderLink, type FolderLinkAdapter } from './folderLink';
import { withFolderSyncLock } from './folderSyncLock';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';

const SYNC_DELAY_MS = 1500;
const LOCKED_RETRY_MS = 15_000;
const SHARE_LOCK_WAIT_MS = 30_000;

interface Options {
  folders: LibraryFolder[];
  setFolderPlcSync: (
    folderId: string,
    plcSync: LibraryFolderPlcSync[]
  ) => Promise<void>;
  adapter?: FolderPlcShareAdapter;
  link?: FolderLinkAdapter;
}

export interface LibraryFolderShare {
  onShareFolder?: (folder: LibraryFolder) => void;
  onCopyFolderLink?: (folder: LibraryFolder) => void;
  sidebarProps: Pick<LibraryFolderShare, 'onShareFolder' | 'onCopyFolderLink'>;
  dialog: React.ReactNode;
}

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

export function useLibraryFolderShare({
  folders,
  setFolderPlcSync,
  adapter,
  link,
}: Options): LibraryFolderShare {
  const auth = useContext(AuthContext);
  const uid = auth?.user?.uid;
  const enabled = adapter != null && uid != null;
  const addToast =
    useContext(DashboardActionsContext)?.addToast ??
    use(DashboardContext)?.addToast;

  const [targetId, setTargetId] = useState<string | null>(null);
  const [mode, setMode] = useState<FolderShareMode>('copy');
  const target = targetId
    ? (folders.find((f) => f.id === targetId) ?? null)
    : null;

  const failedSync = useRef(new Set<string>());
  const toastedPlcs = useRef(new Set<string>());
  const syncRunning = useRef(false);
  const syncAgain = useRef(false);
  const [syncTick, setSyncTick] = useState(0);
  const nextSyncDelay = useRef(SYNC_DELAY_MS);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const serial = <T,>(run: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(run, run);
    queue.current = next.catch(() => undefined);
    return next;
  };

  const sharePass = async (
    a: FolderPlcShareAdapter,
    plc: Plc,
    itemIds: ReadonlySet<string>,
    fromSync: boolean
  ): Promise<{ shared: number; failedIds: string[]; failed: string[] }> => {
    const shared = await a.loadShared(plc, fromSync, itemIds);
    const items = a.items.filter((i) => itemIds.has(i.id));
    const plan = folderSharePlan(items, shared, fromSync && !!a.update);
    const failedIds = plan.toShare.length
      ? await a.share(plan.toShare, plc)
      : [];
    if (plan.toUpdate.length && a.update) {
      failedIds.push(...(await a.update(plan.toUpdate, plc)));
    }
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
      const pass = async () => {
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
            const { failedIds, failed } = await sharePass(
              adapter,
              plc,
              ids,
              true
            );
            for (const id of failedIds)
              failedSync.current.add(`${plcId}:${id}`);
            if (failed.length > 0) {
              addToast?.(
                `Could not share ${failed.join(', ')}. Try again.`,
                'error'
              );
            }
          } catch (err) {
            logError('useLibraryFolderShare.sync', err, { plcId });
            if (toastedPlcs.current.has(plcId)) continue;
            toastedPlcs.current.add(plcId);
            const titles = items
              .filter((i) => ids.has(i.id))
              .map((i) => i.title || 'Untitled');
            addToast?.(
              `Could not share ${titles.join(', ')}. Try again.`,
              'error'
            );
          }
        }
      };
      const locked = await serial(() =>
        withFolderSyncLock(uid, adapter.lockScope, pass)
      );
      if (!locked.ran) {
        nextSyncDelay.current = LOCKED_RETRY_MS;
        syncAgain.current = true;
      }
    } finally {
      syncRunning.current = false;
      if (syncAgain.current) {
        syncAgain.current = false;
        setSyncTick((t) => t + 1);
      }
    }
  });

  useEffect(() => {
    if (!syncKey) return;
    const timer = setTimeout(() => void runSync(), nextSyncDelay.current);
    nextSyncDelay.current = SYNC_DELAY_MS;
    return () => clearTimeout(timer);
  }, [syncKey, syncTick]);

  const linkBusy = useRef(false);
  const onCopyFolderLink =
    link && uid
      ? (folder: LibraryFolder) => {
          if (linkBusy.current) return;
          linkBusy.current = true;
          addToast?.(`Creating a link to "${folder.name}".`, 'info');
          void publishFolderLink(uid, link, folder, folders)
            .then(async ({ url, failed, skipped }) => {
              const copied = await copyLinkWithToast(
                url,
                (msg, type) => addToast?.(msg, type),
                {
                  success: `Link copied. It adds a copy of "${folder.name}" to their library.`,
                  failure: 'Could not copy the link.',
                  failureType: 'error',
                }
              );
              const leftOut = [...failed, ...skipped];
              if (copied && leftOut.length > 0) {
                addToast?.(
                  `The link leaves out ${leftOut.join(', ')}.`,
                  'warning'
                );
              }
            })
            .catch((err: unknown) => {
              logError('useLibraryFolderShare.link', err, {
                folderId: folder.id,
              });
              addToast?.(errorText(err), 'error');
            })
            .finally(() => {
              linkBusy.current = false;
            });
        }
      : undefined;

  if (!enabled || !adapter) {
    return {
      onCopyFolderLink,
      sidebarProps: { onCopyFolderLink },
      dialog: null,
    };
  }

  const onShareFolder = (folder: LibraryFolder) => {
    if (adapter.plcs.length === 0 && !folder.plcSync?.length) {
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
    failedSync.current.clear();
    let result: { shared: number; failed: string[] };
    try {
      const locked = await serial(() =>
        withFolderSyncLock(
          uid,
          adapter.lockScope,
          () =>
            sharePass(
              adapter,
              plc,
              new Set(inFolder.map((i) => i.id)),
              mode === 'sync'
            ),
          SHARE_LOCK_WAIT_MS
        )
      );
      if (!locked.ran) throw new Error('Try again.');
      result = locked.value;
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

  return {
    onShareFolder,
    onCopyFolderLink,
    sidebarProps: { onShareFolder, onCopyFolderLink },
    dialog,
  };
}
