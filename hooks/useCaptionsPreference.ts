import { useCallback, useSyncExternalStore } from 'react';

type CaptionsChoice = 'on' | 'off' | 'unset';

const KEY = 'spart-video-captions';
const listeners = new Set<() => void>();
let current: CaptionsChoice | null = null;
let shownByYouTube = false;

function read(): CaptionsChoice {
  if (current === null) {
    try {
      const saved = window.localStorage.getItem(KEY);
      current = saved === 'on' || saved === 'off' ? saved : 'unset';
    } catch {
      current = 'unset';
    }
  }
  return current;
}

function write(choice: 'on' | 'off'): void {
  current = choice;
  try {
    window.localStorage.setItem(KEY, choice);
  } catch {
    current = choice;
  }
  listeners.forEach((listener) => listener());
}

const isOn = (): boolean =>
  read() === 'unset' ? shownByYouTube : read() === 'on';

export function noteCaptionsShownByYouTube(shown: boolean): void {
  if (shown === shownByYouTube) return;
  shownByYouTube = shown;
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
  captionsChosen: boolean;
  toggleCaptions: () => void;
} {
  const captionsOn = useSyncExternalStore(subscribe, isOn, () => false);
  const captionsChosen = useSyncExternalStore(
    subscribe,
    () => read() !== 'unset',
    () => false
  );
  const toggleCaptions = useCallback(() => write(isOn() ? 'off' : 'on'), []);
  return { captionsOn, captionsChosen, toggleCaptions };
}
