import React, {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { createPortal } from 'react-dom';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ClipboardCopy,
  Folder as FolderIcon,
  History,
  Inbox,
  Keyboard,
  Laptop,
  Lock,
  PanelRight,
  Play,
  Redo2,
  Wand2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type {
  GuidedLearningSet,
  GuidedLearningSetMetadata,
  LibraryFolder,
} from '@/types';
import { Z_INDEX } from '@/config/zIndex';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { DashboardContext } from '@/context/DashboardContextValue';
import { useAutosave } from '@/hooks/useAutosave';
import { requestRecordTour } from '@/components/tours/tourState';
import { requestEditTour } from '@/components/tours/editor/tourEditStore';
import { FolderPickerPopover } from '@/components/common/library/FolderPickerPopover';
import {
  decrementOpenModalCount,
  incrementOpenModalCount,
} from '@/components/common/modalStore';
import {
  acquireBodyScrollLock,
  releaseBodyScrollLock,
} from '@/components/common/bodyScrollLock';
import { EditorHeader } from '../EditorHeader';
import { GuidedLearningAIGenerator } from '../GuidedLearningAIGenerator';
import {
  useGuidedLearningEditorState,
  type SlideUploadIssue,
} from '../useGuidedLearningEditorState';
import { ScreenCaptureModal } from '../ScreenCaptureModal';
import { useSetDraftPersistence } from '../useSetDraftPersistence';
import type {
  GuidedLearningLatestSet,
  GuidedLearningRevisionWatch,
  GuidedLearningSaveGuard,
  GuidedLearningStoredRevision,
} from '../../utils/saveConflict';
import type { DevicePreset } from '../../types/stage';
import {
  buildClaudePrompt,
  isDevProject,
  type ClaudePromptTarget,
} from '../../utils/claudePrompt';
import { StudioCanvas } from './StudioCanvas';
import { StudioStartHub } from './StudioStartHub';
import { useFileDrop } from './useFileDrop';
import { uploadIssueMessage } from './uploadIssueMessage';
import { useCanvasTools } from './useCanvasTools';
import { StudioPlayMode } from './StudioPlayMode';
import { StudioFilmstrip } from './StudioFilmstrip';
import { StudioTimeline } from './StudioTimeline';
import { StudioPropertiesPanel } from './StudioPropertiesPanel';
import { StudioWelcomePreview } from './StudioWelcomePreview';
import { DevicePresetPicker } from './DevicePresetPicker';
import { loadDevicePreset, saveDevicePreset } from './devicePresets';
import {
  hasTextSelection,
  isTypingTarget,
  useStudioShortcuts,
  type StudioShortcut,
} from './useStudioShortcuts';
import { stepClipboardIsLatest } from './stepClipboard';
import { StudioShortcutSheet } from './StudioShortcutSheet';
import {
  useReturnFocusOnClose,
  useStudioFocusTrap,
} from './useStudioFocusTrap';
import { StudioMenu, type StudioMenuItem } from './StudioMenu';
import {
  COMPACT_HEADER_QUERY,
  SMALL_SCREEN_QUERY,
  useMediaQuery,
} from './useMediaQuery';
import { SetTooLargeError } from '@/utils/firestoreDocSize';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

const MAX_ISSUE_TOASTS = 3;
const SMALL_SCREEN_NOTE_KEY = 'gl-studio-small-screen-note-dismissed';

const readNoteDismissed = (): boolean => {
  try {
    return localStorage.getItem(SMALL_SCREEN_NOTE_KEY) === '1';
  } catch {
    return false;
  }
};

const isSmallScreen = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(SMALL_SCREEN_QUERY).matches;

export interface GuidedLearningStudioProps {
  set: GuidedLearningSet;
  meta: GuidedLearningSetMetadata | null;
  onClose: () => void;
  onSave: (
    set: GuidedLearningSet,
    driveFileId?: string,
    guard?: GuidedLearningSaveGuard
  ) => Promise<void>;
  /** Close the Studio and open the classic editor on this (latest) draft. */
  onOpenClassic?: (latest: GuidedLearningSet) => void;
  folders?: LibraryFolder[];
  folderId?: string | null;
  onFolderChange?: (folderId: string | null) => void;
  /** Opens with this step selected. */
  initialStepId?: string;
  /** Closes the Studio and opens the .gl.json import; offered on an empty set. */
  onImport?: () => void;
  /** Reports the set's stored revision live, so a Claude edit shows up while open. */
  watchRevision?: GuidedLearningRevisionWatch;
  /** Opens as a page (Library page): the header's back arrow closes it. */
  asPage?: { backLabel: string };
}

/** Full-screen Guided Learning editor whose canvas is the real player stage. */
export const GuidedLearningStudio: React.FC<GuidedLearningStudioProps> = (
  props
) => {
  useReturnFocusOnClose();
  const [reloaded, setReloaded] = useState<{
    from: GuidedLearningSet;
    latest: GuidedLearningLatestSet;
    count: number;
  } | null>(null);
  // Revisions an Undo wrote, kept across reloads so the watch never reports them back.
  const [restoredRevisions] = useState(() => new Set<number>());
  // A different set from the parent drops a reloaded copy.
  const current = reloaded?.from === props.set ? reloaded : null;
  return (
    <StudioSession
      key={current?.count ?? 0}
      {...props}
      set={current?.latest.set ?? props.set}
      loadedUpdatedAt={
        current ? current.latest.updatedAt : props.meta?.updatedAt
      }
      restoredRevisions={restoredRevisions}
      onReloaded={(latest) =>
        setReloaded((prev) => ({
          from: props.set,
          latest,
          count: (prev?.count ?? 0) + 1,
        }))
      }
    />
  );
};

const StudioSession: React.FC<
  GuidedLearningStudioProps & {
    loadedUpdatedAt?: number;
    onReloaded: (latest: GuidedLearningLatestSet) => void;
    restoredRevisions: Set<number>;
  }
> = ({
  set,
  meta,
  onClose,
  onSave,
  onOpenClassic,
  folders,
  folderId,
  onFolderChange,
  initialStepId,
  onImport,
  watchRevision,
  asPage,
  loadedUpdatedAt,
  onReloaded,
  restoredRevisions,
}) => {
  const { t } = useTranslation();
  const { isAdmin, canAccessFeature } = useAuth();
  const { showConfirm, currentDialog } = useDialog();
  const addToast = useContext(DashboardContext)?.addToast;
  const [showAiGen, setShowAiGen] = useState(false);
  const [preset, setPreset] = useState<DevicePreset>(loadDevicePreset);
  // Below 1024px the properties column is a drawer.
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const canvasRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [capturing, setCapturing] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const compact = useMediaQuery(COMPACT_HEADER_QUERY);
  const smallScreen = useMediaQuery(SMALL_SCREEN_QUERY);
  const [noteDismissed, setNoteDismissed] = useState(readNoteDismissed);
  const dismissNote = () => {
    setNoteDismissed(true);
    try {
      localStorage.setItem(SMALL_SCREEN_NOTE_KEY, '1');
    } catch {
      // Private windows can refuse storage; the note stays hidden for this session.
    }
  };
  // Tablets start with the filmstrip folded so the canvas gets the width.
  const [filmstripCollapsed, setFilmstripCollapsed] = useState(isSmallScreen);
  const moreRef = useRef<HTMLDivElement>(null);

  const toastUploadIssues = useCallback(
    (issues: SlideUploadIssue[]) => {
      const shown = issues.slice(0, MAX_ISSUE_TOASTS);
      for (const issue of shown)
        addToast?.(uploadIssueMessage(t, issue), 'error');
      const rest = issues.length - shown.length;
      if (rest > 0)
        addToast?.(t('glStudio.uploadMoreIssues', { count: rest }), 'error');
    },
    [addToast, t]
  );

  const editorState = useGuidedLearningEditorState({
    existingSet: set,
    existingMeta: meta,
    folders,
    folderId,
    onFolderChange,
    setWideTimeline: true,
    onUploadIssues: toastUploadIssues,
  });
  const {
    draftToken,
    persistDraft,
    buildSavedSet,
    closeEditor,
    conflict: saveConflict,
    armOverwrite,
    readOnly,
    isOwnRevision,
    readDraftToken,
  } = useSetDraftPersistence({
    isOpen: true,
    set,
    editorState,
    onSave,
    driveFileId: meta?.driveFileId,
    loadedUpdatedAt,
    onClose,
  });
  // A newer stored revision that arrived while this draft had unsaved edits.
  const [external, setExternal] = useState<GuidedLearningStoredRevision | null>(
    null
  );
  const [claudeWrote, setClaudeWrote] = useState(false);
  const conflict = saveConflict ?? external;

  const autosave = useAutosave({
    draftToken,
    resetKey: set.id,
    // No slide, an in-flight upload, an unresolved conflict or a newer schema: nothing safe to write.
    enabled:
      (editorState.imageUrls.length > 0 || editorState.mode === 'tour') &&
      !editorState.uploading &&
      !conflict &&
      !readOnly,
    onSave: persistDraft,
  });

  const flushOrConfirm = useCallback(
    async (force = false): Promise<boolean> => {
      // Paused autosave reports nothing owed, but a conflicted draft is unsaved.
      if (!conflict && (await autosave.flush({ force }))) return true;
      return showConfirm(t('glStudio.unsavedBody'), {
        title: t('glStudio.unsavedTitle'),
        variant: 'warning',
        confirmLabel: t('glStudio.closeAnyway'),
        cancelLabel: t('glStudio.keepEditing'),
      });
    },
    [conflict, autosave, showConfirm, t]
  );

  const [resolving, setResolving] = useState(false);
  const reloadLatest = useCallback(async () => {
    if (!conflict) return;
    setResolving(true);
    try {
      onReloaded(await conflict.loadLatest());
    } catch {
      addToast?.(t('glStudio.reloadFailed'), 'error');
      setResolving(false);
    }
  }, [conflict, onReloaded, addToast, t]);
  const overwrite = useCallback(async () => {
    armOverwrite();
    setExternal(null);
    setResolving(true);
    await autosave.flush({ force: true });
    setResolving(false);
  }, [armOverwrite, autosave]);

  const driveFileId = meta?.driveFileId;
  // Puts back the draft an automatic reload replaced, saved over the revision it loaded.
  const restoreReplaced = useCallback(
    async (previous: GuidedLearningSet, base: number) => {
      const updatedAt = Math.max(Date.now(), base + 1);
      const restored = { ...previous, updatedAt };
      restoredRevisions.add(updatedAt);
      try {
        await onSave(restored, driveFileId, { expectedUpdatedAt: base });
      } catch {
        addToast?.(t('glStudio.undoClaudeFailed'), 'error');
        return;
      }
      onReloaded({ set: restored, updatedAt });
    },
    [restoredRevisions, onSave, driveFileId, onReloaded, addToast, t]
  );

  const loadStoredRevision = async (revision: GuidedLearningStoredRevision) => {
    const startToken = readDraftToken();
    const previous = buildSavedSet();
    let latest: GuidedLearningLatestSet;
    try {
      latest = await revision.loadLatest();
    } catch {
      setExternal(revision);
      return;
    }
    // An edit made while it loaded must not be thrown away.
    if (readDraftToken() !== startToken) {
      setExternal(revision);
      return;
    }
    onReloaded(latest);
    addToast?.(
      t(
        revision.byClaude
          ? 'glStudio.claudeChangesLoaded'
          : 'glStudio.externalChangesLoaded'
      ),
      'info',
      previous && !readOnly
        ? {
            label: t('glStudio.undoClaudeChanges'),
            onClick: () => void restoreReplaced(previous, latest.updatedAt),
          }
        : undefined
    );
  };
  const onStoredRevision = useEffectEvent(
    (revision: GuidedLearningStoredRevision) => {
      if (
        isOwnRevision(revision.updatedAt) ||
        restoredRevisions.has(revision.updatedAt)
      )
        return;
      setClaudeWrote(revision.byClaude);
      if (saveConflict) return;
      const busy =
        autosave.hasUnsavedWork ||
        autosave.status === 'saving' ||
        editorState.uploading ||
        editorState.gestureOpen;
      if (external || busy) setExternal(revision);
      else void loadStoredRevision(revision);
    }
  );
  useEffect(
    () => watchRevision?.((revision) => onStoredRevision(revision)),
    [watchRevision]
  );

  // Resolves true once the Studio has closed.
  const requestClose = useCallback(async (): Promise<boolean> => {
    const { uploading, imageUrls, title, description, abandonUploads } =
      editorState;
    if (uploading) {
      const closeAnyway = await showConfirm(t('glStudio.uploadingBody'), {
        title: t('glStudio.uploadingTitle'),
        variant: 'warning',
        confirmLabel: t('glStudio.closeAnyway'),
        cancelLabel: t('glStudio.keepEditing'),
      });
      if (!closeAnyway) return false;
      abandonUploads();
      if (imageUrls.length > 0 && !(await flushOrConfirm(true))) return false;
      closeEditor();
      return true;
    }
    if (
      imageUrls.length === 0 &&
      editorState.mode !== 'tour' &&
      (title.trim() || description.trim())
    ) {
      const discard = await showConfirm(t('glStudio.emptySetBody'), {
        title: t('glStudio.emptySetTitle'),
        variant: 'warning',
        confirmLabel: t('glStudio.discard'),
        cancelLabel: t('glStudio.keepEditing'),
      });
      if (discard) closeEditor();
      return discard;
    }
    if (!(await flushOrConfirm())) return false;
    closeEditor();
    return true;
  }, [editorState, showConfirm, t, flushOrConfirm, closeEditor]);

  // Hub targets that happen outside the Studio close it first.
  const leaveThen = useCallback(
    (next: () => void) => {
      void requestClose().then((closed) => {
        if (closed) next();
      });
    },
    [requestClose]
  );

  // Live tours are edited on the board, so the Studio saves and hands the set over.
  const editOnBoard = useCallback(async () => {
    if (conflict || readOnly || !(await autosave.flush({ force: true }))) {
      addToast?.(t('glStudio.editOnBoardFailed'), 'error');
      return;
    }
    closeEditor();
    requestEditTour({ setId: set.id });
  }, [conflict, readOnly, autosave, addToast, t, closeEditor, set.id]);

  // The draft travels to the classic editor, which keeps saving it, so nothing to confirm.
  const openClassic = useCallback(async () => {
    if (!onOpenClassic) return;
    await autosave.flush();
    onOpenClassic(buildSavedSet() ?? set);
  }, [onOpenClassic, autosave, buildSavedSet, set]);

  const choosePreset = useCallback((next: DevicePreset) => {
    setPreset(next);
    saveDevicePreset(next);
  }, []);

  const {
    steps,
    selectedStepId,
    setSelectedStepId,
    setCurrentImageIndex,
    deleteStep,
    deleteImage,
    duplicateStep,
    duplicateSlide,
    appendDraftedSet,
    copySteps,
    pasteSteps,
    currentImageIndex,
    imageUrls,
    undo,
    redo,
    undoIfLatest,
    canUndo,
    canRedo,
    clipboardStepCount,
  } = editorState;
  const liveTours = !!set.isBuilding;

  const selectStepAt = useCallback(
    (index: number) => {
      const step = steps[index];
      if (!step) return;
      setSelectedStepId(step.id);
      setCurrentImageIndex(step.imageIndex);
    },
    [steps, setSelectedStepId, setCurrentImageIndex]
  );

  const [pendingStepId, setPendingStepId] = useState(initialStepId);
  if (pendingStepId) {
    const opening = steps.find((s) => s.id === pendingStepId);
    setPendingStepId(undefined);
    if (opening) {
      setSelectedStepId(opening.id);
      setCurrentImageIndex(opening.imageIndex);
    }
  }

  const [welcomeOpen, setWelcomeOpen] = useState(false);
  // Picking a step or moving to another slide leaves the Welcome card.
  const [welcomeFrom, setWelcomeFrom] = useState({
    step: selectedStepId,
    slide: currentImageIndex,
  });
  if (
    welcomeFrom.step !== selectedStepId ||
    welcomeFrom.slide !== currentImageIndex
  ) {
    setWelcomeFrom({ step: selectedStepId, slide: currentImageIndex });
    if (selectedStepId !== null || welcomeFrom.slide !== currentImageIndex)
      setWelcomeOpen(false);
  }
  const welcomeShown = welcomeOpen && selectedStepId === null;
  const selectWelcome = useCallback(() => {
    setSelectedStepId(null);
    setWelcomeOpen(true);
    setPropertiesOpen(true);
  }, [setSelectedStepId]);
  const selectSlide = useCallback(
    (index: number) => {
      setWelcomeOpen(false);
      setCurrentImageIndex(index);
    },
    [setCurrentImageIndex]
  );

  // Every delete is undoable from its toast; none asks first.
  const toastUndoFor = useCallback(
    (tag: object) => () => {
      if (!undoIfLatest(tag)) addToast?.(t('glStudio.undoFromHeader'), 'info');
    },
    [undoIfLatest, addToast, t]
  );
  const deleteStepWithUndo = useCallback(
    (id: string) => {
      const tag = {};
      const n = steps.findIndex((s) => s.id === id) + 1;
      deleteStep(id, tag);
      addToast?.(t('glStudio.stepDeleted', { n }), 'info', {
        label: t('glStudio.undo'),
        onClick: toastUndoFor(tag),
      });
    },
    [steps, deleteStep, addToast, t, toastUndoFor]
  );
  const deleteSlideWithUndo = useCallback(
    (index: number) => {
      const tag = {};
      deleteImage(index, tag);
      addToast?.(t('glStudio.slideDeleted', { n: index + 1 }), 'info', {
        label: t('glStudio.undo'),
        onClick: toastUndoFor(tag),
      });
    },
    [deleteImage, addToast, t, toastUndoFor]
  );
  // The draft joins this set as one undoable edit; the set keeps its id.
  const appendDrafted = useCallback(
    (drafted: GuidedLearningSet) => {
      setShowAiGen(false);
      const tag = {};
      const count = appendDraftedSet(drafted, tag);
      if (count === 0) return;
      addToast?.(t('glStudio.aiSlidesAdded', { count }), 'success', {
        label: t('glStudio.undo'),
        onClick: toastUndoFor(tag),
      });
    },
    [appendDraftedSet, addToast, t, toastUndoFor]
  );
  const deleteSelected = useCallback(() => {
    if (selectedStepId) deleteStepWithUndo(selectedStepId);
  }, [selectedStepId, deleteStepWithUndo]);

  // With no step selected, the current slide is what Duplicate copies.
  const duplicateSelection = useCallback(() => {
    if (selectedStepId) duplicateStep(selectedStepId);
    else if (imageUrls.length > 0) duplicateSlide(currentImageIndex);
  }, [
    selectedStepId,
    duplicateStep,
    duplicateSlide,
    imageUrls.length,
    currentImageIndex,
  ]);
  const copyStepWithToast = useCallback(
    (id: string) => {
      const count = copySteps([id]);
      if (count > 0) addToast?.(t('glStudio.stepsCopied', { count }), 'info');
    },
    [copySteps, addToast, t]
  );

  const canCopyForClaude = canAccessFeature('claude-connector');
  // Saves first so Claude reads exactly what the teacher sees.
  const copyForClaude = useCallback(
    async (target: ClaudePromptTarget) => {
      const unsavable =
        conflict !== null ||
        readOnly ||
        editorState.uploading ||
        (editorState.imageUrls.length === 0 && editorState.mode !== 'tour');
      const saved = !unsavable && (await autosave.flush());
      const latest = saved ? buildSavedSet() : null;
      if (!latest) {
        addToast?.(t('glStudio.copyForClaudeFailed'), 'error');
        return;
      }
      await copyLinkWithToast(
        buildClaudePrompt(latest, target, { dev: isDevProject() }),
        (message, type) => addToast?.(message, type),
        {
          success: t('glStudio.copiedForClaude'),
          failure: t('glStudio.clipboardFailed'),
          failureType: 'error',
        }
      );
    },
    [
      conflict,
      readOnly,
      editorState.uploading,
      editorState.imageUrls.length,
      editorState.mode,
      autosave,
      buildSavedSet,
      addToast,
      t,
    ]
  );
  const copySlideForClaude = useCallback(
    (slideIndex: number) => void copyForClaude({ kind: 'slide', slideIndex }),
    [copyForClaude]
  );
  const copyStepForClaude = useCallback(
    (stepId: string) => void copyForClaude({ kind: 'step', stepId }),
    [copyForClaude]
  );

  const [playing, setPlaying] = useState<{
    set: GuidedLearningSet;
    startStepId: string | null;
  } | null>(null);
  // The step the player last showed, so leaving play mode selects it.
  const lastPlayedRef = useRef<string | null>(null);
  const startPlay = useCallback(() => {
    if (steps.length === 0) return;
    lastPlayedRef.current = null;
    setPlaying({
      set: buildSavedSet() ?? set,
      startStepId: selectedStepId ?? steps[0].id,
    });
  }, [steps, buildSavedSet, set, selectedStepId]);
  const exitPlay = useCallback(() => {
    setPlaying(null);
    const lastId = lastPlayedRef.current;
    const shown = lastId ? steps.find((s) => s.id === lastId) : undefined;
    if (!shown) return;
    setSelectedStepId(shown.id);
    setCurrentImageIndex(shown.imageIndex);
  }, [steps, setSelectedStepId, setCurrentImageIndex]);

  const tools = useCanvasTools(editorState, preset);
  const { rows: canvasRows, typeRows, deleteFocusedVertex } = tools;

  const selectedIndex = steps.findIndex((s) => s.id === selectedStepId);
  const editKeymap = useMemo<StudioShortcut[]>(
    () => [
      ...typeRows,
      { id: 'play', key: ' ', shift: true, run: startPlay },
      // Shift+/ on most layouts, a plain key on some.
      { id: 'help', key: '?', shift: true, run: () => setShortcutsOpen(true) },
      { id: 'help-plain', key: '?', run: () => setShortcutsOpen(true) },
      { id: 'undo', key: 'z', mod: true, run: undo },
      { id: 'redo', key: 'z', mod: true, shift: true, run: redo },
      { id: 'redo-y', key: 'y', mod: true, run: redo },
      {
        id: 'duplicate',
        key: 'd',
        mod: true,
        when: () => selectedStepId !== null || imageUrls.length > 0,
        run: duplicateSelection,
      },
      {
        id: 'copy-step',
        key: 'c',
        mod: true,
        // A text selection keeps the browser's own copy.
        when: () => selectedStepId !== null && !hasTextSelection(),
        run: () => {
          if (selectedStepId) copyStepWithToast(selectedStepId);
        },
      },
      {
        id: 'paste-steps',
        key: 'v',
        mod: true,
        // Otherwise the browser's paste runs, so a newer copied image still becomes a slide.
        when: () => imageUrls.length > 0 && stepClipboardIsLatest(),
        run: () => pasteSteps(),
      },
      {
        id: 'delete',
        key: 'Delete',
        run: (e) => {
          if (!deleteFocusedVertex(e)) deleteSelected();
        },
      },
      {
        id: 'prev-step',
        key: '[',
        run: () => selectStepAt(Math.max(0, selectedIndex - 1)),
      },
      {
        id: 'next-step',
        key: ']',
        run: () =>
          selectStepAt(
            selectedIndex < 0
              ? 0
              : Math.min(steps.length - 1, selectedIndex + 1)
          ),
      },
      ...canvasRows,
    ],
    [
      undo,
      redo,
      deleteSelected,
      deleteFocusedVertex,
      canvasRows,
      typeRows,
      selectStepAt,
      selectedIndex,
      steps.length,
      startPlay,
      selectedStepId,
      imageUrls.length,
      duplicateSelection,
      copyStepWithToast,
      pasteSteps,
    ]
  );
  const playKeymap = useMemo<StudioShortcut[]>(
    () => [
      {
        id: 'exit-play',
        key: 'Escape',
        run: exitPlay,
      },
      {
        id: 'exit-play-toggle',
        key: ' ',
        shift: true,
        run: exitPlay,
      },
    ],
    [exitPlay]
  );
  const shortcutsEnabled =
    !showAiGen && !currentDialog && !readOnly && !shortcutsOpen;
  useStudioFocusTrap(
    rootRef,
    !showAiGen && !currentDialog && !capturing && !shortcutsOpen
  );
  useStudioShortcuts(playing ? playKeymap : editKeymap, {
    // An open dialog owns the keyboard, Escape included; a read-only set takes no edits.
    enabled: shortcutsEnabled,
    editing: !playing && tools.editingStepId !== null,
  });

  // A browser paste with no image in it pastes copied steps, e.g. after the author switched windows.
  const onPasteEvent = useEffectEvent((e: ClipboardEvent) => {
    if (e.defaultPrevented || isTypingTarget(e.target)) return;
    if (tools.editingStepId !== null || imageUrls.length === 0) return;
    const hasFiles = Array.from(e.clipboardData?.files ?? []).some((f) =>
      f.type.startsWith('image/')
    );
    if (hasFiles) return;
    if (pasteSteps() > 0) e.preventDefault();
  });
  // Empty deps: counts as an open modal for its whole lifetime so the widget toolbar and dashboard Escape stand down.
  useEffect(() => {
    acquireBodyScrollLock();
    incrementOpenModalCount();
    return () => {
      decrementOpenModalCount();
      releaseBodyScrollLock();
    };
  }, []);

  const pasteListening = shortcutsEnabled && !playing;
  useEffect(() => {
    if (!pasteListening) return;
    window.addEventListener('paste', onPasteEvent);
    return () => window.removeEventListener('paste', onPasteEvent);
  }, [pasteListening]);

  const canUseAi =
    !readOnly &&
    canAccessFeature('gemini-functions') &&
    canAccessFeature('guided-learning-ai');
  const canRecordTour = isAdmin === true;

  const canvasDrop = useFileDrop(
    (files) => void editorState.uploadFromFiles(files),
    !playing && !readOnly
  );
  const pasteBlocked =
    typeof navigator === 'undefined' || !navigator.clipboard?.read
      ? t('glStudio.hubPasteUnsupported')
      : clipboardStepCount > 0 && stepClipboardIsLatest()
        ? t('glStudio.hubPasteStepsWaiting')
        : null;

  const folderButtonRef = useRef<HTMLButtonElement>(null);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const folderPickerEnabled = Boolean(folders && onFolderChange);
  const currentFolder =
    folderId != null ? (folders?.find((f) => f.id === folderId) ?? null) : null;
  const folderLabel =
    folderId == null
      ? t('glStudio.noFolder')
      : currentFolder
        ? t('glStudio.inFolder', { name: currentFolder.name })
        : t('glStudio.folderMissing');

  const stepCount = steps.length;

  // Below ~1100px the less-used header actions fold into one menu.
  const overflowItems: StudioMenuItem[] = compact
    ? [
        ...(canUseAi
          ? [
              {
                id: 'draft-ai',
                label: t('glStudio.draftWithAi'),
                icon: Wand2,
                onSelect: () => setShowAiGen(true),
              },
            ]
          : []),
        ...(folderPickerEnabled
          ? [
              {
                id: 'folder',
                label: folderLabel,
                icon: folderId == null ? Inbox : FolderIcon,
                onSelect: () => setFolderPickerOpen(true),
              },
            ]
          : []),
        ...(canCopyForClaude
          ? [
              {
                id: 'copy-for-claude',
                label: t('glStudio.copyForClaude'),
                icon: ClipboardCopy,
                onSelect: () => void copyForClaude({ kind: 'activity' }),
              },
            ]
          : []),
        {
          id: 'shortcuts',
          label: t('glStudio.shortcutsOpen'),
          icon: Keyboard,
          onSelect: () => setShortcutsOpen(true),
        },
        ...(onOpenClassic
          ? [
              {
                id: 'classic',
                label: t('glStudio.openClassicEditor'),
                icon: History,
                onSelect: () => void openClassic(),
              },
            ]
          : []),
      ]
    : [];

  return createPortal(
    <WidgetAccentScope>
      <div
        ref={rootRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('glStudio.dialogLabel')}
        tabIndex={-1}
        data-testid="gl-studio"
        className="fixed inset-0 flex flex-col bg-slate-100 focus:outline-hidden"
        style={{ zIndex: Z_INDEX.modalContent }}
      >
        <EditorHeader
          title={editorState.title}
          onTitleChange={readOnly ? () => undefined : editorState.setTitle}
          titleReadOnly={readOnly}
          titlePlaceholder={t('glStudio.titlePlaceholder')}
          subtitle={t('glStudio.stepCount', { count: stepCount })}
          notice={
            autosave.error instanceof SetTooLargeError
              ? autosave.error.message
              : editorState.imageUrls.length === 0 &&
                  editorState.mode !== 'tour'
                ? t('glStudio.needSlide')
                : !editorState.title.trim()
                  ? t('glStudio.needTitle')
                  : null
          }
          autosaveStatus={autosave.status}
          onRetrySave={() => void autosave.flush()}
          onDraftWithAi={
            canUseAi && !compact ? () => setShowAiGen(true) : undefined
          }
          onOpenClassic={
            onOpenClassic && !compact ? () => void openClassic() : undefined
          }
          onClose={() => void requestClose()}
          backLabel={asPage?.backLabel}
          compact={compact}
          extras={
            <>
              {!playing && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    {...tourAttr('studio.undo')}
                    onClick={undo}
                    disabled={!canUndo || readOnly}
                    aria-label={t('glStudio.undo')}
                    title={t('glStudio.undo')}
                    data-testid="gl-studio-undo"
                    className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    {...tourAttr('studio.redo')}
                    onClick={redo}
                    disabled={!canRedo || readOnly}
                    aria-label={t('glStudio.redo')}
                    title={t('glStudio.redo')}
                    data-testid="gl-studio-redo"
                    className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    <Redo2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
              {!playing && (
                <button
                  type="button"
                  {...tourAttr('studio.play')}
                  onClick={startPlay}
                  disabled={stepCount === 0}
                  title={t('glStudio.playShortcut')}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-slate-400 disabled:opacity-40"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {t('glStudio.playFromHere')}
                </button>
              )}
              <DevicePresetPicker
                preset={preset}
                onChange={choosePreset}
                compact={compact}
              />
              {canCopyForClaude && !compact && (
                <button
                  type="button"
                  {...tourAttr('studio.copy-for-claude')}
                  onClick={() => void copyForClaude({ kind: 'activity' })}
                  aria-label={t('glStudio.copyForClaude')}
                  title={t('glStudio.copyForClaude')}
                  data-testid="gl-studio-copy-for-claude"
                  className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
                >
                  <ClipboardCopy className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
              {!compact && (
                <button
                  type="button"
                  {...tourAttr('studio.shortcuts')}
                  onClick={() => setShortcutsOpen(true)}
                  aria-label={t('glStudio.shortcutsOpen')}
                  title={t('glStudio.shortcutsOpen')}
                  aria-haspopup="dialog"
                  data-testid="gl-studio-shortcuts-button"
                  className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
                >
                  <Keyboard className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                {...tourAttr('studio.properties')}
                onClick={() => setPropertiesOpen((v) => !v)}
                aria-expanded={propertiesOpen}
                aria-controls="gl-studio-properties"
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:border-slate-400 lg:hidden"
              >
                <PanelRight className="h-4 w-4" aria-hidden="true" />
                {t('glStudio.properties')}
              </button>
              {compact && (
                <div ref={moreRef}>
                  <StudioMenu
                    label={t('glStudio.moreActions')}
                    items={overflowItems}
                    testId="gl-studio-more"
                    anchor={tourAttr('studio.more-actions')}
                    itemAnchor={(id) =>
                      tourFieldAttr('studio.menu-item', 'guided-learning', id)
                    }
                    iconClassName="h-5 w-5"
                    triggerClassName="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
                  />
                </div>
              )}
              {folderPickerEnabled && !compact && (
                <button
                  {...tourAttr('studio.folder')}
                  ref={folderButtonRef}
                  type="button"
                  onClick={() => setFolderPickerOpen((v) => !v)}
                  title={folderLabel}
                  aria-label={folderLabel}
                  aria-expanded={folderPickerOpen}
                  aria-haspopup="dialog"
                  className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
                >
                  {folderId == null ? (
                    <Inbox className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <FolderIcon className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              )}
            </>
          }
        />
        {conflict && (
          <div
            role="alert"
            data-testid="gl-studio-conflict"
            className="flex flex-wrap items-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1">
              <strong className="font-bold">
                {t(
                  claudeWrote
                    ? 'glStudio.claudeConflictTitle'
                    : 'glStudio.conflictTitle'
                )}
              </strong>{' '}
              {t(
                claudeWrote
                  ? 'glStudio.claudeConflictBody'
                  : 'glStudio.conflictBody'
              )}
            </p>
            <button
              type="button"
              {...tourAttr('studio.conflict-reload')}
              onClick={() => void reloadLatest()}
              disabled={resolving}
              className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {t(
                claudeWrote
                  ? 'glStudio.claudeConflictLoad'
                  : 'glStudio.conflictReload'
              )}
            </button>
            <button
              type="button"
              {...tourAttr('studio.conflict-overwrite')}
              onClick={() => void overwrite()}
              disabled={resolving}
              className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {t(
                claudeWrote
                  ? 'glStudio.claudeConflictKeep'
                  : 'glStudio.conflictOverwrite'
              )}
            </button>
          </div>
        )}
        {readOnly && (
          <p
            role="status"
            data-testid="gl-studio-read-only"
            className="flex items-center gap-2 border-b border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-700"
          >
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t('glStudio.newerVersion')}
          </p>
        )}
        {smallScreen && !noteDismissed && (
          <div
            data-testid="gl-studio-small-screen-note"
            className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600"
          >
            <Laptop
              className="h-4 w-4 shrink-0 text-slate-500"
              aria-hidden="true"
            />
            <p className="min-w-0 flex-1">{t('glStudio.smallScreenNote')}</p>
            <button
              type="button"
              {...tourAttr('studio.dismiss-note')}
              onClick={dismissNote}
              aria-label={t('glStudio.dismissSmallScreenNote')}
              title={t('glStudio.dismissSmallScreenNote')}
              className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <div
          // Read-only sets can still be played from the header.
          inert={readOnly && !playing}
          className={`relative grid min-h-0 flex-1 ${
            filmstripCollapsed
              ? 'grid-cols-[52px_minmax(0,1fr)] lg:grid-cols-[52px_minmax(0,1fr)_360px]'
              : 'grid-cols-[200px_minmax(0,1fr)] lg:grid-cols-[200px_minmax(0,1fr)_360px]'
          }`}
        >
          <StudioFilmstrip
            state={editorState}
            onDeleteSlide={deleteSlideWithUndo}
            collapsed={filmstripCollapsed}
            onToggleCollapsed={() => setFilmstripCollapsed((v) => !v)}
            onCopyForClaude={canCopyForClaude ? copySlideForClaude : undefined}
            onSelectSlide={selectSlide}
            onSelectWelcome={selectWelcome}
            welcomeSelected={welcomeShown}
          />
          <div className="flex min-h-0 min-w-0 flex-col">
            <main
              ref={canvasRef}
              data-testid="gl-studio-canvas-drop"
              className="relative min-h-0 flex-1 p-6"
              {...canvasDrop.handlers}
            >
              {playing ? (
                <StudioPlayMode
                  set={playing.set}
                  preset={preset}
                  startStepId={playing.startStepId}
                  onStepShown={(id) => {
                    lastPlayedRef.current = id;
                  }}
                  onExit={exitPlay}
                />
              ) : welcomeShown ? (
                <StudioWelcomePreview
                  title={editorState.title}
                  enabled={editorState.welcomeEnabled}
                  message={editorState.welcomeMessage}
                  imageUrl={editorState.welcomeImageUrl}
                  imageAlt={editorState.welcomeImageAlt}
                />
              ) : imageUrls.length === 0 ? (
                <StudioStartHub
                  onFiles={(files) => void editorState.uploadFromFiles(files)}
                  onPaste={() => void editorState.uploadFromClipboard()}
                  pasteBlocked={pasteBlocked}
                  onCapture={() => setCapturing(true)}
                  uploadProgress={editorState.uploadProgress}
                  onRecordTour={
                    canRecordTour
                      ? () => leaveThen(requestRecordTour)
                      : undefined
                  }
                  onDraftWithAi={
                    canUseAi ? () => setShowAiGen(true) : undefined
                  }
                  onImport={onImport ? () => leaveThen(onImport) : undefined}
                />
              ) : (
                <StudioCanvas
                  state={editorState}
                  tools={tools}
                  setId={set.id}
                  preset={preset}
                  onDeleteStep={deleteStepWithUndo}
                />
              )}
              {canvasDrop.active && (
                <div
                  data-testid="gl-studio-drop-overlay"
                  className="pointer-events-none absolute inset-3 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-blue-primary bg-white/85 text-sm font-bold text-brand-blue-primary"
                >
                  <Upload className="h-6 w-6" aria-hidden="true" />
                  {t('glStudio.dropToAdd')}
                </div>
              )}
            </main>
            <StudioTimeline
              state={editorState}
              onCopyStep={copyStepWithToast}
              onCopyForClaude={canCopyForClaude ? copyStepForClaude : undefined}
            />
          </div>
          {propertiesOpen && (
            <button
              type="button"
              aria-label={t('glStudio.closeProperties')}
              {...tourAttr('studio.properties-close')}
              onClick={() => setPropertiesOpen(false)}
              className="absolute inset-0 z-10 bg-slate-900/30 lg:hidden"
            />
          )}
          <aside
            id="gl-studio-properties"
            aria-label={t('glStudio.properties')}
            data-open={propertiesOpen}
            className={`absolute inset-y-0 right-0 z-20 w-[360px] max-w-full overflow-y-auto border-l border-slate-200 bg-white shadow-xl transition-transform custom-scrollbar lg:static lg:z-auto lg:w-auto lg:translate-x-0 lg:shadow-none ${
              propertiesOpen
                ? 'translate-x-0'
                : 'invisible translate-x-full lg:visible'
            }`}
          >
            <StudioPropertiesPanel
              state={editorState}
              onDeleteStep={deleteStepWithUndo}
              canvasRef={canvasRef}
              welcomeSelected={welcomeShown}
              onEditOnBoard={
                liveTours && isAdmin === true && !readOnly
                  ? () => void editOnBoard()
                  : undefined
              }
              canOfferTour={liveTours}
            />
          </aside>
        </div>
        {capturing && (
          <ScreenCaptureModal
            mode="snap"
            onAddMedia={editorState.addCapturedMedia}
            onClose={() => setCapturing(false)}
          />
        )}
        {showAiGen && canUseAi && (
          <GuidedLearningAIGenerator
            mediaHome={editorState.mediaHome}
            onClose={() => setShowAiGen(false)}
            onGenerated={appendDrafted}
          />
        )}
        {shortcutsOpen && (
          <StudioShortcutSheet onClose={() => setShortcutsOpen(false)} />
        )}
        {folderPickerEnabled && folderPickerOpen && (
          <FolderPickerPopover
            variant="popover"
            anchorRef={compact ? moreRef : folderButtonRef}
            folders={folders ?? []}
            selectedFolderId={folderId ?? null}
            onSelect={(next) => onFolderChange?.(next)}
            onClose={() => setFolderPickerOpen(false)}
            title={t('glStudio.selectFolder')}
            rootAnchor={tourAttr('gl-folder-picker.root')}
            rowAnchor={(id) =>
              tourFieldAttr('gl-folder-picker.folder', 'guided-learning', id)
            }
          />
        )}
      </div>
    </WidgetAccentScope>,
    document.body
  );
};
