import React, { useSyncExternalStore } from 'react';
import { attemptChunkReload, loadOptionalChunk } from './chunkLoadError';

interface LoadState<P> {
  component: React.ComponentType<P> | null;
  failed: boolean;
}

export interface OnDemandFallbacks<P> {
  loading: (props: P) => React.ReactNode;
  failed: (props: P, retry: () => Promise<void>) => React.ReactNode;
}

export function onDemandComponent<P extends object>(
  load: () => Promise<React.ComponentType<P>>,
  fallbacks: OnDemandFallbacks<P>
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

  const retry = async (): Promise<void> => {
    await preload();
    if (state.component || !navigator.onLine) return;
    if (!attemptChunkReload()) window.location.reload();
  };

  const subscribe = (notify: () => void) => {
    listeners.add(notify);
    const fetchAgain = () => void preload();
    fetchAgain();
    window.addEventListener('online', fetchAgain);
    return () => {
      listeners.delete(notify);
      window.removeEventListener('online', fetchAgain);
    };
  };

  const getState = () => state;

  const Component = (props: P) => {
    const { component, failed } = useSyncExternalStore(subscribe, getState);
    if (component) return React.createElement(component, props);
    return failed ? fallbacks.failed(props, retry) : fallbacks.loading(props);
  };

  return { Component, preload };
}
