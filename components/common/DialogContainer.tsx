import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isElementNode, isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { popModalLayer, pushModalLayer } from './modalStore';
import { acquireBodyScrollLock, releaseBodyScrollLock } from './bodyScrollLock';
import {
  PortalRootContext,
  useAllWindows,
  useFocusedRoot,
  usePortalRoot,
  type PortalRoot,
} from './portalRoot';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  X,
} from 'lucide-react';
import { useDialog } from '@/context/useDialog';
import { useBackdropDismiss } from '@/hooks/useBackdropDismiss';
import { DialogVariant } from '@/context/DialogContextValue';
import { tourAttr } from '@/config/tourAnchors';

// ─── Variant config ───────────────────────────────────────────────────────────

interface VariantConfig {
  icon: React.ReactNode;
  iconBg: string;
  confirmBg: string;
  confirmHover: string;
  confirmText: string;
  borderAccent: string;
}

const getVariantConfig = (variant: DialogVariant = 'info'): VariantConfig => {
  switch (variant) {
    case 'error':
      return {
        icon: <AlertCircle className="w-6 h-6 text-red-400" />,
        iconBg: 'bg-red-500/15',
        confirmBg: 'bg-red-600',
        confirmHover: 'hover:bg-red-500',
        confirmText: 'text-white',
        borderAccent: 'border-red-500/30',
      };
    case 'danger':
      return {
        icon: <AlertTriangle className="w-6 h-6 text-orange-400" />,
        iconBg: 'bg-orange-500/15',
        confirmBg: 'bg-red-600',
        confirmHover: 'hover:bg-red-500',
        confirmText: 'text-white',
        borderAccent: 'border-orange-500/30',
      };
    case 'warning':
      return {
        icon: <AlertTriangle className="w-6 h-6 text-yellow-400" />,
        iconBg: 'bg-yellow-500/15',
        confirmBg: 'bg-yellow-600',
        confirmHover: 'hover:bg-yellow-500',
        confirmText: 'text-white',
        borderAccent: 'border-yellow-500/30',
      };
    case 'success':
      return {
        icon: <CheckCircle2 className="w-6 h-6 text-emerald-400" />,
        iconBg: 'bg-emerald-500/15',
        confirmBg: 'bg-emerald-600',
        confirmHover: 'hover:bg-emerald-500',
        confirmText: 'text-white',
        borderAccent: 'border-emerald-500/30',
      };
    case 'info':
    default:
      return {
        icon: <Info className="w-6 h-6 text-blue-400" />,
        iconBg: 'bg-blue-500/15',
        confirmBg: 'bg-brand-blue-primary',
        confirmHover: 'hover:bg-brand-blue-light',
        confirmText: 'text-white',
        borderAccent: 'border-blue-500/30',
      };
  }
};

const getConfirmVariantConfig = (
  variant: DialogVariant = 'info'
): VariantConfig => {
  // For confirm dialogs, the default icon is a question mark
  const base = getVariantConfig(variant);
  if (variant === 'info') {
    return {
      ...base,
      icon: <HelpCircle className="w-6 h-6 text-blue-400" />,
    };
  }
  return base;
};

// Enter on a focused button must activate that button, not the dialog's default action.
const isEnterOnButton = (e: KeyboardEvent): boolean =>
  e.key === 'Enter' && isElementNode(e.target) && !!e.target.closest('button');

// ─── Shared dialog shell ──────────────────────────────────────────────────────

interface DialogShellProps {
  variant: DialogVariant;
  title: string;
  message: string;
  isConfirm?: boolean;
  children: React.ReactNode; // button row
}

const DialogShell: React.FC<DialogShellProps> = ({
  variant,
  title,
  message,
  isConfirm = false,
  children,
}) => {
  const cfg = isConfirm
    ? getConfirmVariantConfig(variant)
    : getVariantConfig(variant);
  const titleId = React.useId();
  const descriptionId = React.useId();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className={`bg-slate-800 border ${cfg.borderAccent} rounded-2xl shadow-2xl w-fit max-w-sm p-5 animate-in zoom-in-95 duration-200`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex gap-3">
        <div
          className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center ${cfg.iconBg}`}
        >
          {cfg.icon}
        </div>
        <div className="min-w-0">
          <h3
            id={titleId}
            className="min-h-10 flex items-center font-bold text-base text-white leading-snug"
          >
            {title}
          </h3>
          <p
            id={descriptionId}
            className="text-sm text-slate-300 leading-relaxed"
          >
            {message}
          </p>
        </div>
      </div>
      <div className="mt-5 flex gap-2 justify-center">{children}</div>
    </div>
  );
};

// ─── Alert Dialog ─────────────────────────────────────────────────────────────

const AlertDialog: React.FC<{
  message: string;
  title: string;
  variant: DialogVariant;
  onOk: () => void;
}> = ({ message, title, variant, onOk }) => {
  const { win } = usePortalRoot();
  const cfg = getVariantConfig(variant);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      if (e.isComposing || e.keyCode === 229) return;
      if (isEscapeFromWidgetInput(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onOk();
    };
    win.addEventListener('keydown', handler, { capture: true });
    return () => win.removeEventListener('keydown', handler, { capture: true });
  }, [onOk, win]);

  return (
    <DialogShell variant={variant} title={title} message={message}>
      <button
        {...tourAttr('alert-dialog.ok')}
        autoFocus
        onClick={onOk}
        className={`px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${cfg.confirmBg} ${cfg.confirmHover} ${cfg.confirmText}`}
      >
        OK
      </button>
    </DialogShell>
  );
};

// ─── Confirm Dialog ───────────────────────────────────────────────────────────

const ConfirmDialog: React.FC<{
  message: string;
  title: string;
  variant: DialogVariant;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  message,
  title,
  variant,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}) => {
  const { win } = usePortalRoot();
  const cfg = getConfirmVariantConfig(variant);
  const isDestructive =
    variant === 'danger' || variant === 'error' || variant === 'warning';

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      if (e.isComposing || e.keyCode === 229) return;
      if (isEscapeFromWidgetInput(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCancel();
      } else if (e.key === 'Enter' && !isDestructive && !isEnterOnButton(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onConfirm();
      }
    };
    win.addEventListener('keydown', handler, { capture: true });
    return () => win.removeEventListener('keydown', handler, { capture: true });
  }, [onConfirm, onCancel, isDestructive, win]);

  return (
    <DialogShell variant={variant} title={title} message={message} isConfirm>
      <button
        {...tourAttr('confirm-dialog.cancel')}
        autoFocus={isDestructive}
        onClick={onCancel}
        className="px-5 py-2 rounded-xl text-sm font-semibold transition-colors bg-slate-700 hover:bg-slate-600 text-slate-200"
      >
        {cancelLabel}
      </button>
      <button
        {...tourAttr('confirm-dialog.confirm')}
        autoFocus={!isDestructive}
        onClick={onConfirm}
        className={`px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${cfg.confirmBg} ${cfg.confirmHover} ${cfg.confirmText}`}
      >
        {confirmLabel}
      </button>
    </DialogShell>
  );
};

// ─── Prompt Dialog ────────────────────────────────────────────────────────────

const PromptDialog: React.FC<{
  message: string;
  title: string;
  variant: DialogVariant;
  placeholder: string;
  defaultValue: string;
  multiline: boolean;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}> = ({
  message,
  title,
  variant,
  placeholder,
  defaultValue,
  multiline,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}) => {
  const { win } = usePortalRoot();
  const [value, setValue] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const cfg = getVariantConfig(variant);
  const titleId = React.useId();
  const descriptionId = React.useId();

  useEffect(() => {
    // Focus and select all on mount
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      if (e.isComposing || e.keyCode === 229) return;
      if (isEscapeFromWidgetInput(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCancel();
      } else if (e.key === 'Enter' && !multiline && !isEnterOnButton(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onConfirm(value);
      }
    };
    win.addEventListener('keydown', handler, { capture: true });
    return () => win.removeEventListener('keydown', handler, { capture: true });
  }, [onConfirm, onCancel, value, multiline, win]);

  const handleSubmit = () => {
    onConfirm(value);
  };

  const inputClass =
    'w-full bg-slate-700 border border-slate-600 rounded-xl px-3 py-2.5 text-sm text-white placeholder-slate-400 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-colors resize-none';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="bg-slate-800 border border-white/10 rounded-2xl shadow-2xl w-full max-w-sm flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h3 id={titleId} className="font-bold text-base text-white">
          {title}
        </h3>
        <button
          onClick={onCancel}
          {...tourAttr('prompt-dialog.cancel')}
          className="p-1 hover:bg-slate-700 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
          aria-label="Cancel"
        >
          <X size={16} />
        </button>
      </div>

      {/* Message + input */}
      <div className="px-5 pb-5 flex flex-col gap-3">
        {message && (
          <p
            id={descriptionId}
            className="text-sm text-slate-300 leading-relaxed"
          >
            {message}
          </p>
        )}
        {multiline ? (
          <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            {...tourAttr('prompt-dialog.input')}
            rows={5}
            className={inputClass}
          />
        ) : (
          <input
            ref={inputRef as React.RefObject<HTMLInputElement>}
            type="text"
            {...tourAttr('prompt-dialog.input')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            className={inputClass}
          />
        )}
      </div>

      {/* Buttons */}
      <div className="flex gap-2 px-5 pb-5 justify-end">
        <button
          {...tourAttr('prompt-dialog.cancel-button')}
          onClick={onCancel}
          className="px-5 py-2 rounded-xl text-sm font-semibold transition-colors bg-slate-700 hover:bg-slate-600 text-slate-200"
        >
          {cancelLabel}
        </button>
        <button
          onClick={handleSubmit}
          {...tourAttr('prompt-dialog.confirm')}
          className={`px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${cfg.confirmBg} ${cfg.confirmHover} ${cfg.confirmText}`}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
};

// ─── DialogContainer ──────────────────────────────────────────────────────────

export const DialogContainer: React.FC = () => {
  const { currentDialog } = useDialog();
  // A dialog opens in the window the teacher is working in, and stays there until it closes.
  const focusedRoot = useFocusedRoot();
  const [dialogRoot, setDialogRoot] = useState<{
    id: string | null;
    root: PortalRoot;
  }>({ id: null, root: focusedRoot });
  const dialogId = currentDialog?.id ?? null;
  if (dialogRoot.id !== dialogId)
    setDialogRoot({ id: dialogId, root: focusedRoot });
  const pinnedRoot = dialogRoot.id === dialogId ? dialogRoot.root : focusedRoot;
  // A popup that closed under an open dialog can't show it, so it moves to the window in focus.
  const openWindows = useAllWindows();
  const root =
    pinnedRoot.win.closed || !openWindows.includes(pinnedRoot.win)
      ? focusedRoot
      : pinnedRoot;

  // Backdrop dismiss that ignores a release which followed a press inside the
  // dialog — otherwise dragging across a prompt's input and letting go outside
  // cancels the dialog and throws away what was typed.
  const dismissOnBackdrop = useCallback(() => {
    if (!currentDialog) return;
    if (currentDialog.kind === 'alert') currentDialog.resolve();
    else if (currentDialog.kind === 'confirm') currentDialog.resolve(false);
    else if (currentDialog.kind === 'prompt') currentDialog.resolve(null);
  }, [currentDialog]);
  const backdropProps = useBackdropDismiss(dismissOnBackdrop);

  useEffect(() => {
    if (!currentDialog) return;
    // Shared with Modal via bodyScrollLock so a dialog opened over a modal
    // doesn't unlock the page behind it when the dialog alone closes.
    acquireBodyScrollLock();
    return () => {
      releaseBodyScrollLock();
    };
  }, [currentDialog]);

  const hasDialog = currentDialog !== null;
  useEffect(() => {
    if (!hasDialog) return;
    // Makes an open dialog the top layer so a captureEscape Modal underneath ignores Escape.
    const layer = pushModalLayer();
    return () => popModalLayer(layer);
  }, [hasDialog]);

  if (!currentDialog || typeof document === 'undefined') return null;

  const renderDialog = () => {
    switch (currentDialog.kind) {
      case 'alert': {
        const { message, options, resolve } = currentDialog;
        const variant = options.variant ?? 'info';
        const title =
          options.title ??
          (variant === 'error'
            ? 'Error'
            : variant === 'warning'
              ? 'Warning'
              : variant === 'success'
                ? 'Success'
                : 'Notice');
        return (
          <AlertDialog
            message={message}
            title={title}
            variant={variant}
            onOk={resolve}
          />
        );
      }

      case 'confirm': {
        const { message, options, resolve } = currentDialog;
        const variant = options.variant ?? 'info';
        const title = options.title ?? 'Are you sure?';
        return (
          <ConfirmDialog
            message={message}
            title={title}
            variant={variant}
            confirmLabel={options.confirmLabel ?? 'Confirm'}
            cancelLabel={options.cancelLabel ?? 'Cancel'}
            onConfirm={() => resolve(true)}
            onCancel={() => resolve(false)}
          />
        );
      }

      case 'prompt': {
        const { message, options, resolve } = currentDialog;
        const title = options.title ?? 'Enter a value';
        const variant = options.variant ?? 'info';
        return (
          <PromptDialog
            message={message}
            title={title}
            variant={variant}
            placeholder={options.placeholder ?? ''}
            defaultValue={options.defaultValue ?? ''}
            multiline={options.multiline ?? false}
            confirmLabel={options.confirmLabel ?? 'Submit'}
            cancelLabel={options.cancelLabel ?? 'Cancel'}
            onConfirm={(value) => resolve(value)}
            onCancel={() => resolve(null)}
          />
        );
      }

      default:
        return null;
    }
  };

  return createPortal(
    <PortalRootContext.Provider value={root}>
      <div
        // Key by dialog id (not kind) so back-to-back same-kind dialogs get a fresh mount, not stale input state.
        key={currentDialog.id}
        // Dialogs render in a portal on document.body, so a pointerdown on this
        // overlay reads as a "click outside" to any open widget SettingsPanel and
        // would close it out from under the dialog that it opened. Marking the
        // overlay excludes it from that check, so confirming/cancelling a dialog
        // leaves the settings panel underneath exactly as it was.
        data-settings-exclude
        className="fixed inset-0 z-dialog flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
        {...backdropProps}
      >
        {renderDialog()}
      </div>
    </PortalRootContext.Provider>,
    root.doc.body
  );
};
