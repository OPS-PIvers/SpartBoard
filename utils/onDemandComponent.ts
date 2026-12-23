import React, { useSyncExternalStore } from 'react';
import { loadOptionalChunk } from './chunkLoadError';

interface LoadState<P> {
  component: React.ComponentType<P> | null;
  failed: boolean;
}

export interface OnDemandFallbacks {
  loading: React.ReactNode;
  failed: React.ReactNode;
}

export function onDemandComponent<P extends object>(
  load: () => Promise<React.ComponentType<P>>,
  fallbacks: OnDemandFallbacks
) {
  let state: LoadState<P> = { component: null, failed: false };
  let pending: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: LoadState<P>) => {
    state = next;
    listeners.forEach((notify) => notify());
  };

  const preload = (): Promise<void> => {
    if (state.component) return Promise.resolve();
    pending ??= loadOptionalChunk(load)
      .then((component) => publish({ component, failed: false }))
      .catch(() => publish({ component: null, failed: true }))
      .finally(() => {
        pending = null;
      });
    return pending;
  };

  const subscribe = (notify: () => void) => {
    listeners.add(notify);
    const retry = () => void preload();
    retry();
    window.addEventListener('online', retry);
    return () => {
      listeners.delete(notify);
      window.removeEventListener('online', retry);
    };
  };

  const getState = () => state;

  const Component = (props: P) => {
    const { component, failed } = useSyncExternalStore(subscribe, getState);
    if (component) return React.createElement(component, props);
    return failed ? fallbacks.failed : fallbacks.loading;
  };

  return { Component, preload };
}
