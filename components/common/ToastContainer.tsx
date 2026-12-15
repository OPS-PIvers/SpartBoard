import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { useDashboard } from '@/context/useDashboard';
import { isTourAnchorId, tourAttr } from '@/config/tourAnchors';
import { Spinner } from '@/components/common/Spinner';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useDashboard();
  // The wrapper is a positioning container only — live-region semantics live on
  // each toast (role="status"/aria-live="polite" for normal updates, role="alert"
  // for errors). Keeping the live region on the individual toast avoids nesting
  // an assertive region inside a polite one, which some screen readers announce
  // unpredictably or drop entirely.
  return (
    <div
      // Toasts sit outside every widget's DOM subtree, so clicking one (e.g. an
      // "Undo" action) would otherwise register as a click outside an open
      // SettingsPanel and close it. Exclude the whole stack from that check.
      data-settings-exclude
      data-toast-stack=""
      className="fixed z-toast flex w-[min(26rem,calc(100vw-3rem))] flex-col items-end gap-3 pointer-events-none"
      style={{
        top: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
        right: 'calc(1.5rem + env(safe-area-inset-right, 0px))',
      }}
    >
      {toasts.map((toast) => {
        const getStyles = () => {
          switch (toast.type) {
            case 'success':
              return 'bg-green-50/90 border-green-200 text-green-800';
            case 'error':
              return 'bg-red-50/90 border-red-200 text-red-800';
            case 'warning':
              return 'bg-yellow-50/90 border-yellow-200 text-yellow-800';
            case 'loading':
              return 'bg-blue-50/90 border-blue-200 text-blue-800';
            case 'info':
            default:
              return 'bg-white/90 border-slate-200 text-slate-800';
          }
        };

        const getIcon = () => {
          switch (toast.type) {
            case 'success':
              return <CheckCircle2 className="w-5 h-5 text-green-600" />;
            case 'error':
              return <AlertCircle className="w-5 h-5 text-red-600" />;
            case 'warning':
              return <AlertTriangle className="w-5 h-5 text-yellow-600" />;
            case 'loading':
              return <Spinner size="md" className="text-blue-600" />;
            case 'info':
            default:
              return <Info className="w-5 h-5 text-blue-600" />;
          }
        };

        const isError = toast.type === 'error';
        return (
          <div
            key={toast.id}
            // Errors announce assertively via role="alert"; normal updates use
            // role="status" (implicit aria-live="polite") so they don't
            // interrupt screen-reader output.
            role={isError ? 'alert' : 'status'}
            aria-live={isError ? undefined : 'polite'}
            onClick={() => removeToast(toast.id)}
            className={`flex items-center gap-3 px-5 py-4 rounded-2xl shadow-2xl backdrop-blur-xl border cursor-pointer transition-[opacity,translate] duration-200 ease-out-strong starting:opacity-0 starting:translate-x-4 motion-reduce:transition-opacity motion-reduce:starting:translate-x-0 ${
              toast.leaving
                ? 'pointer-events-none opacity-0 translate-x-4 motion-reduce:translate-x-0'
                : 'pointer-events-auto opacity-100 translate-x-0'
            } ${getStyles()}`}
          >
            <span className="shrink-0">{getIcon()}</span>
            <div className="flex flex-col gap-1">
              <span className="font-semibold text-sm">{toast.message}</span>
              {toast.action && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toast.action?.onClick();
                      removeToast(toast.id);
                    }}
                    {...(toast.action.tourId &&
                    isTourAnchorId(toast.action.tourId)
                      ? tourAttr(toast.action.tourId)
                      : {})}
                    className="w-fit px-2 py-1 bg-black/5 hover:bg-black/10 rounded-lg text-xxs font-black uppercase tracking-widest transition-colors"
                  >
                    {toast.action.label}
                  </button>
                  {toast.action.secondary && (
                    <button // no-tour-anchor: transient toast action
                      onClick={(e) => {
                        e.stopPropagation();
                        toast.action?.secondary?.onClick();
                        removeToast(toast.id);
                      }}
                      className="w-fit px-2 py-1 hover:bg-black/5 rounded-lg text-xxs font-bold uppercase tracking-widest transition-colors"
                    >
                      {toast.action.secondary.label}
                    </button>
                  )}
                </div>
              )}
            </div>
            {/* Explicit dismiss control so SR/keyboard users can close a toast
                before it auto-dismisses (the whole card is also clickable). */}
            <button // no-tour-anchor: transient toast dismiss
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                removeToast(toast.id);
              }}
              aria-label="Dismiss"
              className="ml-1 shrink-0 p-1 rounded-full hover:bg-black/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
