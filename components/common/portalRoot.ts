import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';

export interface PortalRoot {
  doc: Document;
  win: Window;
}

export const PortalRootContext = createContext<PortalRoot | null>(null);

const MAIN_ROOT: PortalRoot | null =
  typeof window === 'undefined' ? null : { doc: document, win: window };

export const usePortalRoot = (): PortalRoot => {
  const ctx = useContext(PortalRootContext);
  if (ctx) return ctx;
  if (!MAIN_ROOT) throw new Error('usePortalRoot needs a browser');
  return MAIN_ROOT;
};

let openWindows: readonly Window[] = [];
let allWindows: readonly Window[] =
  typeof window === 'undefined' ? [] : [window];
const setOpenWindows = (next: readonly Window[]) => {
  openWindows = next;
  allWindows = [window, ...next];
};
let focusedPopOut: Window | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const registerPopOutWindow = (win: Window): (() => void) => {
  setOpenWindows([...openWindows, win]);
  focusedPopOut = win;
  const onFocus = () => {
    focusedPopOut = win;
    emit();
  };
  const onMainFocus = () => {
    focusedPopOut = null;
    emit();
  };
  win.addEventListener('focus', onFocus);
  window.addEventListener('focus', onMainFocus);
  emit();
  return () => {
    win.removeEventListener('focus', onFocus);
    window.removeEventListener('focus', onMainFocus);
    setOpenWindows(openWindows.filter((w) => w !== win));
    if (focusedPopOut === win) focusedPopOut = null;
    emit();
  };
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useAllWindows = (): readonly Window[] =>
  useSyncExternalStore(
    subscribe,
    () => allWindows,
    () => allWindows
  );

export const useFocusedRoot = (): PortalRoot => {
  const win = useSyncExternalStore(
    subscribe,
    () => focusedPopOut,
    () => null
  );
  const popOut = useMemo(
    () => (win ? { doc: win.document, win } : null),
    [win]
  );
  if (popOut) return popOut;
  if (!MAIN_ROOT) throw new Error('useFocusedRoot needs a browser');
  return MAIN_ROOT;
};
