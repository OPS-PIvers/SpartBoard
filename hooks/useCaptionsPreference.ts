import { useCallback, useSyncExternalStore } from 'react';

const KEY = 'spart-video-captions';
const listeners = new Set<() => void>();
let current: boolean | null = null;

function read(): boolean {
  if (current === null) {
    try {
      current = window.localStorage.getItem(KEY) === 'on';
    } catch {
      current = false;
    }
  }
  return current;
}

function write(on: boolean): void {
  current = on;
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    current = on;
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useCaptionsPreference(): {
  captionsOn: boolean;
  toggleCaptions: () => void;
} {
  const captionsOn = useSyncExternalStore(subscribe, read, () => false);
  const toggleCaptions = useCallback(() => write(!read()), []);
  return { captionsOn, toggleCaptions };
}
