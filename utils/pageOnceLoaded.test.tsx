import React, { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { pageOnceLoaded } from '@/utils/pageOnceLoaded';
import { handlePreloadError } from '@/utils/chunkLoadError';

const Quiz: React.FC<{ name: string }> = ({ name }) => <p>quiz {name}</p>;

const loaderShown = vi.fn();
const Loader = () => {
  useLayoutEffect(() => {
    loaderShown();
  }, []);
  return <p>loading</p>;
};

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  loaderShown.mockClear();
  window.sessionStorage.clear();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  consoleError.mockRestore();
  vi.unstubAllGlobals();
});

describe('pageOnceLoaded', () => {
  it('renders a preloaded page at once, without showing the loader', async () => {
    const load = vi.fn(() => Promise.resolve(Quiz));
    const { Component, preload } = pageOnceLoaded(load, <Loader />);
    await preload();

    render(<Component name="Ada" />);

    expect(screen.getByText('quiz Ada')).toBeInTheDocument();
    expect(loaderShown).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows a page that arrives late as soon as it arrives', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    let arrive: (page: typeof Quiz) => void = () => undefined;
    const { Component } = pageOnceLoaded(
      () => new Promise<typeof Quiz>((resolve) => (arrive = resolve)),
      <Loader />
    );
    const container = document.createElement('div');
    const root = createRoot(container);
    root.render(<Component name="Ada" />);
    await vi.waitFor(() => expect(container).toHaveTextContent('loading'));

    arrive(Quiz);
    await nextTask();

    expect(container).toHaveTextContent('quiz Ada');
    root.unmount();
  });

  it('shares one import between the early start and the first render', async () => {
    const load = vi.fn(() => Promise.resolve(Quiz));
    const { Component, preload } = pageOnceLoaded(load, <Loader />);
    void preload();

    render(<Component name="Ada" />);

    expect(await screen.findByText('quiz Ada')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('offline'))],
    ['resolves to undefined', () => Promise.resolve(undefined)],
  ])(
    'imports again on a later render when it %s',
    async (_how, firstImport) => {
      const importModule = vi
        .fn<() => Promise<{ Quiz: typeof Quiz } | undefined>>()
        .mockImplementationOnce(firstImport)
        .mockResolvedValue({ Quiz });
      const { Component, preload } = pageOnceLoaded(
        () => importModule().then((m) => (m as { Quiz: typeof Quiz }).Quiz),
        <Loader />
      );
      await preload();
      expect(consoleError).toHaveBeenCalledTimes(1);

      render(<Component name="Ada" />);

      expect(await screen.findByText('quiz Ada')).toBeInTheDocument();
      expect(importModule).toHaveBeenCalledTimes(2);
    }
  );

  it('keeps the loader after a failure and retries when back online', async () => {
    const load = vi
      .fn<() => Promise<typeof Quiz>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(Quiz);
    const { Component } = pageOnceLoaded(load, <Loader />);
    render(<Component name="Ada" />);
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(screen.getByText('loading')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(await screen.findByText('quiz Ada')).toBeInTheDocument();
  });

  it('still lets a missing chunk reload the page, once', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    window.addEventListener('vite:preloadError', handlePreloadError);
    const importMissingChunk = () => {
      const event = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(event);
      if (!event.defaultPrevented) return Promise.reject(new Error('missing'));
      return Promise.resolve(undefined as unknown as { Quiz: typeof Quiz });
    };
    const { preload } = pageOnceLoaded(
      () => importMissingChunk().then((m) => m.Quiz),
      <Loader />
    );

    try {
      await preload();
      await preload();
    } finally {
      window.removeEventListener('vite:preloadError', handlePreloadError);
    }

    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
