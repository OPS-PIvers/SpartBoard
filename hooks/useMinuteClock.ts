import { useSyncExternalStore } from 'react';

const TICK_MS = 60_000;

let currentMs = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

const subscribe = (onStoreChange: () => void): (() => void) => {
  listeners.add(onStoreChange);
  currentMs = Date.now();
  timer ??= setInterval(() => {
    currentMs = Date.now();
    listeners.forEach((listener) => listener());
  }, TICK_MS);
  return () => {
    listeners.delete(onStoreChange);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
};

const getSnapshot = (): number => currentMs;

const noSubscribe = (): (() => void) => () => undefined;

export const useMinuteClock = (enabled = true): number =>
  useSyncExternalStore(
    enabled ? subscribe : noSubscribe,
    getSnapshot,
    getSnapshot
  );
