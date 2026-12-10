import type { SpeechEngine, SpeechEngineCallbacks } from './types';
import type { HybridEngineOptions } from './hybridEngine';

type HybridModule = typeof import('./hybridEngine');

let loaded: HybridModule | null = null;
let loading: Promise<HybridModule | null> | null = null;

/** Fetches the paid engine's code ahead of the first start; resolves null when the chunk can't load. */
export function preloadHybridEngine(): Promise<HybridModule | null> {
  loading ??= import('./hybridEngine').then(
    (mod) => (loaded = mod),
    () => {
      loading = null;
      return null;
    }
  );
  return loading;
}

/** The paid engine with its code loaded on first use: start waits for the chunk, and stop or abort meanwhile cancel that start. */
export function createLazyHybridEngine(
  base: SpeechEngine,
  options: HybridEngineOptions
): SpeechEngine {
  let inner: SpeechEngine | null = null;
  let startId = 0;
  let waiting: SpeechEngineCallbacks | null = null;

  return {
    punctuates: base.punctuates,
    start: (startOptions, callbacks) => {
      if (!inner && loaded) inner = loaded.createHybridEngine(base, options);
      if (inner) {
        inner.start(startOptions, callbacks);
        return;
      }
      const id = ++startId;
      waiting = callbacks;
      void preloadHybridEngine().then((mod) => {
        if (id !== startId) return;
        waiting = null;
        // A chunk that fails to load leaves the free engine to carry on.
        if (mod) inner = mod.createHybridEngine(base, options);
        (inner ?? base).start(startOptions, callbacks);
      });
    },
    stop: () => {
      if (waiting) {
        const callbacks = waiting;
        waiting = null;
        startId++;
        callbacks.onEnd();
        return;
      }
      (inner ?? base).stop();
    },
    abort: () => {
      if (waiting) {
        waiting = null;
        startId++;
        return;
      }
      (inner ?? base).abort();
    },
    dispose: () => {
      if (waiting) {
        waiting = null;
        startId++;
        return;
      }
      if (inner?.dispose) inner.dispose();
      else (inner ?? base).abort();
    },
  };
}
