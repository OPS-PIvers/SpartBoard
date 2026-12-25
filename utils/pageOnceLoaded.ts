import React, { useSyncExternalStore } from 'react';

export function pageOnceLoaded<P extends object>(
  load: () => Promise<React.ComponentType<P>>,
  loader: React.ReactNode
) {
  let page: React.ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const preload = (): Promise<void> => {
    if (page) return Promise.resolve();
    pending ??= load()
      .then((loaded) => {
        page = loaded;
        listeners.forEach((notify) => notify());
      })
      .catch((error: unknown) => {
        console.error('[pageOnceLoaded] page failed to load', error);
      })
      .finally(() => {
        pending = null;
      });
    return pending;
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

  const getPage = () => page;

  const Component = (props: P) => {
    const loaded = useSyncExternalStore(subscribe, getPage);
    return loaded ? React.createElement(loaded, props) : loader;
  };

  return { Component, preload };
}
