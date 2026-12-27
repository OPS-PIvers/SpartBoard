import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  decrementOpenModalCount,
  incrementOpenModalCount,
  isTopModalLayer,
  popModalLayer,
  pushModalLayer,
} from './modalStore';
import { acquireBodyScrollLock, releaseBodyScrollLock } from './bodyScrollLock';
import { isElementNode, isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { useBackdropDismiss } from '@/hooks/useBackdropDismiss';
import { ModalHeader } from './ModalHeader';
import { PortalRootContext, usePortalRoot } from './portalRoot';
import { usePopOutWindow } from './usePopOutWindow';
import { PoppedOutNotice } from './PoppedOutNotice';
import { useDialogFocus } from './useDialogFocus';
import { useWidgetAccent, widgetAccentVars } from './widgetAccentContext';
import type { TourAnchorId } from '@/config/tourAnchors';
import { tourAttr, tourFieldAttr } from '@/config/tourAttrs';

const isFromOwnPortal = (e: KeyboardEvent, root: HTMLElement | null) =>
  isElementNode(e.target) &&
  root !== null &&
  e.target.closest('[data-widget-portal]') === root;

interface ModalProps {
  variant?: 'default' | 'bare';
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  accent?: string;
  customHeader?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  overlay?: React.ReactNode;
  zIndex?: string;
  maxWidth?: string;
  className?: string;
  contentClassName?: string;
  footerClassName?: string;
  captureEscape?: boolean;
  ariaLabel?: string;
  ariaLabelledby?: string;
  allowFullscreen?: boolean;
  fullscreen?: boolean;
  onFullscreenChange?: (next: boolean) => void;
  allowPopOut?: boolean;
  poppedOut?: boolean;
  onPopOutChange?: (next: boolean) => void;
  windowTitle?: string;
  closeTourId?: TourAnchorId;
  tourScope?: string;
  dismissible?: boolean;
  fullBleedOnPhone?: boolean;
  placement?: 'center' | 'sheet';
  closeOnBackdrop?: boolean;
  rootProps?: { [key: `data-${string}`]: string };
  animateIn?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  accent,
  customHeader,
  children,
  footer,
  overlay,
  zIndex = 'z-modal',
  maxWidth = 'max-w-md',
  className = '',
  contentClassName = footer ? 'px-6 pb-4' : 'px-6 pb-6',
  footerClassName = 'px-6 py-4',
  variant = 'default',
  captureEscape = false,
  ariaLabel,
  ariaLabelledby,
  allowFullscreen = false,
  fullscreen: fullscreenProp,
  onFullscreenChange,
  allowPopOut = false,
  poppedOut: poppedOutProp,
  onPopOutChange,
  windowTitle,
  closeTourId = 'modal.close',
  tourScope,
  dismissible = true,
  fullBleedOnPhone = false,
  placement = 'center',
  closeOnBackdrop = dismissible,
  rootProps,
  animateIn = true,
}) => {
  const [fullscreenState, setFullscreenState] = useState(false);
  const [poppedOutState, setPoppedOutState] = useState(false);
  const popOutCapable = allowPopOut || onPopOutChange !== undefined;
  const poppedOut = popOutCapable && (poppedOutProp ?? poppedOutState);
  const setPoppedOut = onPopOutChange ?? setPoppedOutState;
  const parentRoot = usePortalRoot();
  const [popWin, setPopWin] = useState<Window | null>(null);
  const [popOutBlocked, setPopOutBlocked] = useState(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  if (popOutCapable && !host && typeof document !== 'undefined')
    setHost(document.createElement('div'));
  const shownTitle = windowTitle ?? title ?? ariaLabel ?? '';
  usePopOutWindow({
    open: isOpen && poppedOut,
    host,
    title: shownTitle,
    onClosed: (blocked) => {
      setPoppedOut(false);
      setPopOutBlocked(blocked);
    },
    onWindow: setPopWin,
  });
  useLayoutEffect(() => {
    if (!host) return undefined;
    if (!host.parentNode) document.body.appendChild(host);
    return () => host.remove();
  }, [host]);
  const root = useMemo(
    () =>
      poppedOut && popWin ? { doc: popWin.document, win: popWin } : parentRoot,
    [poppedOut, popWin, parentRoot]
  );
  const keyWin = root.win;
  const widgetAccent = useWidgetAccent();
  const themeAccent = widgetAccent ? (accent ?? widgetAccent) : undefined;
  const isFullscreen =
    poppedOut || (fullscreenProp ?? (allowFullscreen && fullscreenState));
  const setFullscreen = onFullscreenChange ?? setFullscreenState;
  const showHeaderToggle =
    allowFullscreen && fullscreenProp === undefined && !poppedOut;
  const showPopOutButton = allowPopOut && poppedOutProp === undefined;

  const backdropProps = useBackdropDismiss(
    closeOnBackdrop ? onClose : undefined
  );

  const onCloseRef = useRef(onClose);
  // Keep ref in sync with the latest onClose on every render.
  // Intentionally NOT in useEffect deps — see comment below.
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync to avoid stale-closure without re-subscribing the effect (CLAUDE.md pattern)
  onCloseRef.current = onClose;
  const rootRef = useRef<HTMLDivElement>(null);
  const dismissibleRef = useRef(dismissible);
  // eslint-disable-next-line react-hooks/refs -- same render-body ref sync as onCloseRef above
  dismissibleRef.current = dismissible;
  useDialogFocus({ open: isOpen, rootRef, doc: root.doc });
  const exitFullscreenRef = useRef<(() => void) | null>(null);
  // eslint-disable-next-line react-hooks/refs -- same render-body ref sync as onCloseRef above
  exitFullscreenRef.current = poppedOut
    ? () => setPoppedOut(false)
    : isFullscreen
      ? () => setFullscreen(false)
      : null;

  useEffect(() => {
    if (!isOpen) return undefined;

    const layer = pushModalLayer();
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.isComposing || e.keyCode === 229) return;
      if (!isTopModalLayer(layer)) return;
      if (isEscapeFromWidgetInput(e) && !isFromOwnPortal(e, rootRef.current))
        return;
      if (captureEscape) e.stopImmediatePropagation();
      if (exitFullscreenRef.current) {
        exitFullscreenRef.current();
        return;
      }
      if (!dismissibleRef.current) return;
      onCloseRef.current();
    };

    acquireBodyScrollLock();
    incrementOpenModalCount();
    keyWin.addEventListener(
      'keydown',
      handleEscape,
      captureEscape ? { capture: true } : undefined
    );

    return () => {
      popModalLayer(layer);
      decrementOpenModalCount();
      releaseBodyScrollLock();
      keyWin.removeEventListener(
        'keydown',
        handleEscape,
        captureEscape ? { capture: true } : undefined
      );
    };
    // onClose is intentionally omitted from deps — it is read via onCloseRef so
    // a new inline arrow from the parent never triggers a cleanup + re-run that
    // would momentarily release the body scroll-lock. Only isOpen and
    // captureEscape need to re-subscribe the listener.
  }, [isOpen, captureEscape, keyWin]);

  if (!isOpen) return null;

  if (typeof document === 'undefined') return null;

  const bottomCorners = isFullscreen
    ? ''
    : `rounded-b-2xl ${fullBleedOnPhone ? 'max-md:rounded-none!' : ''} ${placement === 'sheet' ? 'max-sm:rounded-b-none!' : ''}`;

  const tree = (
    <div
      className={`fixed inset-0 ${zIndex} flex justify-center ${placement === 'sheet' ? 'items-end sm:items-center' : 'items-center'} ${isFullscreen ? 'p-0' : `${fullBleedOnPhone || placement === 'sheet' ? 'p-0' : 'p-4'} ${fullBleedOnPhone ? 'md:p-4' : placement === 'sheet' ? 'sm:p-4' : ''}`} bg-slate-900/50 backdrop-blur-xs ${animateIn ? 'animate-in fade-in duration-200' : ''}`}
      ref={rootRef}
      style={themeAccent ? widgetAccentVars(themeAccent) : undefined}
      {...rootProps}
      {...backdropProps}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel ?? (!ariaLabelledby ? title : undefined)}
      aria-labelledby={ariaLabelledby}
    >
      <div
        className={`${overlay ? 'relative' : ''} w-full ${maxWidth} flex flex-col max-h-[90vh] ${variant === 'default' ? 'bg-white rounded-2xl shadow-2xl' : ''} ${className} ${isFullscreen ? 'h-full! max-h-none! max-w-none! rounded-none!' : ''} ${fullBleedOnPhone && !isFullscreen ? 'max-md:h-full! max-md:max-h-none! max-md:max-w-none! max-md:rounded-none!' : ''} ${placement === 'sheet' && !isFullscreen ? 'max-sm:rounded-b-none!' : ''} ${animateIn ? 'animate-in zoom-in-95 duration-200' : ''}`}
        data-fullscreen={isFullscreen || undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {variant === 'default' &&
          (customHeader ?? (
            <ModalHeader
              title={title}
              accent={accent}
              square={isFullscreen}
              className="mb-4"
              fullscreen={isFullscreen}
              onFullscreenToggle={
                showHeaderToggle
                  ? () => setFullscreen(!isFullscreen)
                  : undefined
              }
              poppedOut={poppedOut}
              onPopOutToggle={
                showPopOutButton ? () => setPoppedOut(!poppedOut) : undefined
              }
              onClose={onClose}
              closeAttrs={
                tourScope
                  ? tourFieldAttr(closeTourId, tourScope, 'close')
                  : tourAttr(closeTourId)
              }
            />
          ))}

        <div
          className={`flex-1 overflow-y-auto custom-scrollbar ${variant === 'default' ? contentClassName : ''} ${variant === 'default' && !footer ? bottomCorners : ''}`}
        >
          {children}
        </div>

        {footer && (
          <div
            data-modal-footer=""
            className={
              variant === 'default'
                ? `shrink-0 bg-slate-50 border-t border-slate-200 ${bottomCorners} ${footerClassName === '' ? '*:rounded-b-[inherit]' : footerClassName}`
                : footerClassName
            }
          >
            {footer}
          </div>
        )}

        {overlay}
      </div>
    </div>
  );

  if (!host) return createPortal(tree, root.doc.body);
  return (
    <>
      {createPortal(
        <PortalRootContext.Provider value={root}>
          {tree}
        </PortalRootContext.Provider>,
        host
      )}
      {poppedOut &&
        createPortal(
          <PoppedOutNotice
            title={shownTitle}
            onBringBack={() => setPoppedOut(false)}
          />,
          document.body
        )}
      {popOutBlocked &&
        !poppedOut &&
        createPortal(
          <PoppedOutNotice
            blocked
            title={shownTitle}
            onBringBack={() => setPopOutBlocked(false)}
          />,
          document.body
        )}
    </>
  );
};
