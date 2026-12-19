import { useEffect } from 'react';

const PRINT_BLOCK_CSS = '@media print { body { display: none !important; } }';

export function usePrintBlock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const style = document.createElement('style');
    style.setAttribute('data-print-block', '');
    style.textContent = PRINT_BLOCK_CSS;
    document.head.appendChild(style);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      style.remove();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled]);
}

export function useClipboardBlock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const block = (e: Event) => e.preventDefault();
    const events = ['copy', 'cut', 'paste', 'drop'] as const;
    for (const type of events) document.addEventListener(type, block, true);
    return () => {
      for (const type of events)
        document.removeEventListener(type, block, true);
    };
  }, [enabled]);
}

export const NO_COPY_CLASS = 'page-no-copy';
const COPY_BLOCK_EVENTS = [
  'copy',
  'cut',
  'contextmenu',
  'dragstart',
  'selectstart',
] as const;

export function useCopyBlock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const block = (e: Event) => e.preventDefault();
    for (const type of COPY_BLOCK_EVENTS)
      document.addEventListener(type, block, true);
    document.documentElement.classList.add(NO_COPY_CLASS);
    return () => {
      for (const type of COPY_BLOCK_EVENTS)
        document.removeEventListener(type, block, true);
      document.documentElement.classList.remove(NO_COPY_CLASS);
    };
  }, [enabled]);
}

export const subscribeFullscreen = (onChange: () => void) => {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
};
export const isFullscreenNow = () => document.fullscreenElement != null;

export const isAppleTouchDevice = (): boolean =>
  typeof navigator !== 'undefined' &&
  navigator.maxTouchPoints > 1 &&
  /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);

export const fullscreenSupported = (): boolean =>
  typeof document !== 'undefined' &&
  !isAppleTouchDevice() &&
  document.fullscreenEnabled === true &&
  typeof document.documentElement.requestFullscreen === 'function';

export const enterFullscreen = (): Promise<boolean> =>
  document.documentElement.requestFullscreen().then(
    () => true,
    () => false
  );
