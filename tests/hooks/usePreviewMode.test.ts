import React, { StrictMode } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePreviewMode } from '@/hooks/usePreviewMode';

const setLocation = (search: string, hash = '', pathname = '/quiz') => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: {
      pathname,
      search,
      hash,
      origin: 'https://example.com',
      href: `https://example.com${pathname}${search}${hash}`,
    },
  });
};

describe('usePreviewMode', () => {
  const replaceStateSpy = vi.fn<typeof window.history.replaceState>();

  beforeEach(() => {
    replaceStateSpy.mockReset();
    window.history.replaceState = replaceStateSpy;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns true when ?preview=1 is present in the URL', () => {
    setLocation('?preview=1');
    const { result } = renderHook(() => usePreviewMode());
    expect(result.current).toBe(true);
  });

  it('returns false when preview flag is absent', () => {
    setLocation('?code=ABC');
    const { result } = renderHook(() => usePreviewMode());
    expect(result.current).toBe(false);
  });

  it('returns false on an empty query string', () => {
    setLocation('');
    const { result } = renderHook(() => usePreviewMode());
    expect(result.current).toBe(false);
  });

  it('strips preview=1 from the URL synchronously on mount', () => {
    setLocation('?code=ABC&preview=1');
    renderHook(() => usePreviewMode());
    expect(replaceStateSpy).toHaveBeenCalledTimes(1);
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/quiz?code=ABC');
  });

  it('produces a clean path when preview=1 is the only query param', () => {
    setLocation('?preview=1', '', '/join');
    renderHook(() => usePreviewMode());
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/join');
  });

  it('preserves hash and other query params when stripping preview', () => {
    setLocation('?code=ABC&preview=1', '#section');
    renderHook(() => usePreviewMode());
    expect(replaceStateSpy).toHaveBeenCalledWith(
      null,
      '',
      '/quiz?code=ABC#section'
    );
  });

  it('does not call replaceState when preview flag is absent', () => {
    setLocation('?code=ABC');
    renderHook(() => usePreviewMode());
    expect(replaceStateSpy).not.toHaveBeenCalled();
  });

  it('captures preview state on first render — value is stable across rerenders', () => {
    setLocation('?preview=1');
    const { result, rerender } = renderHook(() => usePreviewMode());
    expect(result.current).toBe(true);
    setLocation('');
    rerender();
    expect(result.current).toBe(true);
  });

  it('returns true and strips the URL under React.StrictMode (initializer purity)', () => {
    setLocation('?code=ABC&preview=1');
    const { result } = renderHook(() => usePreviewMode(), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        React.createElement(StrictMode, null, children),
    });
    expect(result.current).toBe(true);
    expect(replaceStateSpy).toHaveBeenCalled();
    expect(replaceStateSpy).toHaveBeenLastCalledWith(
      null,
      '',
      '/quiz?code=ABC'
    );
  });
});
