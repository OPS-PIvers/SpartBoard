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
import { UNIVERSAL_IMPORT_FEATURE } from '@/functions/src/shared/import/contract';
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
import { countOf } from '@/utils/countOf';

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
  const [slidesReview, setSlidesReview] =
    useState<ImportParseResult<NotebookSlidesImport> | null>(null);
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
  const [presentMode, setPresentMode] = useState(false);
  const [savingPages, setSavingPages] = useState<Set<number>>(new Set());
  const [saveErrorPage, setSaveErrorPage] = useState<number | null>(null);
  const [isPageOp, setIsPageOp] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editedSvgsRef = useRef<Map<number, string>>(new Map());
  const failedEditsRef = useRef<
    Map<string, { svg: string; notebookId: string }>
  >(new Map());
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAutosavePageRef = useRef<number | null>(null);
  const inFlightSavesRef = useRef<Set<Promise<void>>>(new Set());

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

  const ownNotebook = React.useMemo(
    () => notebooks.find((n) => n.id === activeNotebookId) ?? null,
    [notebooks, activeNotebookId]
  );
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

  useEffect(() => {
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

  const refuseOversize = (file: File): boolean => {
    const rawLimit = config?.storageLimitMb;
    const parsedLimit =
      typeof rawLimit === 'number' && Number.isFinite(rawLimit) ? rawLimit : 50;
    const limitMb = Math.max(0, parsedLimit);
    if (limitMb === 0 || file.size <= limitMb * 1024 * 1024) return false;
    addToast(`File is too large (max ${limitMb}MB)`, 'error');
    return true;
  };

  const importHandoff = useImportHandoff(widget.id);
  const handedSlidesCancelRef = useRef<(() => void) | undefined>(undefined);
  const cancelHandedSlides = () => {
    const cancel = handedSlidesCancelRef.current;
    handedSlidesCancelRef.current = undefined;
    cancel?.();
  };
  const readHandedSlides = useEffectEvent(async (file: File) => {
    if (refuseOversize(file)) {
      cancelHandedSlides();
      return;
    }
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
      cancelHandedSlides();
    } finally {
      setIsImporting(false);
    }
  });
  useEffect(() => {
    if (importHandoff?.target !== 'notebook') return;
    const handoff = takeImportHandoff(widget.id);
    const file = handoff?.source.file;
    handedSlidesCancelRef.current = handoff?.onCancelled;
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
          const deletePromises = (
            notebookToDelete.pagePaths?.length ===
            notebookToDelete.pageUrls.length
              ? notebookToDelete.pagePaths
              : notebookToDelete.pageUrls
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

  const awaitInFlightSaves = async (): Promise<void> => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    while (inFlightSavesRef.current.size > 0) {
      await Promise.allSettled([...inFlightSavesRef.current]);
    }
  };

  const cancelPending = (page: number): void => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    editedSvgsRef.current.delete(page);
    failedEditsRef.current.delete(activeNotebook?.pagePaths?.[page] ?? '');
  };

  const flushPending = async (page: number): Promise<boolean> => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const svg = editedSvgsRef.current.get(page);
    if (!svg) return false;
    await flushPage(page, svg);
    editedSvgsRef.current.delete(page);
    return true;
  };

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
    void flushPending(currentPage);
    setPresentMode((p) => !p);
  };

  const handleClose = (): void => {
    void flushPending(currentPage);
    updateWidget(widget.id, { config: { ...config, activeNotebookId: null } });
  };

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

  const widgetRef = useRef(widget);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  widgetRef.current = widget;
  const liveConfig = (): SmartNotebookConfig =>
    widgetRef.current.config as SmartNotebookConfig;

  const placedAssets = config.placedAssets ?? [];

  const persistPlacedAssets = (next: PlacedNotebookAsset[]) => {
    updateWidget(widget.id, {
      config: { ...liveConfig(), placedAssets: next },
    });
  };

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

  const handleAddPage = async () => {
    if (!user || !activeNotebook) return;
    setIsPageOp(true);
    const notebookPath = `users/${user.uid}/notebooks/${activeNotebook.id}`;
    const path = `${notebookPath}/page-blank-${crypto.randomUUID()}.svg`;
    try {
      const fresh = await flushAndReadFresh(currentPage);
      if (!fresh) return;
      const file = new File([blankPageSvg()], 'blank.svg', {
        type: 'image/svg+xml',
      });
      const url = await uploadFile(path, file);
      await persistPageList(insertBlankPage(fresh, currentPage, url, path));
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
      await deleteFile(path).catch((e) => console.error(e));
      addToast('Failed to add page', 'error');
    } finally {
      setIsPageOp(false);
    }
  };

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
      cancelPending(currentPage);
      const hadInFlight = inFlightSavesRef.current.size > 0;
      await awaitInFlightSaves();
      const fresh = hadInFlight
        ? await readFreshNotebook(activeNotebook)
        : activeNotebook;
      const linkCountBefore = fresh.objectLinks?.length ?? 0;
      const { state: next, removedPath } = deletePage(fresh, currentPage);
      const droppedLinks = linkCountBefore - (next.objectLinks?.length ?? 0);
      await persistPageList(next);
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

  const handleMovePage = async (dir: -1 | 1) => {
    if (
      !user ||
      !activeNotebook ||
      !canMovePage(activeNotebook, currentPage, dir)
    )
      return;
    setIsPageOp(true);
    try {
      const fresh = await flushAndReadFresh(currentPage);
      if (!fresh) return;
      if (!canMovePage(fresh, currentPage, dir)) return;
      await persistPageList(movePage(fresh, currentPage, dir));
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

  const handleDragStart = (e: React.DragEvent, url: string) => {
    e.dataTransfer.setData(NOTEBOOK_ASSET_MIME, JSON.stringify({ url }));
    e.dataTransfer.effectAllowed = 'copy';
  };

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
        pageKey={
          activeNotebook.pagePaths?.[currentPage] ??
          activeNotebook.pageUrls[currentPage]
        }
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
    cancelHandedSlides();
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
      handedSlidesCancelRef.current = undefined;
      addToast(`Imported ${countOf(parsed.pages.length, 'page')}`, 'success');
      updateWidget(
        widget.id,
        {
          config: { ...config, activeNotebookId: notebook.id },
        },
        { pickItem: true }
      );
    },
  });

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
