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
} from 'lucide-react';
import { useDialogFocus } from './useDialogFocus';
import { useDialog } from '@/context/useDialog';
import { useBackdropDismiss } from '@/hooks/useBackdropDismiss';
import { DialogVariant } from '@/context/DialogContextValue';
import { tourAttr } from '@/config/tourAttrs';
import { ModalHeader } from './ModalHeader';
import { Button } from './Button';

interface VariantConfig {
  icon: React.ReactNode;
  confirmBg: string;
  confirmHover: string;
  confirmText: string;
}

const getVariantConfig = (variant: DialogVariant = 'info'): VariantConfig => {
  switch (variant) {
    case 'error':
      return {
        icon: <AlertCircle className="h-5 w-5" />,
        confirmBg: 'bg-red-600',
        confirmHover: 'hover:bg-red-500',
        confirmText: 'text-white',
      };
    case 'danger':
      return {
        icon: <AlertTriangle className="h-5 w-5" />,
        confirmBg: 'bg-red-600',
        confirmHover: 'hover:bg-red-500',
        confirmText: 'text-white',
      };
    case 'warning':
      return {
        icon: <AlertTriangle className="h-5 w-5" />,
        confirmBg: 'bg-yellow-600',
        confirmHover: 'hover:bg-yellow-500',
        confirmText: 'text-white',
      };
    case 'success':
      return {
        icon: <CheckCircle2 className="h-5 w-5" />,
        confirmBg: 'bg-emerald-600',
        confirmHover: 'hover:bg-emerald-500',
        confirmText: 'text-white',
      };
    case 'info':
    default:
      return {
        icon: <Info className="h-5 w-5" />,
        confirmBg: 'bg-brand-blue-primary',
        confirmHover: 'hover:bg-brand-blue-light',
        confirmText: 'text-white',
      };
  }
};

const getConfirmVariantConfig = (
  variant: DialogVariant = 'info'
): VariantConfig => {
  const base = getVariantConfig(variant);
  if (variant === 'info') {
    return {
      ...base,
      icon: <HelpCircle className="h-5 w-5" />,
    };
  }
  return base;
};

const FOOTER_CLASS =
  'shrink-0 flex gap-2 bg-slate-50 border-t border-slate-200 px-6 py-4';
const isEnterOnButton = (e: KeyboardEvent): boolean =>
  e.key === 'Enter' && isElementNode(e.target) && !!e.target.closest('button');

interface DialogShellProps {
  variant: DialogVariant;
  title: string;
  message: string;
  isConfirm?: boolean;
  children: React.ReactNode;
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
      className="bg-white rounded-2xl shadow-2xl w-fit min-w-72 max-w-sm max-h-full flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      <ModalHeader
        title={title}
        titleId={titleId}
        leading={
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
            {cfg.icon}
          </div>
        }
      />
      <div className="min-h-0 overflow-y-auto px-6 py-4">
        <p
          id={descriptionId}
          className="text-sm text-slate-600 leading-relaxed break-words"
        >
          {message}
        </p>
      </div>
      <div className={`${FOOTER_CLASS} justify-center`}>{children}</div>
    </div>
  );
};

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
      <Button
        {...tourAttr('confirm-dialog.cancel')}
        autoFocus={isDestructive}
        onClick={onCancel}
        variant="secondary"
        textCase="sentence"
        shape="xl"
      >
        {cancelLabel}
      </Button>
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
    'w-full shrink-0 bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-800 placeholder-slate-400 outline-hidden focus:border-brand-blue-primary focus:ring-1 focus:ring-brand-blue-primary/40 transition-colors resize-none';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-full flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      <ModalHeader
        title={title}
        titleId={titleId}
        closeLabel="Cancel"
        closeAttrs={tourAttr('prompt-dialog.cancel')}
        onClose={onCancel}
      />

      {/* Message + input */}
      <div className="min-h-0 overflow-y-auto px-6 py-4 flex flex-col gap-3">
        {message && (
          <p
            id={descriptionId}
            className="text-sm text-slate-600 leading-relaxed break-words"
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
      <div className={`${FOOTER_CLASS} justify-end`}>
        <Button
          {...tourAttr('prompt-dialog.cancel-button')}
          onClick={onCancel}
          variant="secondary"
          textCase="sentence"
          shape="xl"
        >
          {cancelLabel}
        </Button>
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

const OverlayFocus: React.FC<{
  rootRef: React.RefObject<HTMLDivElement | null>;
  doc: Document;
}> = ({ rootRef, doc }) => {
  useDialogFocus({ open: true, rootRef, doc });
  return null;
};

export const DialogContainer: React.FC = () => {
  const { currentDialog } = useDialog();
  const focusedRoot = useFocusedRoot();
  const [dialogRoot, setDialogRoot] = useState<{
    id: string | null;
    root: PortalRoot;
  }>({ id: null, root: focusedRoot });
  const dialogId = currentDialog?.id ?? null;
  if (dialogRoot.id !== dialogId)
    setDialogRoot({ id: dialogId, root: focusedRoot });
  const pinnedRoot = dialogRoot.id === dialogId ? dialogRoot.root : focusedRoot;
  const openWindows = useAllWindows();
  const root =
    pinnedRoot.win.closed || !openWindows.includes(pinnedRoot.win)
      ? focusedRoot
      : pinnedRoot;

  const dismissOnBackdrop = useCallback(() => {
    if (!currentDialog) return;
    if (currentDialog.kind === 'alert') currentDialog.resolve();
    else if (currentDialog.kind === 'confirm') currentDialog.resolve(false);
    else if (currentDialog.kind === 'prompt') currentDialog.resolve(null);
  }, [currentDialog]);
  const backdropProps = useBackdropDismiss(dismissOnBackdrop);

  useEffect(() => {
    if (!currentDialog) return;
    acquireBodyScrollLock();
    return () => {
      releaseBodyScrollLock();
    };
  }, [currentDialog]);

  const hasDialog = currentDialog !== null;
  const overlayRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hasDialog) return;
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
        key={currentDialog.id}
        ref={overlayRef}
        data-settings-exclude
        className="fixed inset-0 z-dialog flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
        {...backdropProps}
      >
        <OverlayFocus rootRef={overlayRef} doc={root.doc} />
        {renderDialog()}
      </div>
    </PortalRootContext.Provider>,
    root.doc.body
  );
};
