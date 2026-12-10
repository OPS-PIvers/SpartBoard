import React, {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Loader2,
} from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { ModalHeader } from './ModalHeader';
import { EditableHeaderTitle } from './EditableHeaderTitle';
import { useDialog } from '@/context/useDialog';
import { DashboardContext } from '@/context/DashboardContextValue';
import { useAutosave, type AutosaveStatus } from '@/hooks/useAutosave';
import { usePageHistoryEntry } from '@/hooks/usePageHistoryEntry';
import { EditorAutosaveContext } from './editorAutosaveContext';
import { tourTypeAttr, type TourAnchorAttrs } from '@/config/tourAnchors';

export interface EditorAutosaveConfig {
  /**
   * Any value whose identity changes on every draft edit. Restarts the quiet
   * period, so continuous typing produces one write rather than one a second.
   */
  draftToken: unknown;
  /**
   * Identifies the record being edited, so pointing the editor at a different
   * one re-baselines instead of writing it straight back.
   */
  resetKey?: unknown;
  /** Off while the editor can't persist yet (no record, an upload in flight). */
  enabled?: boolean;
  /** Quiet period after the last edit. */
  delayMs?: number;
}

export const AutosaveIndicator: React.FC<{
  status: AutosaveStatus;
  onRetry: () => void;
  /** White text for a coloured modal header. */
  onAccent?: boolean;
}> = ({ status, onRetry, onAccent = false }) => {
  const tone = onAccent ? 'text-white/85' : 'text-slate-500';
  // On a phone-width header the icon alone keeps room for the title.
  const label = onAccent ? 'sr-only sm:not-sr-only' : undefined;
  if (status === 'error') {
    return (
      <div
        className={`flex items-center gap-2 text-sm font-bold ${onAccent ? 'text-white' : 'text-red-600'}`}
      >
        <AlertTriangle className="w-4 h-4" aria-hidden="true" />
        <span role="status">Couldn&rsquo;t save</span>
        <button
          onClick={onRetry}
          className={
            onAccent
              ? 'px-3 py-1 rounded-lg text-xs font-bold text-red-700 bg-white hover:bg-red-50 transition-colors'
              : 'px-3 py-1 rounded-lg text-xs font-bold text-white bg-red-600 hover:bg-red-500 transition-colors'
          }
        >
          Try again
        </button>
      </div>
    );
  }
  if (status === 'saving') {
    return (
      <div className={`flex items-center gap-1.5 text-sm font-bold ${tone}`}>
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span role="status" className={label}>
          Saving…
        </span>
      </div>
    );
  }
  if (status === 'pending') {
    return (
      <div
        className={`flex items-center gap-1.5 text-sm font-bold ${onAccent ? 'text-white/70' : 'text-slate-400'}`}
      >
        <span role="status">Unsaved changes</span>
      </div>
    );
  }
  if (status === 'saved') {
    return (
      <div className={`flex items-center gap-1.5 text-sm font-bold ${tone}`}>
        <Check className="w-4 h-4" aria-hidden="true" />
        <span role="status" className={label}>
          Saved
        </span>
      </div>
    );
  }
  return null;
};

interface EditorModalShellProps {
  isOpen: boolean;
  title: string;
  subtitle?: React.ReactNode;
  /**
   * When provided, the title renders as an inline-editable input bound to
   * this callback. Lets editors reuse the header as the title input
   * surface and drop the duplicate title field from their body.
   */
  onTitleChange?: (next: string) => void;
  /** Placeholder for the editable title input. Ignored when `onTitleChange` is omitted. */
  titlePlaceholder?: string;
  /**
   * Optional right-aligned slot in the header (renders between the
   * title and the close button). Used for compact actions that belong
   * with metadata rather than the body — e.g. a folder picker icon.
   */
  headerExtras?: React.ReactNode;
  isDirty: boolean;
  isSaving?: boolean;
  saveLabel?: string;
  saveDisabled?: boolean;
  footerExtras?: React.ReactNode;
  /** Editors that persist on their own drop the Save button and the footer Close; the header X closes. */
  hideSaveButton?: boolean;
  /** Right-aligned footer slot; when set, a footer Close moves to the footer's left edge. */
  footerEnd?: React.ReactNode;
  /** Drops the header X so the footer Close is the only way out. */
  hideHeaderClose?: boolean;
  onSave: () => void | Promise<void>;
  /**
   * Turns the Save button into a save-state line and persists on a quiet
   * period after each edit. `onSave` then means "persist" only — the shell
   * owns closing, and must not be closed by the caller's handler.
   */
  autosave?: EditorAutosaveConfig;
  /**
   * What still has to be filled in before the item can be used. Shown in the
   * footer under autosave, where validation no longer gates the save.
   */
  incompleteNotice?: string | null;
  onClose: () => void;
  confirmDiscardMessage?: string;
  confirmDiscardTitle?: string;
  maxWidth?: string;
  className?: string;
  bodyClassName?: string;
  /**
   * Message shown via toast when `onSave` rejects. Set `false` to suppress
   * the toast when the caller surfaces its own error UI (e.g. inline banner).
   */
  saveErrorMessage?: string | false;
  /** Offers the "View full screen" toggle. */
  allowFullscreen?: boolean;
  /** Offers "Open in new window", so the editor can sit on a second screen. */
  allowPopOut?: boolean;
  /** Widget type that scopes the title and Close live-tour anchors; omit to leave them untagged. */
  tourScope?: string;
  /** Live-tour anchor for the Save button. */
  saveAnchor?: TourAnchorAttrs;
  /** Header colour (a widget's library accent); defaults to brand blue. */
  headerAccent?: string;
  /** Renders as a page filling its parent, with a back arrow in place of the X (the Library page). */
  asPage?: { backLabel: string };
  children: React.ReactNode;
}

/**
 * Shared shell for full-screen editor modals (Quiz, Video Activity,
 * Guided Learning, MiniApp, etc.).
 *
 * Provides consistent chrome: sticky header with title + close, scrollable
 * body, sticky footer with Cancel + Save, and a dirty-state guard that
 * prompts before discarding unsaved changes.
 *
 * Pass `autosave` and the Save button becomes a save-state line: the shell
 * persists after each quiet period, flushes on close, and drops the discard
 * prompt, since there is no longer an unsaved draft to discard.
 *
 * Parent owns draft state and `isDirty` computation; the shell just handles
 * presentation, the close-confirm flow, and the saving spinner.
 */
export const EditorModalShell: React.FC<EditorModalShellProps> = ({
  isOpen,
  title,
  subtitle,
  onTitleChange,
  titlePlaceholder,
  headerExtras,
  isDirty,
  isSaving = false,
  saveLabel = 'Save',
  saveDisabled = false,
  footerExtras,
  footerEnd,
  hideHeaderClose = false,
  hideSaveButton = false,
  onSave,
  autosave,
  incompleteNotice,
  onClose,
  confirmDiscardMessage = 'You have unsaved changes. Discard them?',
  confirmDiscardTitle = 'Discard changes?',
  maxWidth = 'max-w-7xl',
  className = 'h-[85vh]',
  bodyClassName = 'px-6 py-5',
  saveErrorMessage = 'Could not save your changes. Please try again.',
  allowFullscreen = true,
  allowPopOut = false,
  tourScope,
  saveAnchor,
  headerAccent,
  asPage,
  children,
}) => {
  const [fullscreen, setFullscreen] = useState(false);
  const [poppedOut, setPoppedOut] = useState(false);
  const isFullscreen = (allowFullscreen && fullscreen) || poppedOut;
  const { showConfirm, showAlert } = useDialog();
  // Optional: LMS iframes (Classroom add-on, Schoology) mount editors with no DashboardProvider.
  const addToast = useContext(DashboardContext)?.addToast;

  // "Latest ref" mirrors of the caller's handlers, synced in a layout effect
  // (the lint config forbids ref writes during render). Editors typically
  // define `onSave` inline (new identity every render), which would
  // re-create the memoized header/footer below on every keystroke;
  // dispatching through a ref keeps `requestClose` / `handleSave` stable
  // while still invoking the latest handler at click time.
  const onSaveRef = useRef(onSave);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onSaveRef.current = onSave;
    onCloseRef.current = onClose;
  });

  const autosaveOn = autosave !== undefined && (autosave.enabled ?? true);
  const persist = useCallback(() => onSaveRef.current(), []);
  const autosaveCtl = useAutosave({
    draftToken: autosave?.draftToken,
    resetKey: autosave?.resetKey,
    enabled: autosaveOn,
    delayMs: autosave?.delayMs,
    onSave: persist,
  });

  // Destructured so the memoized footer below depends on a primitive and a
  // stable callback, not on the controller object, which is new every render.
  const autosaveStatus = autosaveCtl.status;
  const autosaveFlush = autosaveCtl.flush;
  const autosaveContext = useMemo(
    () =>
      autosaveOn ? { status: autosaveStatus, flush: autosaveFlush } : null,
    [autosaveOn, autosaveStatus, autosaveFlush]
  );

  // Read inside the stable `requestClose` below without re-creating it (and
  // the memoized footer) every time the save state ticks.
  const autosaveRef = useRef(autosaveCtl);
  const autosaveOnRef = useRef(autosaveOn);
  useLayoutEffect(() => {
    autosaveRef.current = autosaveCtl;
    autosaveOnRef.current = autosaveOn;
  });

  const requestClose = useCallback(async (): Promise<boolean> => {
    if (autosaveOnRef.current) {
      const saved = await autosaveRef.current.flush();
      if (!saved) {
        const leave = await showConfirm(
          'Your latest changes could not be saved. Closing now will lose them.',
          {
            title: 'Close without saving?',
            variant: 'warning',
            confirmLabel: 'Close anyway',
            cancelLabel: 'Keep editing',
          }
        );
        if (!leave) return false;
      }
      onCloseRef.current();
      return true;
    }
    if (isSaving) return false;
    if (!isDirty) {
      onCloseRef.current();
      return true;
    }
    const ok = await showConfirm(confirmDiscardMessage, {
      title: confirmDiscardTitle,
      variant: 'warning',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
    });
    if (ok) onCloseRef.current();
    return ok;
  }, [
    isDirty,
    isSaving,
    showConfirm,
    confirmDiscardMessage,
    confirmDiscardTitle,
  ]);

  const handleSave = useCallback(async () => {
    if (saveDisabled || isSaving) return;
    try {
      await onSaveRef.current();
    } catch (error) {
      // Catch here prevents an unhandled promise rejection from the
      // `void handleSave()` click handler below. We surface it via toast
      // so callers that don't wrap onSave themselves still fail loudly.
      console.error('Failed to save editor modal changes.', error);
      if (saveErrorMessage !== false) {
        const detail = error instanceof Error ? error.message : null;
        const message = detail
          ? `${saveErrorMessage} (${detail})`
          : saveErrorMessage;
        if (addToast) addToast(message, 'error');
        else void showAlert(message, { variant: 'error' });
      }
    }
  }, [saveDisabled, isSaving, saveErrorMessage, addToast, showAlert]);

  // One way out: a footer Close only when there is no header X; Cancel stays beside Save.
  const footerCloseShown = hideHeaderClose || (!hideSaveButton && !autosaveOn);

  // Memoized chrome: a body-content render (e.g. a question keystroke)
  // reuses these elements so React bails out of the header/footer subtrees;
  // only chrome inputs (title, isSaving, isDirty via requestClose, …)
  // re-render them.
  const customHeader = useMemo(
    () => (
      <ModalHeader
        accent={headerAccent}
        square={isFullscreen || Boolean(asPage)}
        leading={
          asPage ? (
            <button
              type="button"
              onClick={() => void requestClose()}
              {...(tourScope ? tourTypeAttr('editor.back', tourScope) : {})}
              aria-label={asPage.backLabel}
              title={asPage.backLabel}
              className="relative touch-target-expand -ml-2 shrink-0 rounded-lg p-1.5 text-white hover:bg-white/20"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden />
            </button>
          ) : undefined
        }
        title={
          onTitleChange ? (
            <EditableHeaderTitle
              id="editor-modal-shell-title"
              value={title}
              onChange={onTitleChange}
              placeholder={titlePlaceholder ?? 'Untitled'}
              ariaLabel="Title"
              onAccent
              tourAttrs={
                tourScope ? tourTypeAttr('editor.title', tourScope) : undefined
              }
            />
          ) : (
            <h3
              id="editor-modal-shell-title"
              className="font-black text-lg text-white truncate"
            >
              {title}
            </h3>
          )
        }
        subtitle={subtitle}
        actions={
          autosaveOn || headerExtras ? (
            <>
              {autosaveOn && (
                <AutosaveIndicator
                  status={autosaveStatus}
                  onRetry={() => void autosaveFlush()}
                  onAccent
                />
              )}
              {headerExtras}
            </>
          ) : undefined
        }
        fullscreen={isFullscreen}
        onFullscreenToggle={
          allowFullscreen && !asPage && !poppedOut
            ? () => setFullscreen((v) => !v)
            : undefined
        }
        poppedOut={poppedOut}
        onPopOutToggle={
          allowPopOut && !asPage ? () => setPoppedOut((v) => !v) : undefined
        }
        onClose={
          hideHeaderClose || asPage ? undefined : () => void requestClose()
        }
        closeAttrs={
          tourScope && !footerCloseShown
            ? tourTypeAttr('editor.close', tourScope)
            : undefined
        }
      />
    ),
    [
      hideHeaderClose,
      footerCloseShown,
      autosaveOn,
      autosaveStatus,
      autosaveFlush,
      onTitleChange,
      title,
      titlePlaceholder,
      subtitle,
      headerExtras,
      requestClose,
      allowFullscreen,
      isFullscreen,
      allowPopOut,
      poppedOut,
      tourScope,
      headerAccent,
      asPage,
    ]
  );

  const footer = useMemo(() => {
    const footerEmpty =
      !footerCloseShown &&
      (hideSaveButton || autosaveOn) &&
      !footerEnd &&
      !footerExtras &&
      !incompleteNotice;
    if (footerEmpty) return null;
    const closeButton = footerCloseShown && (
      <Button
        type="button"
        variant="quiet"
        textCase="sentence"
        shape="xl"
        onClick={() => void requestClose()}
        {...(tourScope ? tourTypeAttr('editor.close', tourScope) : {})}
      >
        {hideSaveButton || autosaveOn ? 'Close' : 'Cancel'}
      </Button>
    );
    return (
      <div className="flex items-center justify-between gap-3 px-6 py-3">
        <div className="flex items-center gap-2 min-w-0">
          {footerEnd && closeButton}
          {footerExtras}
          {incompleteNotice && (
            <div
              role="status"
              className="flex items-center gap-1.5 min-w-0 text-xs font-bold text-amber-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                Not ready to use yet: {incompleteNotice}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          {footerEnd ?? closeButton}
          {!hideSaveButton && !autosaveOn && (
            <Button
              type="button"
              {...saveAnchor}
              textCase="sentence"
              shape="xl"
              onClick={() => void handleSave()}
              disabled={saveDisabled || isSaving}
              icon={
                isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                ) : undefined
              }
            >
              {saveLabel}
            </Button>
          )}
        </div>
      </div>
    );
  }, [
    footerCloseShown,
    footerExtras,
    footerEnd,
    hideSaveButton,
    requestClose,
    handleSave,
    saveDisabled,
    isSaving,
    saveLabel,
    autosaveOn,
    incompleteNotice,
    tourScope,
    saveAnchor,
  ]);

  // On the Library page, browser back leaves the editor the way its back arrow does.
  usePageHistoryEntry(Boolean(asPage) && isOpen, requestClose);

  const body = (
    <EditorAutosaveContext.Provider value={autosaveContext}>
      <div style={{ colorScheme: 'light' }} className="contents">
        {children}
      </div>
    </EditorAutosaveContext.Provider>
  );

  if (asPage) {
    if (!isOpen) return null;
    return (
      <div
        className="flex min-h-0 flex-1 flex-col bg-white"
        aria-labelledby="editor-modal-shell-title"
      >
        {customHeader}
        <div
          className={`min-h-0 flex-1 overflow-y-auto custom-scrollbar ${bodyClassName}`}
        >
          {body}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-slate-200 bg-slate-50">
            {footer}
          </div>
        )}
      </div>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => void requestClose()}
      customHeader={customHeader}
      footer={footer}
      footerClassName=""
      maxWidth={maxWidth}
      className={className}
      contentClassName={bodyClassName}
      ariaLabelledby="editor-modal-shell-title"
      fullscreen={isFullscreen}
      onFullscreenChange={setFullscreen}
      {...(allowPopOut
        ? {
            poppedOut,
            onPopOutChange: setPoppedOut,
            windowTitle: typeof title === 'string' ? title : undefined,
          }
        : {})}
    >
      {body}
    </Modal>
  );
};
