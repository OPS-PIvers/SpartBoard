import React, {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertCircle, AlertTriangle, ArrowLeft, Check } from 'lucide-react';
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
import { IconButton } from './IconButton';
import { Spinner } from '@/components/common/Spinner';

export interface EditorAutosaveConfig {
  draftToken: unknown;
  resetKey?: unknown;
  enabled?: boolean;
  delayMs?: number;
}

export const AutosaveIndicator: React.FC<{
  status: AutosaveStatus;
  onRetry: () => void;
  onAccent?: boolean;
}> = ({ status, onRetry, onAccent = false }) => {
  const tone = onAccent ? 'text-white/85' : 'text-slate-500';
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
        <Spinner size="sm" />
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
  onTitleChange?: (next: string) => void;
  titlePlaceholder?: string;
  headerExtras?: React.ReactNode;
  isDirty: boolean;
  isSaving?: boolean;
  saveLabel?: string;
  saveDisabled?: boolean;
  footerExtras?: React.ReactNode;
  hideSaveButton?: boolean;
  footerEnd?: React.ReactNode;
  hideHeaderClose?: boolean;
  onSave: () => void | Promise<void>;
  autosave?: EditorAutosaveConfig;
  incompleteNotice?: string | null;
  onClose: () => void;
  confirmDiscardMessage?: string;
  confirmDiscardTitle?: string;
  maxWidth?: string;
  className?: string;
  bodyClassName?: string;
  saveErrorMessage?: string | false;
  allowFullscreen?: boolean;
  allowPopOut?: boolean;
  tourScope?: string;
  saveAnchor?: TourAnchorAttrs;
  headerAccent?: string;
  asPage?: { backLabel: string };
  children: React.ReactNode;
}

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
  const addToast = useContext(DashboardContext)?.addToast;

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

  const autosaveStatus = autosaveCtl.status;
  const autosaveFlush = autosaveCtl.flush;
  const autosaveContext = useMemo(
    () =>
      autosaveOn ? { status: autosaveStatus, flush: autosaveFlush } : null,
    [autosaveOn, autosaveStatus, autosaveFlush]
  );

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

  const footerCloseShown = hideHeaderClose || (!hideSaveButton && !autosaveOn);

  const customHeader = useMemo(
    () => (
      <ModalHeader
        accent={headerAccent}
        square={isFullscreen || Boolean(asPage)}
        leading={
          asPage ? (
            <IconButton
              icon={<ArrowLeft className="h-5 w-5" aria-hidden />}
              label={asPage.backLabel}
              variant="on-dark"
              size="sm"
              shape="square"
              className="-ml-2 shrink-0"
              onClick={() => void requestClose()}
              {...(tourScope ? tourTypeAttr('editor.back', tourScope) : {})}
            />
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
              icon={isSaving ? <Spinner size="sm" /> : undefined}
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
