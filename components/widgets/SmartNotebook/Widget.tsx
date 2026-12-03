import React, { useState, useEffect, useEffectEvent, useRef } from 'react';
import { useDashboard } from '@/context/useDashboard';
import {
  WidgetData,
  SmartNotebookConfig,
  NotebookItem,
  NotebookObjectLink,
  NotebookSection,
  PlacedNotebookAsset,
} from '@/types';
import {
  createPlacedAsset,
  updatePlacedAsset as updatePlacedAssetIn,
  removePlacedAsset as removePlacedAssetIn,
  remapPlacedAssetPages,
} from '@/utils/notebookPlacedAssets';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useStorage } from '@/hooks/useStorage';
import { copyText } from '@/utils/copyText';
import { useNotebookSharing } from '@/hooks/useNotebookSharing';
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  getDoc,
  query,
  orderBy,
  arrayUnion,
  runTransaction,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { NotebookTooLargeError } from '@/utils/notebookParser';
import {
  importNotebookFile,
  formatImportSummary,
} from '@/utils/notebookImport';
import { uploadParsedNotebook } from '@/utils/notebookUpload';
import {
  insertBlankPage,
  deletePage,
  movePage,
  canMovePage,
  clampPageIndex,
  blankPageSvg,
  toggleHiddenPage,
  normalizeHiddenPages,
  visiblePageIndices,
  PageListState,
} from '@/utils/notebookPages';

import { Book } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useSubShareNotebook } from './useSubShareNotebook';
import {
  useSharedBoardItem,
  useSharedBoardItemPublisher,
} from '@/hooks/useSharedBoardItem';
import {
  contentVersion,
  type SharedBoardNotebookPayload,
} from '@/utils/sharedBoardItems';
import { useBoardLinkedShareId } from '@/context/boardLinkedShare';

import { Library } from './components/Library';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { UNIVERSAL_IMPORT_FEATURE } from '@/utils/import/contract';
import { pageSourceKind, readPageSource } from '@/utils/import/pageImages';
import { ImportWizard } from '@/components/common/library/importer';
import {
  takeImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import type { ImportParseResult } from '@/components/common/library/types';
import {
  createNotebookSlidesImportAdapter,
  readNotebookSlides,
  type NotebookSlidesImport,
} from './adapters/notebookSlidesImportAdapter';
import { Viewer } from './components/Viewer';
import { PageEditorOverlay } from './components/PageEditorOverlay';
import { NOTEBOOK_ASSET_MIME } from './components/PageCanvas';

type NotebookLike = Pick<NotebookItem, 'id' | 'pageUrls' | 'pagePaths'>;

export const SmartNotebookWidget: React.FC<{
  widget: WidgetData;
  isActive?: boolean;
}> = ({ widget, isActive = true }) => {
  const { updateWidget, addToast } = useDashboard();
  const { user, canAccessFeature } = useAuth();
  const { showConfirm, showPrompt } = useDialog();
  const { driveService } = useGoogleDrive();
  const slidesImportOn =
    canAccessFeature(UNIVERSAL_IMPORT_FEATURE) &&
    canAccessFeature('import-notebook');
  // A PDF or deck already read into pages, waiting in the import review.
  const [slidesReview, setSlidesReview] =
    useState<ImportParseResult<NotebookSlidesImport> | null>(null);
  // Every page preview made for the review, including re-reads after Back.
  const slidesPreviewUrlsRef = useRef<string[]>([]);
  const slidesPreviewUrl = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    slidesPreviewUrlsRef.current.push(url);
    return url;
  };
  const revokeSlidesPreviews = () => {
    slidesPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    slidesPreviewUrlsRef.current = [];
  };
  // Object URLs are a browser resource; free any left when the widget goes away.
  useEffect(() => {
    const urls = slidesPreviewUrlsRef;
    return () => urls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const { uploadFile, deleteFile } = useStorage();
  const { shareNotebook } = useNotebookSharing();
  const config = widget.config as SmartNotebookConfig;
  const { activeNotebookId } = config;
  const displayMode = config.libraryDisplayMode ?? 'cards';
  const shared = useSubShareNotebook(activeNotebookId);

  const [notebooks, setNotebooks] = useState<NotebookItem[]>([]);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [isImporting, setIsImporting] = useState(false);
  const [showAssets, setShowAssets] = useState(false);
  // Open notebooks in edit mode by default — matches SMART Notebook's flow
  // (teachers edit, then optionally switch to a present view).
  const [presentMode, setPresentMode] = useState(false);
  // Pages with an in-flight save. Drives the editor's "Saving…" indicator.
  const [savingPages, setSavingPages] = useState<Set<number>>(new Set());
  const [saveErrorPage, setSaveErrorPage] = useState<number | null>(null);
  const [isPageOp, setIsPageOp] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Per-page cache of locally-edited SVGs. Lives in a ref because PageEditor's
  // onChange fires on every stroke — promoting these to state would re-render
  // the whole widget tree on each keystroke. Reset when the active notebook
  // changes (see the "adjusting state during rendering" block below).
  const editedSvgsRef = useRef<Map<number, string>>(new Map());
  // Edits whose upload failed, keyed by page path so page ops can't move them to another page.
  const failedEditsRef = useRef<
    Map<string, { svg: string; notebookId: string }>
  >(new Map());
  // Pending autosave timer. Cleared (and flushed immediately) on page nav,
  // present-mode toggle, and close — so jumping pages never loses edits.
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Page the pending autosave timer will save; only meaningful while the timer is set.
  const pendingAutosavePageRef = useRef<number | null>(null);
  // In-flight page-content uploads, keyed by nothing (just tracked as a set of
  // promises). A debounced autosave that has already *started* (its timer fired
  // and was cleared, so cancelPending/flushPending can no longer see it) must
  // still be awaited before a structural page op writes the page list —
  // otherwise its updateDoc can resolve AFTER the op's and overwrite the
  // reordered/inserted/deleted pageUrls/pagePaths with the pre-op snapshot
  // (resurrecting a deleted page or undoing a shift). See awaitInFlightSaves.
  const inFlightSavesRef = useRef<Set<Promise<void>>>(new Set());

  // Fetch notebooks from Firestore.
  // The subscription is gated on `isActive`: when the host Board is hidden by
  // the LRU cache we unsubscribe to avoid listener proliferation. Local state
  // retains the last-known list; it refreshes on the next snapshot after the
  // Board becomes active again — an acceptable trade-off vs. keeping an open
  // Firestore connection for every mounted-but-hidden Board.
  useEffect(() => {
    if (!user || !isActive || shared.active) return;
    const q = query(
      collection(db, 'users', user.uid, 'notebooks'),
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const items = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: (data.title as string) ?? 'Untitled',
          pageUrls: (data.pageUrls as string[]) ?? [],
          pagePaths: (data.pagePaths as string[]) ?? [],
          assetUrls: (data.assetUrls as string[]) ?? [],
          createdAt: (data.createdAt as number) ?? 0,
          sections: data.sections as NotebookSection[] | undefined,
          objectLinks: data.objectLinks as NotebookObjectLink[] | undefined,
          hiddenPages: data.hiddenPages as number[] | undefined,
        };
      });
      setNotebooks(items);
      setLibraryLoaded(true);
    });
    return () => unsubscribe();
  }, [user, isActive, shared.active]);

  // Derive active notebook directly — no redundant state
  const ownNotebook = React.useMemo(
    () => notebooks.find((n) => n.id === activeNotebookId) ?? null,
    [notebooks, activeNotebookId]
  );
  // On a Synced or View-Only board the open notebook may be another member's.
  const ownNotebookView = React.useMemo(
    () =>
      ownNotebook && !shared.active
        ? { ...ownNotebook, pagePaths: [] as string[] }
        : null,
    [ownNotebook, shared.active]
  );
  const ownNotebookVersion = React.useMemo(
    () => (ownNotebookView ? contentVersion(ownNotebookView) : null),
    [ownNotebookView]
  );
  useSharedBoardItemPublisher<SharedBoardNotebookPayload>({
    kind: 'notebook',
    itemId: isActive ? ownNotebookView?.id : null,
    title: ownNotebookView?.title ?? '',
    version: ownNotebookVersion,
    build: () => Promise.resolve({ notebook: ownNotebookView as NotebookItem }),
    stampedOwnerUid: config.activeNotebookOwnerUid,
    stampOwner: (uid) =>
      updateWidget(widget.id, { config: { activeNotebookOwnerUid: uid } }),
  });
  const boardItem = useSharedBoardItem<SharedBoardNotebookPayload>(
    'notebook',
    config.activeNotebookOwnerUid,
    shared.active || ownNotebook || !libraryLoaded ? null : activeNotebookId
  );
  const onBoard = boardItem.status === 'foreign';
  const boardShareId = useBoardLinkedShareId();
  const activeNotebook = shared.active
    ? shared.notebook
    : onBoard
      ? (boardItem.item?.payload.notebook ?? null)
      : ownNotebook;

  // Side effect: clear stale activeNotebookId from config when its notebook is deleted
  useEffect(() => {
    // On a shared board the notebook may be another member's, and clearing it would close it for everyone.
    if (shared.active || boardShareId) return;
    if (activeNotebookId && notebooks.length > 0 && !activeNotebook) {
      updateWidget(widget.id, {
        config: { ...config, activeNotebookId: null },
      });
    }
  }, [
    activeNotebookId,
    activeNotebook,
    notebooks.length,
    widget.id,
    updateWidget,
    config,
    shared.active,
    boardShareId,
  ]);

  // Clamp currentPage when the active notebook changes or page count shrinks.
  // Uses React's "adjusting state during rendering" pattern instead of useEffect
  // to avoid the circular dependency (currentPage was in its own effect's deps).
  const pageCount = activeNotebook?.pageUrls.length ?? 0;
  const [prevNotebookId, setPrevNotebookId] = useState(activeNotebookId);
  const [prevPageCount, setPrevPageCount] = useState(pageCount);
  const [switchFlush, setSwitchFlush] = useState<{
    notebook: NotebookLike;
    edits: [number, string][];
  } | null>(null);

  if (activeNotebookId !== prevNotebookId) {
    setPrevNotebookId(activeNotebookId);
    setPrevPageCount(pageCount);
    const firstVisible =
      visiblePageIndices(pageCount, activeNotebook?.hiddenPages)[0] ?? 0;
    if (currentPage !== firstVisible) {
      setCurrentPage(firstVisible);
    }
    // Switching notebooks must drop in-memory edits for the previous one and
    // land in edit mode again — anything else either leaks edits across
    // notebooks or surprises the teacher with "present" on a fresh open.
    /* eslint-disable react-hooks/refs -- only an edit whose autosave never started is unsaved */
    const pendingPage = autosaveTimerRef.current
      ? pendingAutosavePageRef.current
      : null;
    const pendingSvg =
      pendingPage !== null ? editedSvgsRef.current.get(pendingPage) : null;
    const unsaved: [number, string][] =
      pendingPage !== null && pendingSvg ? [[pendingPage, pendingSvg]] : [];
    const previous = notebooks.find((n) => n.id === prevNotebookId) ?? null;
    for (const [path, { svg, notebookId }] of failedEditsRef.current) {
      const page = previous?.pagePaths?.indexOf(path) ?? -1;
      if (
        notebookId === prevNotebookId &&
        page >= 0 &&
        !unsaved.some(([p]) => p === page)
      )
        unsaved.push([page, svg]);
    }
    if (unsaved.length > 0 && previous) {
      setSwitchFlush({ notebook: previous, edits: unsaved });
    }
    /* eslint-enable react-hooks/refs */
    // eslint-disable-next-line react-hooks/refs -- drops edits while adjusting state on notebook switch
    editedSvgsRef.current = new Map();
    // eslint-disable-next-line react-hooks/refs -- drops edits while adjusting state on notebook switch
    failedEditsRef.current = new Map();
    // eslint-disable-next-line react-hooks/refs -- drops edits while adjusting state on notebook switch
    if (autosaveTimerRef.current) {
      // eslint-disable-next-line react-hooks/refs -- drops edits while adjusting state on notebook switch
      clearTimeout(autosaveTimerRef.current);
      // eslint-disable-next-line react-hooks/refs -- drops edits while adjusting state on notebook switch
      autosaveTimerRef.current = null;
    }
    if (savingPages.size > 0) setSavingPages(new Set());
    if (saveErrorPage !== null) setSaveErrorPage(null);
    if (presentMode) setPresentMode(false);
  } else if (pageCount !== prevPageCount) {
    setPrevPageCount(pageCount);
    if (prevPageCount === 0 && currentPage === 0) {
      // Notebook data just finished loading (async Firestore snapshot) for a
      // notebook that was already active on mount — land on its first
      // visible page instead of assuming page 0 (which may be hidden).
      const firstVisible =
        visiblePageIndices(pageCount, activeNotebook?.hiddenPages)[0] ?? 0;
      if (currentPage !== firstVisible) {
        setCurrentPage(firstVisible);
      }
    } else {
      const clamped = clampPageIndex(currentPage, pageCount);
      if (clamped !== currentPage) {
        setCurrentPage(clamped);
      }
    }
  }

  // Admin storage limit, 50MB when unset; 0 means no limit.
  const refuseOversize = (file: File): boolean => {
    const rawLimit = config?.storageLimitMb;
    const parsedLimit =
      typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? rawLimit : 50;
    const limitMb = Math.max(0, parsedLimit);
    if (limitMb === 0 || file.size <= limitMb * 1024 * 1024) return false;
    addToast(`File is too large (max ${limitMb}MB)`, 'error');
    return true;
  };

  // Slides handed over by Import open the same review as the library's Import.
  const importHandoff = useImportHandoff(widget.id);
  const readHandedSlides = useEffectEvent(async (file: File) => {
    if (refuseOversize(file)) return;
    setIsImporting(true);
    try {
      setSlidesReview(
        await readNotebookSlides(
          file,
          (f) => readPageSource(f, { drive: driveService }),
          slidesPreviewUrl
        )
      );
    } catch (err) {
      console.error(err);
      addToast(
        err instanceof Error ? err.message : 'Failed to import these slides',
        'error'
      );
    } finally {
      setIsImporting(false);
    }
  });
  useEffect(() => {
    if (importHandoff?.target !== 'notebook') return;
    const file = takeImportHandoff(widget.id)?.source.file;
    if (file && pageSourceKind(file))
      void Promise.resolve(file).then(readHandedSlides);
  }, [importHandoff, widget.id]);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    if (refuseOversize(file)) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsImporting(true);
    if (slidesImportOn && pageSourceKind(file)) {
      try {
        setSlidesReview(
          await readNotebookSlides(
            file,
            (f) => readPageSource(f, { drive: driveService }),
            slidesPreviewUrl
          )
        );
      } catch (err) {
        console.error(err);
        addToast(
          err instanceof Error ? err.message : 'Failed to import these slides',
          'error'
        );
      } finally {
        setIsImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
      return;
    }
    try {
      const { parsed, summary } = await importNotebookFile(file);
      const notebook = await uploadParsedNotebook(user.uid, parsed, {
        uploadFile,
        deleteFile,
      });
      addToast(formatImportSummary(summary), 'success');

      // Auto-select
      updateWidget(
        widget.id,
        {
          config: { ...config, activeNotebookId: notebook.id },
        },
        { pickItem: true }
      );
    } catch (err) {
      console.error(err);
      if (err instanceof NotebookTooLargeError) {
        const openConverter = await showConfirm(
          `This notebook is ${err.sizeMb}MB — too large to import directly. ` +
            `Open the SpartBoard Converter to shrink it (it runs right in your ` +
            `browser, nothing is uploaded), then import the smaller .spartnb file.`,
          {
            title: 'This file is too large',
            variant: 'warning',
            confirmLabel: 'Open Converter',
            cancelLabel: 'Cancel',
          }
        );
        if (openConverter) {
          window.open('/convert', '_blank', 'noopener,noreferrer');
        }
      } else {
        addToast('Failed to import notebook', 'error');
      }
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!user) return;
    const confirmed = await showConfirm('Delete this notebook?', {
      title: 'Delete Notebook',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (confirmed) {
      try {
        const notebookToDelete = notebooks.find((n) => n.id === id);
        if (notebookToDelete) {
          // Cleanup storage
          // Use direct URLs/Paths for deletion as they are most robust
          const deletePromises = (
            notebookToDelete.pagePaths || notebookToDelete.pageUrls
          ).map((pathOrUrl) =>
            deleteFile(pathOrUrl).catch((err) => {
              console.error('Failed to delete notebook page file:', err);
            })
          );
          await Promise.all(deletePromises);

          if (notebookToDelete.assetUrls) {
            const assetDeletePromises = notebookToDelete.assetUrls.map((url) =>
              deleteFile(url).catch((err) => {
                console.error('Failed to delete notebook asset file:', err);
              })
            );
            await Promise.all(assetDeletePromises);
          }
        }

        if (activeNotebookId === id && autosaveTimerRef.current) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        await deleteDoc(doc(db, 'users', user.uid, 'notebooks', id));
        // Strip the deleted notebook's placed assets so they don't linger in
        // the dashboard config forever (they're keyed by notebookId and would
        // otherwise accumulate as dead entries).
        const hadPlacedAssets = (config.placedAssets ?? []).some(
          (a) => a.notebookId === id
        );
        if (activeNotebookId === id || hadPlacedAssets) {
          updateWidget(widget.id, {
            config: {
              ...config,
              ...(hadPlacedAssets
                ? {
                    placedAssets: (config.placedAssets ?? []).filter(
                      (a) => a.notebookId !== id
                    ),
                  }
                : {}),
              ...(activeNotebookId === id ? { activeNotebookId: null } : {}),
            },
          });
        }
        addToast('Notebook deleted', 'success');
      } catch (err) {
        console.error('Failed to delete notebook', err);
        addToast('Failed to delete notebook', 'error');
      }
    }
  };

  const handleSelect = (id: string) => {
    updateWidget(
      widget.id,
      { config: { ...config, activeNotebookId: id } },
      { pickItem: true }
    );
    const selected = notebooks.find((n) => n.id === id);
    setCurrentPage(
      visiblePageIndices(
        selected?.pageUrls.length ?? 0,
        selected?.hiddenPages
      )[0] ?? 0
    );
  };

  const setDisplayMode = (mode: 'cards' | 'list') => {
    updateWidget(widget.id, {
      config: { ...config, libraryDisplayMode: mode },
    });
  };

  const handleRename = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!user) return;
    const notebook = notebooks.find((n) => n.id === id);
    if (!notebook) return;
    const next = await showPrompt('Enter a new name for this notebook', {
      title: 'Rename Notebook',
      defaultValue: notebook.title,
      confirmLabel: 'Save',
    });
    const trimmed = next?.trim();
    if (!trimmed || trimmed === notebook.title) return;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'notebooks', id), {
        title: trimmed,
      });
      addToast('Notebook renamed', 'success');
    } catch (err) {
      console.error('Failed to rename notebook', err);
      addToast('Failed to rename notebook', 'error');
    }
  };

  // Publish a notebook for staff sharing and copy the link to the clipboard.
  const handleShare = async (e: React.MouseEvent, notebook: NotebookItem) => {
    e.stopPropagation();
    try {
      const url = await shareNotebook(notebook);
      if (await copyText(url)) {
        addToast('Share link copied — paste it onto another board', 'success');
      } else {
        addToast(`Share link created but not copied: ${url}`, 'info');
      }
    } catch (err) {
      console.error('Failed to share notebook', err);
      addToast('Failed to create share link', 'error');
    }
  };

  // Upload one page's edited SVG to its Storage path and update the page URL
  // in Firestore. Always resolves — errors are caught and surfaced via
  // `savingPages` / `saveErrorPage` for the UI indicator. Call through
  // `flushPage` (below) rather than directly, so the upload is tracked.
  const persistPage = async (
    page: number,
    svgString: string,
    target: NotebookLike
  ): Promise<NotebookLike> => {
    if (!user) return target;
    const notebookPath = `users/${user.uid}/notebooks/${target.id}`;
    const path = target.pagePaths?.[page] ?? `${notebookPath}/page${page}.svg`;
    const file = new File([svgString], `page${page}.svg`, {
      type: 'image/svg+xml',
    });
    const url = await uploadFile(path, file);

    const newPageUrls = [...target.pageUrls];
    newPageUrls[page] = url;
    const newPagePaths = [...(target.pagePaths ?? [])];
    newPagePaths[page] = path;

    await updateDoc(doc(db, 'users', user.uid, 'notebooks', target.id), {
      pageUrls: newPageUrls,
      pagePaths: newPagePaths,
    });
    return { ...target, pageUrls: newPageUrls, pagePaths: newPagePaths };
  };

  const uploadEditedPage = async (
    page: number,
    svgString: string,
    target: NotebookLike | null = activeNotebook
  ): Promise<void> => {
    if (!user || !target || !svgString) return;
    const editPath =
      target.pagePaths?.[page] ??
      `users/${user.uid}/notebooks/${target.id}/page${page}.svg`;
    setSavingPages((prev) => {
      const next = new Set(prev);
      next.add(page);
      return next;
    });
    if (saveErrorPage === page) setSaveErrorPage(null);
    try {
      await persistPage(page, svgString, target);
      failedEditsRef.current.delete(editPath);
    } catch (err) {
      console.error('Failed to save edited page', err);
      failedEditsRef.current.set(editPath, {
        svg: svgString,
        notebookId: target.id,
      });
      setSaveErrorPage(page);
      addToast('Autosave failed — your edits are kept locally', 'error');
    } finally {
      setSavingPages((prev) => {
        const next = new Set(prev);
        next.delete(page);
        return next;
      });
    }
  };

  // Track the upload so structural page ops can await it. Both call sites — the
  // debounce timer (fire-and-forget) and flushPending (awaited) — go through
  // here, so every in-flight save lands in inFlightSavesRef regardless of who
  // started it. The promise removes itself on settle.
  const flushPage = (page: number, svgString: string): Promise<void> => {
    const save = uploadEditedPage(page, svgString);
    inFlightSavesRef.current.add(save);
    void save.finally(() => inFlightSavesRef.current.delete(save));
    return save;
  };

  const flushSwitchEdits = useEffectEvent(
    (flush: { notebook: NotebookLike; edits: [number, string][] }) => {
      void (async () => {
        let nb = flush.notebook;
        for (const [page, svg] of flush.edits) {
          try {
            nb = await persistPage(page, svg, nb);
          } catch (err) {
            console.error('Failed to save edited page', err);
            addToast('Autosave failed — your edits were not saved', 'error');
          }
        }
      })();
    }
  );
  useEffect(() => {
    if (!switchFlush) return;
    flushSwitchEdits(switchFlush);
  }, [switchFlush]);

  // Await every in-flight page-content upload (and the autosave timer, cleared
  // first so it can't fire a fresh upload while we wait). Called before a
  // structural page op so the op's updateDoc always lands AFTER any save and
  // can't be reverted by one. Loops until the set drains in case a save starts
  // mid-wait. Never throws — uploadEditedPage swallows its own errors.
  const awaitInFlightSaves = async (): Promise<void> => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    while (inFlightSavesRef.current.size > 0) {
      await Promise.allSettled([...inFlightSavesRef.current]);
    }
  };

  // Drop any pending autosave for `page` without uploading. Used by the
  // delete handler: the page is about to disappear, so flushing would
  // upload the edit to a soon-to-be-deleted storage blob (wasted bandwidth)
  // and race against persistPageList's updateDoc.
  const cancelPending = (page: number): void => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    editedSvgsRef.current.delete(page);
    failedEditsRef.current.delete(activeNotebook?.pagePaths?.[page] ?? '');
  };

  // Cancel a *pending* (debounced-but-not-yet-started) autosave for `page` and
  // fire its upload immediately. Returns true if a flush actually ran, false if
  // there was nothing pending, so structural page-op callers know whether to
  // re-read the doc afterwards. Used by page navigation/present/close
  // (fire-and-forget via `void`) and, via flushAndReadFresh, by the add/move
  // handlers. Note: this only covers the not-yet-started case — an autosave
  // whose flushPage already began is awaited separately by awaitInFlightSaves.
  const flushPending = async (page: number): Promise<boolean> => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const svg = editedSvgsRef.current.get(page);
    if (!svg) return false;
    await flushPage(page, svg);
    // Drop the cached edit so a later page op or navigation doesn't redisplay
    // the stale SVG against a (possibly shifted) page at the same index; a failed upload stays in failedEditsRef.
    editedSvgsRef.current.delete(page);
    return true;
  };

  // PageEditor emits an updated SVG after each edit. Cache it (ref, no
  // re-render) and (re)start the autosave countdown. 1.5s feels responsive
  // without burning a Storage upload on every stroke of a long sketch.
  const AUTOSAVE_DEBOUNCE_MS = 1500;
  const handleEditChange = (svgString: string): void => {
    editedSvgsRef.current.set(currentPage, svgString);
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    const pageToSave = currentPage;
    pendingAutosavePageRef.current = pageToSave;
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      const latest = editedSvgsRef.current.get(pageToSave);
      if (latest) void flushPage(pageToSave, latest);
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  const navigateToPage = (newPage: number): void => {
    if (newPage === currentPage) return;
    void flushPending(currentPage);
    setCurrentPage(newPage);
  };

  const togglePresentMode = (): void => {
    // Flush before showing the class — they shouldn't see a stale page.
    void flushPending(currentPage);
    setPresentMode((p) => !p);
  };

  const handleClose = (): void => {
    void flushPending(currentPage);
    updateWidget(widget.id, { config: { ...config, activeNotebookId: null } });
  };

  // Re-read the active notebook doc so a structural page op mutates against
  // the freshest pageUrls/pagePaths (i.e. including any autosave that just
  // landed) instead of the lagging React-state snapshot. Falls back to the
  // snapshot if the read fails.
  const readFreshNotebook = async (
    notebook: NotebookItem
  ): Promise<NotebookItem> => {
    if (!user) return notebook;
    const snap = await getDoc(
      doc(db, 'users', user.uid, 'notebooks', notebook.id)
    );
    if (!snap.exists()) return notebook;
    const data = snap.data();
    return {
      ...notebook,
      pageUrls: (data.pageUrls as string[]) ?? notebook.pageUrls,
      pagePaths: (data.pagePaths as string[]) ?? notebook.pagePaths,
      sections:
        (data.sections as NotebookSection[] | undefined) ?? notebook.sections,
      objectLinks:
        (data.objectLinks as NotebookObjectLink[] | undefined) ??
        notebook.objectLinks,
      hiddenPages:
        (data.hiddenPages as number[] | undefined) ?? notebook.hiddenPages,
    };
  };

  // Flush any pending/in-flight edit for `page`, then return the freshest
  // notebook state for the structural page op to mutate against. We first
  // await any already-started autosave (awaitInFlightSaves) so its updateDoc
  // can't resolve after the op's and clobber it. When nothing was pending or
  // in flight we keep using the in-memory snapshot (no extra Firestore read —
  // page ops happen on manual teacher action, and the budget here is
  // school-district sensitive); otherwise we re-read via getDoc so the page-op
  // sees the just-uploaded pageUrls instead of overwriting them.
  const flushAndReadFresh = async (
    page: number
  ): Promise<NotebookItem | null> => {
    if (!user || !activeNotebook) return null;
    const hadInFlight = inFlightSavesRef.current.size > 0;
    await awaitInFlightSaves();
    const flushed = await flushPending(page);
    if (!flushed && !hadInFlight) return activeNotebook;
    return readFreshNotebook(activeNotebook);
  };

  // Transaction reads the server doc directly — the local snapshot can lag and cause duplicate hotspots on concurrent saves.
  const handleSaveObjectLink = async (
    link: NotebookObjectLink
  ): Promise<void> => {
    if (!user || !activeNotebook) return;
    const ref = doc(db, 'users', user.uid, 'notebooks', activeNotebook.id);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const current =
          (snap.data()?.objectLinks as NotebookObjectLink[] | undefined) ?? [];
        const next = current.filter(
          (l) =>
            !(l.objectId === link.objectId && l.sourcePage === link.sourcePage)
        );
        next.push(link);
        tx.update(ref, { objectLinks: next });
      });
    } catch (err) {
      console.error('Failed to save object link', err);
      addToast('Could not save link', 'error');
    }
  };

  // Persist many new object→page links in one Firestore write — used after
  // paste / duplicate of linked objects so a clipboard with five hotspots
  // doesn't fan out to five sequential round-trips. arrayUnion dedupes by
  // deep equality, so two concurrent batches can't drop each other's links.
  const handleSaveObjectLinksBatch = async (
    links: NotebookObjectLink[]
  ): Promise<void> => {
    if (!user || !activeNotebook || links.length === 0) return;
    try {
      await updateDoc(
        doc(db, 'users', user.uid, 'notebooks', activeNotebook.id),
        { objectLinks: arrayUnion(...links) }
      );
    } catch (err) {
      console.error('Failed to save object links batch', err);
      addToast('Could not save pasted links', 'error');
    }
  };

  // Transaction reads the server doc directly — filtering by id (not arrayRemove-by-value) is immune to the same local-snapshot staleness handleSaveObjectLink was fixed for.
  const handleRemoveObjectLink = async (linkId: string): Promise<void> => {
    if (!user || !activeNotebook) return;
    const ref = doc(db, 'users', user.uid, 'notebooks', activeNotebook.id);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const current =
          (snap.data()?.objectLinks as NotebookObjectLink[] | undefined) ?? [];
        const next = current.filter((l) => l.id !== linkId);
        tx.update(ref, { objectLinks: next });
      });
    } catch (err) {
      console.error('Failed to remove object link', err);
      addToast('Could not remove link', 'error');
    }
  };

  // Live mirror of the widget prop. The async page-op handlers below cross
  // several `await` boundaries (flush, upload, persistPageList) before they
  // write placedAssets back; their render-closure `config`/`placedAssets`
  // snapshots can go stale across that gap (PageCanvas stays interactive
  // during a page op, so a sticker can be dragged/removed mid-operation).
  // Reading/writing the stale snapshot would silently clobber that concurrent
  // edit, so those handlers read the freshest config from this ref instead.
  // Assigned in the render body — same pattern as updateWidgetRef in
  // DashboardContext (no effect, no staleness window).
  const widgetRef = useRef(widget);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  widgetRef.current = widget;
  const liveConfig = (): SmartNotebookConfig =>
    widgetRef.current.config as SmartNotebookConfig;

  // Placed assets (Assets panel → page overlay) live in this widget's config,
  // NOT in the Firestore notebook doc, so they're written via updateWidget
  // rather than persistPageList. Their `page` field is a 0-based index into
  // the active notebook's pageUrls, so the structural page ops must remap it
  // the same way persistPageList remaps objectLinks.
  const placedAssets = config.placedAssets ?? [];

  const persistPlacedAssets = (next: PlacedNotebookAsset[]) => {
    // Merge onto the live config (not the render-closure snapshot) so a
    // concurrent config change during a page op's awaits isn't reverted.
    updateWidget(widget.id, {
      config: { ...liveConfig(), placedAssets: next },
    });
  };

  // Persist a new page list (urls/paths/sections/objectLinks) to Firestore.
  // The objectLinks write is gated on `next.objectLinks` (set by the helper
  // iff the input notebook had any) — NOT on the live React-state snapshot,
  // which can lag the Firestore doc when a concurrent arrayUnion link save
  // hasn't propagated yet. Gating on the helper result keeps the write
  // aligned with the input the helper actually remapped against. When all
  // links lived on a deleted page the helper returns `[]` (not undefined),
  // so the empty array is written through to clear Firestore.
  const persistPageList = async (next: PageListState) => {
    if (!user || !activeNotebook) return;
    await updateDoc(
      doc(db, 'users', user.uid, 'notebooks', activeNotebook.id),
      {
        pageUrls: next.pageUrls,
        pagePaths: next.pagePaths,
        ...(next.sections ? { sections: next.sections } : {}),
        ...(next.objectLinks !== undefined
          ? { objectLinks: next.objectLinks }
          : {}),
        ...(next.hiddenPages !== undefined
          ? {
              hiddenPages: normalizeHiddenPages(
                next.hiddenPages,
                next.pageUrls.length
              ),
            }
          : {}),
      }
    );
  };

  // Hide/unhide the current page (answer keys). Writes the whole list rather
  // than arrayUnion so the normalized, in-range list is what lands.
  const handleToggleHiddenPage = async () => {
    if (!user || !activeNotebook) return;
    const next = normalizeHiddenPages(
      toggleHiddenPage(activeNotebook.hiddenPages, currentPage),
      activeNotebook.pageUrls.length
    );
    try {
      await updateDoc(
        doc(db, 'users', user.uid, 'notebooks', activeNotebook.id),
        { hiddenPages: next }
      );
      addToast(
        next.includes(currentPage) ? 'Page hidden' : 'Page shown',
        'success'
      );
    } catch (err) {
      console.error('Failed to toggle page visibility', err);
      addToast('Could not update page visibility', 'error');
    }
  };

  // Insert a blank page after the current one and navigate to it.
  const handleAddPage = async () => {
    if (!user || !activeNotebook) return;
    setIsPageOp(true);
    const notebookPath = `users/${user.uid}/notebooks/${activeNotebook.id}`;
    const path = `${notebookPath}/page-blank-${crypto.randomUUID()}.svg`;
    try {
      // Await the flush + re-read fresh state. Doing the flush concurrently
      // with the page-op write would let flushPage's late updateDoc clobber
      // the inserted blank.
      const fresh = await flushAndReadFresh(currentPage);
      if (!fresh) return;
      const file = new File([blankPageSvg()], 'blank.svg', {
        type: 'image/svg+xml',
      });
      const url = await uploadFile(path, file);
      await persistPageList(insertBlankPage(fresh, currentPage, url, path));
      // Mirror insertBlankPage's index math: pages at or after the insertion
      // point shift right by one, so placed assets on them must too. Read the
      // freshest list (post-await) so a sticker placed during the upload isn't
      // dropped by the rewrite.
      const insertAt = Math.min(
        Math.max(currentPage + 1, 0),
        fresh.pageUrls.length
      );
      persistPlacedAssets(
        remapPlacedAssetPages(
          liveConfig().placedAssets ?? [],
          activeNotebook.id,
          (p) => (p >= insertAt ? p + 1 : p)
        )
      );
      setCurrentPage(currentPage + 1);
      addToast('Blank page added', 'success');
    } catch (err) {
      console.error('Failed to add page', err);
      // The blob may have uploaded before the Firestore write failed — clean it
      // up so we don't leak storage on a failed add.
      await deleteFile(path).catch((e) => console.error(e));
      addToast('Failed to add page', 'error');
    } finally {
      setIsPageOp(false);
    }
  };

  // Delete the current page (with confirmation) and clean up its storage file.
  const handleDeletePage = async () => {
    if (!user || !activeNotebook) return;
    if (activeNotebook.pageUrls.length <= 1) {
      addToast('A notebook needs at least one page', 'error');
      return;
    }
    const confirmed = await showConfirm('Delete this page?', {
      title: 'Delete Page',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (!confirmed) return;
    setIsPageOp(true);
    try {
      // Cancel rather than flush THIS page's pending edit: the teacher just
      // decided to delete it, so a not-yet-started autosave should be dropped
      // (uploading to a soon-to-be-deleted storage blob wastes bandwidth).
      cancelPending(currentPage);
      // An autosave that already *started* (for this or any other page) can't
      // be cancelled — await it so its updateDoc lands before ours and can't
      // resurrect the page or undo the shift. Re-read only when one was in
      // flight, so a concurrent save to a different page isn't clobbered
      // either (and we don't spend a Firestore read in the common case).
      const hadInFlight = inFlightSavesRef.current.size > 0;
      await awaitInFlightSaves();
      const fresh = hadInFlight
        ? await readFreshNotebook(activeNotebook)
        : activeNotebook;
      const linkCountBefore = fresh.objectLinks?.length ?? 0;
      const { state: next, removedPath } = deletePage(fresh, currentPage);
      const droppedLinks = linkCountBefore - (next.objectLinks?.length ?? 0);
      await persistPageList(next);
      // Remap placed assets the same way: assets on the deleted page are
      // dropped, those on later pages shift left by one. Read the freshest
      // list so the dropped-asset count and the write reflect any concurrent
      // sticker edit rather than the stale render-closure snapshot.
      const latestAssets = liveConfig().placedAssets ?? [];
      const remappedAssets = remapPlacedAssetPages(
        latestAssets,
        activeNotebook.id,
        (p) => (p === currentPage ? null : p > currentPage ? p - 1 : p)
      );
      const droppedAssets = latestAssets.length - remappedAssets.length;
      persistPlacedAssets(remappedAssets);
      if (removedPath) {
        await deleteFile(removedPath).catch((e) => console.error(e));
      }
      setCurrentPage((p) => Math.min(p, next.pageUrls.length - 1));
      // Surface the silent data loss (hotspots on / pointing to the deleted
      // page, plus stickers stranded on it) so the teacher isn't surprised.
      const removed: string[] = [];
      if (droppedLinks > 0) {
        removed.push(
          `${droppedLinks} hyperlink${droppedLinks === 1 ? '' : 's'}`
        );
      }
      if (droppedAssets > 0) {
        removed.push(`${droppedAssets} asset${droppedAssets === 1 ? '' : 's'}`);
      }
      addToast(
        removed.length > 0
          ? `Page deleted (also removed ${removed.join(' and ')})`
          : 'Page deleted',
        'success'
      );
    } catch (err) {
      console.error('Failed to delete page', err);
      addToast('Failed to delete page', 'error');
    } finally {
      setIsPageOp(false);
    }
  };

  // Reorder the current page within its lesson, following it to the new spot.
  const handleMovePage = async (dir: -1 | 1) => {
    if (
      !user ||
      !activeNotebook ||
      !canMovePage(activeNotebook, currentPage, dir)
    )
      return;
    setIsPageOp(true);
    try {
      // Await the flush + re-read fresh state. A fire-and-forget flush would
      // race against persistPageList's updateDoc — flushPage's late write
      // (after its uploadFile round-trip) would land with the pre-swap
      // pageUrls/pagePaths captured from React-state and silently revert
      // the move while leaving objectLinks remapped (incoherent post-state).
      const fresh = await flushAndReadFresh(currentPage);
      if (!fresh) return;
      // Re-check canMovePage against the fresh state in case the section
      // shape changed between handler entry and the post-flush read.
      if (!canMovePage(fresh, currentPage, dir)) return;
      await persistPageList(movePage(fresh, currentPage, dir));
      // Mirror movePage's swap: assets on the two swapped pages trade indices
      // so they follow their page content to the new position. Read the
      // freshest list (post-await) so a concurrent sticker edit survives.
      const target = currentPage + dir;
      persistPlacedAssets(
        remapPlacedAssetPages(
          liveConfig().placedAssets ?? [],
          activeNotebook.id,
          (p) => (p === currentPage ? target : p === target ? currentPage : p)
        )
      );
      setCurrentPage(currentPage + dir);
    } catch (err) {
      console.error('Failed to move page', err);
      addToast('Failed to move page', 'error');
    } finally {
      setIsPageOp(false);
    }
  };

  // Assets drag onto the notebook PAGE (not the board), so they stay contained
  // in the widget and remain visible when maximized. A notebook-specific
  // dataTransfer type means the board's sticker-drop handler ignores it.
  const handleDragStart = (e: React.DragEvent, url: string) => {
    e.dataTransfer.setData(NOTEBOOK_ASSET_MIME, JSON.stringify({ url }));
    e.dataTransfer.effectAllowed = 'copy';
  };

  // Drop an asset onto the current page at a page-relative fraction point.
  const handlePlaceAsset = (url: string, xFrac: number, yFrac: number) => {
    if (!activeNotebook) return;
    persistPlacedAssets([
      ...placedAssets,
      createPlacedAsset({
        notebookId: activeNotebook.id,
        page: currentPage,
        url,
        xFrac,
        yFrac,
      }),
    ]);
  };

  const handleUpdatePlacedAsset = (
    id: string,
    patch: Partial<Pick<PlacedNotebookAsset, 'xFrac' | 'yFrac' | 'wFrac'>>
  ) => {
    persistPlacedAssets(updatePlacedAssetIn(placedAssets, id, patch));
  };

  const handleRemovePlacedAsset = (id: string) => {
    persistPlacedAssets(removePlacedAssetIn(placedAssets, id));
  };

  if (boardItem.status === 'pending') {
    return <ScaledEmptyState icon={Book} title="Loading notebook…" />;
  }

  // In a sub share, or another member's notebook on a shared board, it is
  // read-only: no editor, no library, and nothing here writes to the viewer's account.
  if (shared.active || onBoard) {
    if (shared.loading) {
      return <ScaledEmptyState icon={Book} title="Loading notebook…" />;
    }
    if (!activeNotebook) {
      return (
        <ScaledEmptyState
          icon={Book}
          title="No notebook"
          subtitle="This notebook did not come along with the share."
        />
      );
    }
    return (
      <Viewer
        activeNotebook={activeNotebook}
        hasAssets={
          activeNotebook.assetUrls && activeNotebook.assetUrls.length > 0
        }
        showAssets={showAssets}
        setShowAssets={setShowAssets}
        currentPage={currentPage}
        setCurrentPage={setCurrentPage}
        handleDragStart={handleDragStart}
        placedAssets={placedAssets.filter(
          (a) => a.notebookId === activeNotebook.id && a.page === currentPage
        )}
        onPlaceAsset={handlePlaceAsset}
        onUpdatePlacedAsset={handleUpdatePlacedAsset}
        onRemovePlacedAsset={handleRemovePlacedAsset}
      />
    );
  }

  // Edit mode (default) — page nav + autosave live inside the editor overlay.
  if (activeNotebook && !presentMode && activeNotebook.pageUrls[currentPage]) {
    const saveStatus: 'idle' | 'saving' | 'error' = savingPages.has(currentPage)
      ? 'saving'
      : saveErrorPage === currentPage
        ? 'error'
        : 'idle';
    return (
      <PageEditorOverlay
        title={activeNotebook.title}
        activeNotebookId={activeNotebook.id}
        pageUrls={activeNotebook.pageUrls}
        /* eslint-disable react-hooks/refs -- existing render-time read of edited page SVGs */
        cachedSvg={
          editedSvgsRef.current.get(currentPage) ??
          failedEditsRef.current.get(
            activeNotebook.pagePaths?.[currentPage] ?? ''
          )?.svg ??
          null
        }
        /* eslint-enable react-hooks/refs */
        currentPage={currentPage}
        sections={activeNotebook.sections}
        objectLinks={activeNotebook.objectLinks}
        onSaveObjectLink={(link) => void handleSaveObjectLink(link)}
        onSaveObjectLinksBatch={(links) =>
          void handleSaveObjectLinksBatch(links)
        }
        onRemoveObjectLink={(linkId) => void handleRemoveObjectLink(linkId)}
        saveStatus={saveStatus}
        onEditChange={handleEditChange}
        onPageChange={navigateToPage}
        onAddPage={() => void handleAddPage()}
        onDeletePage={() => void handleDeletePage()}
        onMovePage={(dir) => void handleMovePage(dir)}
        canMoveEarlier={canMovePage(activeNotebook, currentPage, -1)}
        canMoveLater={canMovePage(activeNotebook, currentPage, 1)}
        hiddenPages={activeNotebook.hiddenPages}
        onToggleHiddenPage={() => void handleToggleHiddenPage()}
        pageOpBusy={isPageOp}
        onPresent={togglePresentMode}
        onClose={handleClose}
      />
    );
  }

  // Present mode (opt-in) — the original Viewer, opened explicitly via the
  // editor's "Present" toggle.
  if (activeNotebook) {
    const hasAssets =
      activeNotebook.assetUrls && activeNotebook.assetUrls.length > 0;

    return (
      <Viewer
        activeNotebook={activeNotebook}
        hasAssets={hasAssets}
        showAssets={showAssets}
        setShowAssets={setShowAssets}
        handleClose={handleClose}
        onShare={(e) => void handleShare(e, activeNotebook)}
        currentPage={currentPage}
        setCurrentPage={setCurrentPage}
        handleDragStart={handleDragStart}
        placedAssets={placedAssets.filter(
          (a) => a.notebookId === activeNotebook.id && a.page === currentPage
        )}
        onPlaceAsset={handlePlaceAsset}
        onUpdatePlacedAsset={handleUpdatePlacedAsset}
        onRemovePlacedAsset={handleRemovePlacedAsset}
        onEditPage={togglePresentMode}
        onAddPage={() => void handleAddPage()}
        onDeletePage={() => void handleDeletePage()}
        onMovePage={(dir) => void handleMovePage(dir)}
        canMoveEarlier={canMovePage(activeNotebook, currentPage, -1)}
        canMoveLater={canMovePage(activeNotebook, currentPage, 1)}
        onToggleHiddenPage={() => void handleToggleHiddenPage()}
        pageOpBusy={isPageOp}
      />
    );
  }

  const closeSlidesReview = () => {
    revokeSlidesPreviews();
    setSlidesReview(null);
  };

  // eslint-disable-next-line react-hooks/refs -- adapter reads refs only when the wizard calls it
  const slidesAdapter = createNotebookSlidesImportAdapter({
    readPages: (f) => readPageSource(f, { drive: driveService }),
    previewUrl: slidesPreviewUrl,
    save: async (parsed) => {
      if (!user) throw new Error('Not authenticated');
      const notebook = await uploadParsedNotebook(user.uid, parsed, {
        uploadFile,
        deleteFile,
      });
      addToast(`Imported ${parsed.pages.length} pages`, 'success');
      updateWidget(
        widget.id,
        {
          config: { ...config, activeNotebookId: notebook.id },
        },
        { pickItem: true }
      );
    },
  });

  // Library
  return (
    <>
      {slidesReview && (
        <ImportWizard<NotebookSlidesImport>
          isOpen
          onClose={closeSlidesReview}
          adapter={slidesAdapter}
          initialParse={slidesReview}
        />
      )}
      <Library
        notebooks={notebooks}
        isImporting={isImporting}
        handleImport={handleImport}
        handleSelect={handleSelect}
        handleDelete={handleDelete}
        handleRename={(e, id) => void handleRename(e, id)}
        handleShare={(e, id) => {
          const nb = notebooks.find((n) => n.id === id);
          if (nb) void handleShare(e, nb);
        }}
        displayMode={displayMode}
        onChangeDisplayMode={setDisplayMode}
        fileInputRef={fileInputRef}
        acceptsSlides={slidesImportOn}
      />
    </>
  );
};
