export type HandOffState = 'active' | 'pop-out-pending' | 'handed-off';

let state: HandOffState = 'active';
const listeners = new Set<() => void>();

const set = (next: HandOffState) => {
  if (state === next) return;
  state = next;
  for (const l of listeners) l();
};

export const getHandOffState = (): HandOffState => state;

export const isHandedOff = (): boolean => state !== 'active';

export const subscribeHandOff = (onChange: () => void): (() => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};

export const markHandedOff = (): void => set('handed-off');

export const markPopOutPending = (): void => {
  if (state === 'active') set('pop-out-pending');
};

export const clearPopOutPending = (): void => {
  if (state === 'pop-out-pending') set('active');
};

export const resetHandOffForTests = (): void => {
  state = 'active';
};

export function isFramedWindow(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const SCHOOLOGY_HOST = /(^|\.)schoology\.com$/i;

export function isSchoologyFrame(): boolean {
  if (!isFramedWindow()) return false;
  const origins: string[] = [];
  try {
    const ancestors = window.location.ancestorOrigins;
    if (ancestors)
      for (let i = 0; i < ancestors.length; i++)
        origins.push(ancestors[i] ?? '');
  } catch {
    // Not every browser has ancestorOrigins.
  }
  if (document.referrer) origins.push(document.referrer);
  return origins.some((o) => {
    try {
      return SCHOOLOGY_HOST.test(new URL(o).hostname);
    } catch {
      return false;
    }
  });
}
