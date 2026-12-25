import React, { Suspense, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { preloadableLazy } from '@/utils/preloadableLazy';
import { handlePreloadError } from '@/utils/chunkLoadError';

const Board: React.FC<{ name: string }> = ({ name }) => <p>board {name}</p>;

const loaderShown = vi.fn();
const Loader = () => {
  useLayoutEffect(() => {
    loaderShown();
  }, []);
  return <p>loading</p>;
};

const page = (Component: React.ComponentType<{ name: string }>) => (
  <Suspense fallback={<Loader />}>
    <Component name="Ada" />
  </Suspense>
);

const importResolvingUndefinedOnce = () => {
  let calls = 0;
  return vi.fn(() => {
    calls += 1;
    const module = calls === 1 ? undefined : { Board };
    return Promise.resolve(module as { Board: typeof Board }).then(
      (m) => m.Board
    );
  });
};

beforeEach(() => {
  loaderShown.mockClear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('preloadableLazy', () => {
  it('renders a preloaded page at once, without showing the loader', async () => {
    const load = vi.fn(() => Promise.resolve(Board));
    const { Component, preload } = preloadableLazy(load);
    await preload();

    render(page(Component));

    expect(screen.getByText('board Ada')).toBeInTheDocument();
    expect(loaderShown).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('imports on first render when nothing was preloaded', async () => {
    const load = vi.fn(() => Promise.resolve(Board));
    const { Component } = preloadableLazy(load);
    expect(load).not.toHaveBeenCalled();

    render(page(Component));

    expect(loaderShown).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('board Ada')).toBeInTheDocument();
  });

  it('imports again on render after the preload failed', async () => {
    const load = vi
      .fn<() => Promise<typeof Board>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(Board);
    const { Component, preload } = preloadableLazy(load);
    await expect(preload()).rejects.toThrow('offline');

    render(page(Component));

    expect(await screen.findByText('board Ada')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('never keeps an import that resolved to undefined', async () => {
    const load = importResolvingUndefinedOnce();
    const { Component, preload } = preloadableLazy(load);
    await expect(preload()).rejects.toThrow(TypeError);

    render(page(Component));

    expect(await screen.findByText('board Ada')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('still lets a missing chunk reload the page, once', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    window.addEventListener('vite:preloadError', handlePreloadError);
    const importMissingChunk = () => {
      const event = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(event);
      if (!event.defaultPrevented) return Promise.reject(new Error('missing'));
      return Promise.resolve(undefined as unknown as { Board: typeof Board });
    };
    const { preload } = preloadableLazy(() =>
      importMissingChunk().then((m) => m.Board)
    );

    try {
      await act(async () => {
        await preload().catch(() => undefined);
        await preload().catch(() => undefined);
      });
    } finally {
      window.removeEventListener('vite:preloadError', handlePreloadError);
    }

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
