import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getDoc } from 'firebase/firestore';
import { useActiveAppHtml } from './useActiveAppHtml';
import type { MiniAppItem } from '@/types';

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ path: path.join('/') })),
  getDoc: vi.fn(),
}));

const app = (over: Partial<MiniAppItem> = {}): MiniAppItem => ({
  id: 'a1',
  title: 'App',
  html: '',
  createdAt: 1,
  ...over,
});

const snap = (data?: Partial<MiniAppItem>) =>
  ({ exists: () => !!data, data: () => data }) as never;

describe('useActiveAppHtml', () => {
  beforeEach(() => vi.mocked(getDoc).mockReset());

  it('runs the library html for a slim activeApp', async () => {
    vi.mocked(getDoc).mockResolvedValue(snap({ html: '<p>lib</p>' }));
    const { result } = renderHook(() => useActiveAppHtml(app(), 'u1'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.app?.html).toBe('<p>lib</p>');
    expect(vi.mocked(getDoc).mock.calls[0][0]).toEqual({
      path: 'users/u1/miniapps/a1',
    });
  });

  it('leaves an inline activeApp alone and reads nothing', () => {
    const inline = app({ html: '<p>inline</p>' });
    const { result } = renderHook(() => useActiveAppHtml(inline, 'u1'));
    expect(result.current).toEqual({ app: inline, loading: false });
    expect(getDoc).not.toHaveBeenCalled();
  });

  it('leaves a Drive-backed app alone', () => {
    const big = app({
      htmlFile: { driveFileId: 'f', bytes: 5 },
    });
    const { result } = renderHook(() => useActiveAppHtml(big, 'u1'));
    expect(result.current.loading).toBe(false);
    expect(getDoc).not.toHaveBeenCalled();
  });

  it('falls back to empty html when the doc is missing', async () => {
    vi.mocked(getDoc).mockResolvedValue(snap());
    const { result } = renderHook(() => useActiveAppHtml(app(), 'u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.app?.html).toBe('');
  });
});
