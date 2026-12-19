import { useEffect, useLayoutEffect, useRef } from 'react';
import { registerPopOutWindow } from './portalRoot';

export function cloneStyles(target: Document): void {
  if (target === document) return;
  document
    .querySelectorAll('link[rel="stylesheet"], style')
    .forEach((node) => target.head.appendChild(node.cloneNode(true)));
}

let popOutCount = 0;

interface PopOutWindowOptions {
  open: boolean;
  host: HTMLElement | null;
  title: string;
  onClosed: (blocked: boolean) => void;
  onWindow: (win: Window | null) => void;
}

export function usePopOutWindow({
  open,
  host,
  title,
  onClosed,
  onWindow,
}: PopOutWindowOptions): void {
  const cbRef = useRef({ onClosed, onWindow });
  useLayoutEffect(() => {
    cbRef.current = { onClosed, onWindow };
  });
  const winRef = useRef<Window | null>(null);

  useLayoutEffect(() => {
    if (!open || !host) return undefined;
    const win = window.open(
      '',
      `spartboard-popout-${++popOutCount}`,
      'width=1280,height=860,menubar=no,toolbar=no'
    );
    if (!win) {
      cbRef.current.onClosed(true);
      return undefined;
    }
    winRef.current = win;
    win.document.title = title;
    cloneStyles(win.document);
    win.document.documentElement.className = document.documentElement.className;
    win.document.documentElement.style.cssText =
      document.documentElement.style.cssText;
    win.document.body.className = 'bg-white';
    win.document.body.style.margin = '0';
    win.document.body.appendChild(host);
    const unregister = registerPopOutWindow(win);
    cbRef.current.onWindow(win);

    let leaving = false;
    const handleUnload = () => {
      if (!leaving) cbRef.current.onClosed(false);
    };
    const closePopup = () => win.close();
    win.addEventListener('pagehide', handleUnload);
    window.addEventListener('pagehide', closePopup);
    return () => {
      leaving = true;
      win.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('pagehide', closePopup);
      unregister();
      winRef.current = null;
      cbRef.current.onWindow(null);
      document.body.appendChild(host);
      win.close();
    };
    // Title changes retitle the open popup below instead of reopening it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, host]);

  useEffect(() => {
    if (winRef.current) winRef.current.document.title = title;
  }, [title]);
}
