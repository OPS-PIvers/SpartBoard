import { clearMiniAppLibraryCache } from '@/utils/hydrateMiniAppHtml';
import { useCallback, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type { GlobalMiniAppItem, MiniAppItem } from '@/types';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { useFolders } from '@/hooks/useFolders';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { sandboxMiniAppWrite } from '@/hooks/useTourSandboxed';
import { isTourSandboxActive } from '@/utils/tourSandbox';
import { logError } from '@/utils/logError';
import { shareMiniApp } from '@/utils/miniAppShare';
import { isDriveHtml, loadMiniAppHtml } from '@/utils/miniAppHtmlFile';
import { stampSubmitCheck } from '@/utils/miniAppSubmitCheck';
import { useMiniAppHtmlStore } from '@/hooks/useMiniAppHtmlStore';
import { useMiniAppSlimCopies } from '@/hooks/useMiniAppSlimCopies';
import { withoutClaudeReview } from '@/utils/claudeReview';
import { buildMiniAppExportFilename } from '../exportFilename';
import { createMiniAppImportAdapter } from '../adapters/miniAppImportAdapter';

type AddToast = DashboardContextValue['addToast'];

const frontOrder = (library: readonly MiniAppItem[]) =>
  library.length > 0
    ? library.reduce((min, a) => Math.min(min, a.order ?? 0), 0) - 1
    : 0;

export function useMiniAppLibrary({
  library,
  realLibrary,
  addToast,
}: {
  library: MiniAppItem[];
  realLibrary: MiniAppItem[];
  addToast: AddToast;
}) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [savingGlobalId, setSavingGlobalId] = useState<string | null>(null);
  const { folders, moveItem } = useFolders(uid, 'miniapp');
  const storeHtml = useMiniAppHtmlStore();
  const slimCopiesOn = useMiniAppSlimCopies();

  const newApp = (): MiniAppItem => ({
    id: crypto.randomUUID(),
    title: '',
    html: '',
    createdAt: Date.now(),
    order: frontOrder(library),
  });

  const appDelete = useLibraryDelete<MiniAppItem>({
    noun: LIBRARY_ITEM_NOUNS.miniApp,
    titleOf: (app) => app.title,
    detail: (apps) =>
      !slimCopiesOn
        ? undefined
        : apps.length === 1
          ? 'Boards that use this app may stop running it.'
          : 'Boards that use these apps may stop running them.',
    remove: async (app) => {
      if (!uid) throw new Error('Not signed in.');
      if (!sandboxMiniAppWrite(app, realLibrary, true))
        await deleteDoc(doc(db, 'users', uid, 'miniapps', app.id));
    },
    addToast,
    onError: (err) => console.error(err),
  });

  const appDuplicate = useLibraryDuplicate({
    duplicate: async (app: MiniAppItem): Promise<MiniAppItem> => {
      if (!uid) throw new Error('Not signed in.');
      const copy: MiniAppItem = {
        ...app,
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(app.title),
        createdAt: Date.now(),
        order: frontOrder(library),
      };
      if (!sandboxMiniAppWrite(copy, realLibrary))
        await setDoc(doc(db, 'users', uid, 'miniapps', copy.id), copy);
      return copy;
    },
    addToast,
    onError: (err, app) =>
      logError('MiniAppWidget.handleDuplicate', err, {
        userId: uid,
        sourceAppId: app.id,
      }),
  });

  const saveApp = async (updated: MiniAppItem) => {
    if (!uid) throw new Error('Not authenticated');
    const existing = library.find((a) => a.id === updated.id);
    const appData: MiniAppItem = await storeHtml(
      stampSubmitCheck({
        ...withoutClaudeReview(updated),
        createdAt: existing?.createdAt ?? updated.createdAt,
        order: existing?.order ?? updated.order ?? 0,
      })
    );
    if (!sandboxMiniAppWrite(appData, realLibrary))
      await setDoc(doc(db, 'users', uid, 'miniapps', appData.id), appData);
    clearMiniAppLibraryCache();
    if (!existing) addToast('App created!', 'success');
  };

  const reorder = useCallback(
    async (nextOrderedIds: string[]) => {
      if (!uid || isTourSandboxActive()) return;
      const byId = new Map(library.map((a) => [a.id, a]));
      const orderedIdSet = new Set(nextOrderedIds);
      const reordered: MiniAppItem[] = [];
      for (const id of nextOrderedIds) {
        const app = byId.get(id);
        if (app) reordered.push(app);
      }
      for (const app of library) {
        if (!orderedIdSet.has(app.id)) reordered.push(app);
      }
      const batch = writeBatch(db);
      reordered.forEach((app, index) => {
        batch.set(doc(db, 'users', uid, 'miniapps', app.id), {
          ...app,
          order: index,
        });
      });
      try {
        await batch.commit();
      } catch (err) {
        console.error('Failed to save reorder', err);
        addToast('Failed to save order', 'error');
      }
    },
    [library, uid, addToast]
  );

  const saveGlobalToLibrary = async (app: GlobalMiniAppItem) => {
    if (!uid) return;
    if (library.some((a) => a.title === app.title && a.html === app.html)) {
      addToast('App is already in your library', 'info');
      return;
    }
    setSavingGlobalId(app.id);
    try {
      const id = crypto.randomUUID() as string;
      const appData: MiniAppItem = stampSubmitCheck({
        id,
        title: app.title,
        html: app.html,
        createdAt: Date.now(),
        order: library.length,
      });
      if (!sandboxMiniAppWrite(appData, realLibrary))
        await setDoc(
          doc(collection(db, 'users', uid, 'miniapps'), id),
          appData
        );
      addToast(`"${app.title}" added to your library`, 'success');
    } catch (err) {
      console.error(err);
      addToast('Failed to save app', 'error');
    } finally {
      setSavingGlobalId(null);
    }
  };

  const share = async (app: MiniAppItem) => {
    if (!uid) return;
    let url: string;
    try {
      url = await shareMiniApp(uid, app);
    } catch (err) {
      logError('MiniAppWidget.handleShare', err, { appId: app.id });
      addToast("Couldn't create a share link. Try again.", 'error');
      return;
    }
    await copyLinkWithToast(url, addToast, {
      success: 'Share link copied.',
      failure: `Share link: ${url}`,
      failureType: 'info',
    });
  };

  const downloadLibrary = async () => {
    const missing: string[] = [];
    const apps = await Promise.all(
      library.map(async (app) => {
        if (!isDriveHtml(app) || !app.htmlFile) return app;
        try {
          const { htmlFile: _drive, ...inline } = app;
          return { ...inline, html: await loadMiniAppHtml(app.htmlFile) };
        } catch (err) {
          logError('MiniAppWidget.exportLibrary', err, { appId: app.id });
          missing.push(app.title);
          return app;
        }
      })
    );
    const blob = new Blob([JSON.stringify(apps, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildMiniAppExportFilename();
    a.click();
    URL.revokeObjectURL(url);
    if (missing.length)
      addToast(
        `Library exported without the code for: ${missing.join(', ')}.`,
        'error'
      );
    else addToast('Library exported successfully', 'success');
  };

  const exportLibrary = () => {
    void downloadLibrary();
  };

  const moveToFolder = async (appId: string, folderId: string | null) => {
    try {
      await moveItem(appId, folderId);
      addToast('Folder updated.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to update folder',
        'error'
      );
    }
  };

  const importAdapter = useMemo(
    () => (uid ? createMiniAppImportAdapter(uid, storeHtml) : null),
    [uid, storeHtml]
  );

  return {
    newApp,
    saveApp,
    appDelete,
    slimCopiesOn,
    appDuplicate,
    reorder,
    saveGlobalToLibrary,
    savingGlobalId,
    share,
    exportLibrary,
    folders,
    moveToFolder,
    importAdapter,
  };
}
