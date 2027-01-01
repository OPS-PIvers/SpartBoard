import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import type { DrawableObject, PathObject } from '@/types';

interface OnSnapshotCallback {
  (snapshot: { docs: Array<{ id: string; data: () => DrawableObject }> }): void;
}

const snapshotCallbacks = new Map<string, OnSnapshotCallback>();
let onSnapshotMock = vi.fn();
let unsubscribeSpy = vi.fn();
let setDocMock = vi.fn();
let deleteDocMock = vi.fn();
let writeBatchMock = vi.fn();
const collectionMock = vi.fn((...args: unknown[]) => args.slice(1).join('/'));
const docMock = vi.fn((...args: unknown[]) => ({
  kind: 'docRef',
  path: args.slice(1).join('/'),
}));

vi.mock('firebase/firestore', () => ({
  collection: (...args: unknown[]): unknown => collectionMock(...args),
  doc: (...args: unknown[]): unknown => docMock(...args),
  onSnapshot: (...args: unknown[]): unknown => onSnapshotMock(...args),
  setDoc: (...args: unknown[]): unknown => setDocMock(...args),
  deleteDoc: (...args: unknown[]): unknown => deleteDocMock(...args),
  writeBatch: (...args: unknown[]): unknown => writeBatchMock(...args),
}));

vi.mock('@/config/firebase', () => ({
  db: { __mock: 'db' },
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));

import {
  useDrawingObjectsDoc,
  __resetForTests,
} from '@/components/widgets/DrawingWidget/useDrawingObjectsDoc';

const pathObj = (overrides: Partial<PathObject> = {}): PathObject => ({
  id: 'obj-1',
  kind: 'path',
  z: 0,
  points: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  color: '#000',
  width: 4,
  ...overrides,
});

const emitSnapshot = (path: string, objs: DrawableObject[]) => {
  const cb = snapshotCallbacks.get(path);
  if (!cb) throw new Error(`No onSnapshot callback registered for ${path}`);
  cb({ docs: objs.map((o) => ({ id: o.id, data: () => o })) });
};

const colPath = (
  uid: string,
  dashId: string,
  widgetId: string,
  pageId: string
): string =>
  [
    'users',
    uid,
    'dashboards',
    dashId,
    'drawings',
    widgetId,
    'pages',
    pageId,
    'objects',
  ].join('/');

describe('useDrawingObjectsDoc', () => {
  beforeEach(() => {
    snapshotCallbacks.clear();
    unsubscribeSpy = vi.fn();
    onSnapshotMock = vi.fn((colRef: unknown, next: OnSnapshotCallback) => {
      const path = String(colRef);
      snapshotCallbacks.set(path, next);
      return () => {
        unsubscribeSpy();
        snapshotCallbacks.delete(path);
      };
    });
    setDocMock = vi.fn().mockResolvedValue(undefined);
    deleteDocMock = vi.fn().mockResolvedValue(undefined);
    writeBatchMock = vi.fn(() => ({
      delete: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    }));
    collectionMock.mockClear();
    docMock.mockClear();
  });

  afterEach(() => {
    __resetForTests();
  });

  it('starts in loading=true and flips to loading=false after the first snapshot', () => {
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'd1',
        widgetId: 'w-iso-1',
        pageId: 'pA',
      })
    );
    expect(result.current.loading).toBe(true);
    expect(result.current.objects).toEqual([]);
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-iso-1', 'pA'), [
        pathObj({ id: 'a' }),
      ]);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.objects).toHaveLength(1);
    expect(result.current.objects[0].id).toBe('a');
  });

  it('uses the document id when the stored id differs', async () => {
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'd1',
        widgetId: 'w-doc-id',
        pageId: 'pA',
      })
    );
    const path = colPath('u1', 'd1', 'w-doc-id', 'pA');
    act(() =>
      snapshotCallbacks.get(path)?.({
        docs: [{ id: 'real', data: () => pathObj({ id: 'stored' }) }],
      })
    );
    expect(result.current.objects.map((o) => o.id)).toEqual(['real']);
    await act(() => result.current.removeObject(result.current.objects[0].id));
    expect(deleteDocMock).toHaveBeenCalledWith({
      kind: 'docRef',
      path: `${path}/real`,
    });
  });

  it('navigating to a new page starts loading=true then flips on the new snapshot', () => {
    const { result, rerender } = renderHook(
      ({ pageId }: { pageId: string }) =>
        useDrawingObjectsDoc({
          dashboardId: 'd1',
          widgetId: 'w-nav-1',
          pageId,
        }),
      { initialProps: { pageId: 'pA' } }
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-nav-1', 'pA'), [
        pathObj({ id: 'a' }),
      ]);
    });
    expect(result.current.loading).toBe(false);
    rerender({ pageId: 'pB' });
    expect(result.current.loading).toBe(true);
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-nav-1', 'pB'), [
        pathObj({ id: 'b' }),
      ]);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.objects.map((o) => o.id)).toEqual(['b']);
  });

  it('navigating BACK within the LRU window hydrates loading=false immediately', () => {
    const { result, rerender } = renderHook(
      ({ pageId }: { pageId: string }) =>
        useDrawingObjectsDoc({
          dashboardId: 'd1',
          widgetId: 'w-cache-1',
          pageId,
        }),
      { initialProps: { pageId: 'pA' } }
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-cache-1', 'pA'), [
        pathObj({ id: 'a' }),
      ]);
    });
    rerender({ pageId: 'pB' });
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-cache-1', 'pB'), [
        pathObj({ id: 'b' }),
      ]);
    });
    expect(result.current.objects.map((o) => o.id)).toEqual(['b']);
    rerender({ pageId: 'pA' });
    expect(result.current.loading).toBe(false);
    expect(result.current.objects.map((o) => o.id)).toEqual(['a']);
  });

  it('signs out (uid/dashboardId/pageId missing) by resetting to empty + loading=false', () => {
    const pageProps: { pageId: string | null } = { pageId: 'pA' };
    const { result, rerender } = renderHook(
      ({ pageId }: { pageId: string | null }) =>
        useDrawingObjectsDoc({
          dashboardId: 'd1',
          widgetId: 'w-out-1',
          pageId,
        }),
      { initialProps: pageProps }
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-out-1', 'pA'), [
        pathObj({ id: 'a' }),
      ]);
    });
    expect(result.current.objects).toHaveLength(1);
    rerender({ pageId: null });
    expect(result.current.loading).toBe(false);
    expect(result.current.objects).toEqual([]);
  });

  it('addObject writes to the page-nested object path with setDoc', async () => {
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'd1',
        widgetId: 'w-add-1',
        pageId: 'pA',
      })
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-add-1', 'pA'), []);
    });
    await act(async () => {
      await result.current.addObject(pathObj({ id: 'new-obj' }));
    });
    expect(setDocMock).toHaveBeenCalledTimes(1);
    const docCall = docMock.mock.calls.at(-1) as unknown[];
    expect(docCall.slice(1)).toEqual([
      'users',
      'u1',
      'dashboards',
      'd1',
      'drawings',
      'w-add-1',
      'pages',
      'pA',
      'objects',
      'new-obj',
    ]);
  });

  it('updateObject replaces the object so a removed field goes away', async () => {
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'd1',
        widgetId: 'w-upd-1',
        pageId: 'pA',
      })
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-upd-1', 'pA'), [
        pathObj({ id: 'x' }),
      ]);
    });
    await act(async () => {
      await result.current.updateObject(pathObj({ id: 'x', color: '#fff' }));
    });
    const lastCall = setDocMock.mock.calls.at(-1);
    expect(lastCall?.[1]).toEqual(pathObj({ id: 'x', color: '#fff' }));
    expect(lastCall?.[2]).toBeUndefined();
  });

  it('removeObject calls deleteDoc on the right path', async () => {
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'd1',
        widgetId: 'w-rm-1',
        pageId: 'pA',
      })
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-rm-1', 'pA'), [pathObj({ id: 'x' })]);
    });
    await act(async () => {
      await result.current.removeObject('x');
    });
    expect(deleteDocMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { count: 449, expectedBatches: 1 },
    { count: 450, expectedBatches: 1 },
    { count: 451, expectedBatches: 2 },
  ])(
    'clear() chunks $count objects into $expectedBatches batch(es) at the 450 boundary',
    async ({ count, expectedBatches }) => {
      const commits: Array<() => Promise<unknown>> = [];
      writeBatchMock = vi.fn(() => {
        const commit = vi.fn().mockResolvedValue(undefined);
        commits.push(commit);
        return { delete: vi.fn(), commit };
      });
      const widgetId = `w-clear-${count}`;
      const { result } = renderHook(() =>
        useDrawingObjectsDoc({
          dashboardId: 'd1',
          widgetId,
          pageId: 'pA',
        })
      );
      const objs = Array.from({ length: count }, (_, i) =>
        pathObj({ id: `o-${i}`, z: i })
      );
      act(() => {
        emitSnapshot(colPath('u1', 'd1', widgetId, 'pA'), objs);
      });
      await act(async () => {
        await result.current.clear();
      });
      expect(writeBatchMock).toHaveBeenCalledTimes(expectedBatches);
      expect(commits).toHaveLength(expectedBatches);
    }
  );

  it('clear() is a no-op when there are no objects', async () => {
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'd1',
        widgetId: 'w-empty-1',
        pageId: 'pA',
      })
    );
    act(() => {
      emitSnapshot(colPath('u1', 'd1', 'w-empty-1', 'pA'), []);
    });
    await act(async () => {
      await result.current.clear();
    });
    expect(writeBatchMock).not.toHaveBeenCalled();
  });

  describe('inside a sub share', () => {
    const inShare = ({ children }: { children: React.ReactNode }) =>
      React.createElement(
        SubShareContentContext.Provider,
        {
          value: {
            shareId: 'share-1',
            version: 0,
            load: () =>
              Promise.resolve({
                pages: [
                  { pageId: 'pA', objects: [pathObj({ id: 'from-teacher' })] },
                ],
              }),
          } as never,
        },
        children
      );

    it('shows the bundled strokes and never subscribes', async () => {
      const { result } = renderHook(
        () =>
          useDrawingObjectsDoc({
            dashboardId: 'd1',
            widgetId: 'w-share-1',
            pageId: 'pA',
          }),
        { wrapper: inShare }
      );

      await waitFor(() =>
        expect(result.current.objects.map((o) => o.id)).toEqual([
          'from-teacher',
        ])
      );
      expect(onSnapshotMock).not.toHaveBeenCalled();
    });

    it('keeps the sub’s own strokes out of Firestore', async () => {
      const { result } = renderHook(
        () =>
          useDrawingObjectsDoc({
            dashboardId: 'd1',
            widgetId: 'w-share-2',
            pageId: 'pA',
          }),
        { wrapper: inShare }
      );

      await waitFor(() => expect(result.current.objects).toHaveLength(1));
      await act(async () => {
        await result.current.addObject(pathObj({ id: 'from-sub' }));
      });

      expect(result.current.objects.map((o) => o.id)).toEqual([
        'from-teacher',
        'from-sub',
      ]);
      expect(setDocMock).not.toHaveBeenCalled();
      expect(deleteDocMock).not.toHaveBeenCalled();
    });
  });

  it('shows an empty, loaded canvas on remount after a denied read', () => {
    let errorCb: ((err: unknown) => void) | undefined;
    onSnapshotMock = vi.fn(
      (_ref: unknown, _next: unknown, err: (e: unknown) => void) => {
        errorCb = err;
        return () => undefined;
      }
    );
    const opts = {
      dashboardId: 'viewer-board',
      widgetId: 'w-denied',
      pageId: 'pA',
      ownerUid: 'host',
      ownerDashboardId: 'host-board',
    };
    const first = renderHook(() => useDrawingObjectsDoc(opts));
    act(() => errorCb?.(new Error('permission-denied')));
    expect(first.result.current.loading).toBe(false);
    const second = renderHook(() => useDrawingObjectsDoc(opts));
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.objects).toEqual([]);
  });

  it('keeps the owner canvas showing after a listener error', () => {
    let errorCb: ((err: unknown) => void) | undefined;
    let nextCb: OnSnapshotCallback | undefined;
    onSnapshotMock = vi.fn(
      (_ref: unknown, next: OnSnapshotCallback, err: (e: unknown) => void) => {
        nextCb = next;
        errorCb = err;
        return () => undefined;
      }
    );
    const { result } = renderHook(() =>
      useDrawingObjectsDoc({
        dashboardId: 'own-board',
        widgetId: 'w-own-error',
        pageId: 'pA',
      })
    );
    act(() => {
      nextCb?.({
        docs: [{ id: 'kept', data: () => pathObj({ id: 'kept' }) }],
      });
    });
    expect(result.current.objects.map((o) => o.id)).toEqual(['kept']);
    act(() => errorCb?.(new Error('unavailable')));
    expect(result.current.loading).toBe(false);
    expect(result.current.objects.map((o) => o.id)).toEqual(['kept']);
  });

  describe('synced board viewer', () => {
    it('subscribes to the host path, shows the host objects and makes no writes', async () => {
      const { result } = renderHook(() =>
        useDrawingObjectsDoc({
          dashboardId: 'viewer-board',
          widgetId: 'w-viewer-1',
          pageId: 'pA',
          ownerUid: 'host',
          ownerDashboardId: 'host-board',
        })
      );
      expect(onSnapshotMock).toHaveBeenCalledTimes(1);
      act(() => {
        emitSnapshot(colPath('host', 'host-board', 'w-viewer-1', 'pA'), [
          pathObj({ id: 'host-stroke' }),
        ]);
      });
      expect(result.current.objects.map((o) => o.id)).toEqual(['host-stroke']);
      expect(
        snapshotCallbacks.has(colPath('u1', 'viewer-board', 'w-viewer-1', 'pA'))
      ).toBe(false);
      await act(async () => {
        await result.current.addObject(pathObj({ id: 'x' }));
        await result.current.updateObject(pathObj({ id: 'host-stroke' }));
        await result.current.removeObject('host-stroke');
        await result.current.clear();
      });
      expect(setDocMock).not.toHaveBeenCalled();
      expect(deleteDocMock).not.toHaveBeenCalled();
      expect(writeBatchMock).not.toHaveBeenCalled();
    });

    it('writes to the host path for a collaborator', async () => {
      const batchDelete = vi.fn();
      writeBatchMock = vi.fn(() => ({
        delete: batchDelete,
        commit: vi.fn().mockResolvedValue(undefined),
      }));
      const { result } = renderHook(() =>
        useDrawingObjectsDoc({
          dashboardId: 'collab-board',
          widgetId: 'w-collab',
          pageId: 'pA',
          ownerUid: 'host',
          ownerDashboardId: 'host-board',
          collaborates: true,
        })
      );
      const path = colPath('host', 'host-board', 'w-collab', 'pA');
      act(() => emitSnapshot(path, [pathObj({ id: 'mine' })]));
      await act(async () => {
        await result.current.addObject(pathObj({ id: 'x' }));
        await result.current.updateObject(pathObj({ id: 'mine' }));
        await result.current.removeObject('mine');
        await result.current.clear();
      });
      expect(setDocMock.mock.calls.map(([ref]) => ref as unknown)).toEqual([
        { kind: 'docRef', path: `${path}/x` },
        { kind: 'docRef', path: `${path}/mine` },
      ]);
      expect(deleteDocMock).toHaveBeenCalledWith({
        kind: 'docRef',
        path: `${path}/mine`,
      });
      expect(batchDelete).toHaveBeenCalledWith({
        kind: 'docRef',
        path: `${path}/mine`,
      });
    });

    it('reads the viewer own path once the owner options are dropped', async () => {
      const { rerender } = renderHook(
        ({ owned }: { owned: boolean }) =>
          useDrawingObjectsDoc({
            dashboardId: 'viewer-board',
            widgetId: 'w-viewer-2',
            pageId: 'pA',
            ownerUid: owned ? 'host' : null,
            ownerDashboardId: owned ? 'host-board' : null,
          }),
        { initialProps: { owned: true } }
      );
      expect(
        snapshotCallbacks.has(colPath('host', 'host-board', 'w-viewer-2', 'pA'))
      ).toBe(true);
      const unsubscribesBefore = unsubscribeSpy.mock.calls.length;
      rerender({ owned: false });
      await waitFor(() =>
        expect(unsubscribeSpy.mock.calls.length).toBeGreaterThan(
          unsubscribesBefore
        )
      );
      expect(
        snapshotCallbacks.has(colPath('host', 'host-board', 'w-viewer-2', 'pA'))
      ).toBe(false);
      expect(
        snapshotCallbacks.has(colPath('u1', 'viewer-board', 'w-viewer-2', 'pA'))
      ).toBe(true);
    });

    it('reads the own path when only one owner option is given', () => {
      renderHook(() =>
        useDrawingObjectsDoc({
          dashboardId: 'viewer-board',
          widgetId: 'w-viewer-3',
          pageId: 'pA',
          ownerUid: 'host',
          ownerDashboardId: null,
        })
      );
      expect(
        snapshotCallbacks.has(colPath('u1', 'viewer-board', 'w-viewer-3', 'pA'))
      ).toBe(true);
    });
  });
});
