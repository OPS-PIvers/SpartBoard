import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';

/** The document and window a subtree renders in: the main page, or a popped-out window. */
export interface PortalRoot {
  doc: Document;
  win: Window;
}

export const PortalRootContext = createContext<PortalRoot | null>(null);

const MAIN_ROOT: PortalRoot | null =
  typeof window === 'undefined' ? null : { doc: document, win: window };

/** Where portals, listeners and viewport math belong for this subtree. */
export const usePortalRoot = (): PortalRoot => {
  const ctx = useContext(PortalRootContext);
  if (ctx) return ctx;
  if (!MAIN_ROOT) throw new Error('usePortalRoot needs a browser');
  return MAIN_ROOT;
};

// Popped-out windows that are open now, newest last; app-level dialogs follow the one in focus.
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

/** The main window plus every open pop-out, for page-wide keyboard shortcuts. */
export const useAllWindows = (): readonly Window[] =>
  useSyncExternalStore(
    subscribe,
    () => allWindows,
    () => allWindows
  );

/** The pop-out the teacher is working in, or the main page; app-level dialogs open there. */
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
