import { act, renderHook, waitFor } from '@testing-library/react';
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

  it('takes the results fields from the library doc and keeps the slim ones when it is gone', async () => {
    const stale = app({
      collectsResults: true,
      submitCheck: { len: 1, submits: false },
    });
    vi.mocked(getDoc).mockResolvedValue(
      snap({ html: '<p>lib</p>', submitCheck: { len: 9, submits: true } })
    );
    const first = renderHook(() => useActiveAppHtml(stale, 'u1'));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(first.result.current.app).toMatchObject({
      submitCheck: { len: 9, submits: true },
    });
    expect(first.result.current.app?.collectsResults).toBeUndefined();

    vi.mocked(getDoc).mockResolvedValue(snap());
    const gone = renderHook(() => useActiveAppHtml(stale, 'u1'));
    await waitFor(() => expect(gone.result.current.loading).toBe(false));
    expect(gone.result.current.app).toMatchObject({
      collectsResults: true,
      submitCheck: { len: 1, submits: false },
    });
  });

  it.each([
    ['their own deleted app', 'u1', true],
    ['an app from another library', 'u2', false],
    ['an app with no recorded library', undefined, false],
  ])('reports deleted for %s: %s', async (_label, owner, deleted) => {
    vi.mocked(getDoc).mockResolvedValue(snap());
    const slimApp = app(owner ? { libraryOwnerUid: owner } : {});
    const { result } = renderHook(() => useActiveAppHtml(slimApp, 'u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.deleted).toBe(deleted);
    expect(result.current.unavailable).toBe(!deleted);
  });

  it('leaves an inline activeApp alone and reads nothing', () => {
    const inline = app({ html: '<p>inline</p>' });
    const { result } = renderHook(() => useActiveAppHtml(inline, 'u1'));
    expect(result.current).toMatchObject({
      app: inline,
      loading: false,
      error: false,
    });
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

  it('carries a Drive file from the library doc', async () => {
    const htmlFile = { driveFileId: 'f1', bytes: 9 } as MiniAppItem['htmlFile'];
    vi.mocked(getDoc).mockResolvedValue(snap({ html: '', htmlFile }));
    const { result } = renderHook(() => useActiveAppHtml(app(), 'u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.app?.htmlFile).toEqual(htmlFile);
  });

  it('flags an error when the read rejects, and retry reads again', async () => {
    vi.mocked(getDoc).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useActiveAppHtml(app(), 'u1'));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.loading).toBe(false);
    vi.mocked(getDoc).mockResolvedValue(snap({ html: '<p>ok</p>' }));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.app?.html).toBe('<p>ok</p>'));
    expect(result.current.error).toBe(false);
  });

  it('never shows an old id result after the app changes mid-flight', async () => {
    let resolveOld: (v: never) => void = () => undefined;
    vi.mocked(getDoc)
      .mockReturnValueOnce(new Promise((r) => (resolveOld = r)))
      .mockResolvedValueOnce(snap({ html: '<p>new</p>' }));
    const { result, rerender } = renderHook(
      ({ a }) => useActiveAppHtml(a, 'u1'),
      { initialProps: { a: app({ id: 'old' }) } }
    );
    rerender({ a: app({ id: 'new' }) });
    await waitFor(() => expect(result.current.app?.html).toBe('<p>new</p>'));
    await act(() => {
      resolveOld(snap({ html: '<p>old</p>' }));
      return Promise.resolve();
    });
    expect(result.current.app?.html).toBe('<p>new</p>');
  });

  it('reads nothing when there is no uid', () => {
    const { result } = renderHook(() => useActiveAppHtml(app(), undefined));
    expect(result.current.loading).toBe(false);
    expect(getDoc).not.toHaveBeenCalled();
  });
});
