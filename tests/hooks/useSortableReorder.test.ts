import { createElement, type ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useSortableReorder } from '@/components/common/library/useSortableReorder';
import { DashboardActionsContext } from '@/context/dashboardCanvasStore';

interface Item {
  id: string;
  label: string;
}

const makeItems = (ids: string[]): Item[] =>
  ids.map((id) => ({ id, label: id.toUpperCase() }));

const getId = (item: Item) => item.id;

describe('useSortableReorder', () => {
  it('returns the items in their original order by default', () => {
    const items = makeItems(['a', 'b', 'c']);
    const onCommit = vi.fn();

    const { result } = renderHook(() =>
      useSortableReorder({ items, getId, onCommit })
    );

    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'b', 'c']);
    expect(result.current.isCommitting).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('optimistically reorders before the commit resolves', async () => {
    const items = makeItems(['a', 'b', 'c']);
    let resolveCommit: (() => void) | null = null;
    const onCommit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCommit = resolve;
        })
    );

    const { result } = renderHook(() =>
      useSortableReorder({ items, getId, onCommit })
    );

    let reorderPromise: Promise<void> | undefined;
    act(() => {
      reorderPromise = result.current.handleReorder(['c', 'a', 'b']);
    });

    expect(result.current.orderedItems.map(getId)).toEqual(['c', 'a', 'b']);
    expect(result.current.isCommitting).toBe(true);
    expect(onCommit).toHaveBeenCalledWith(['c', 'a', 'b']);

    await act(async () => {
      resolveCommit?.();
      await reorderPromise;
    });

    expect(result.current.orderedItems.map(getId)).toEqual(['c', 'a', 'b']);
    expect(result.current.isCommitting).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('clears a prior error after a successful commit', async () => {
    const items = makeItems(['a', 'b', 'c']);
    const onCommit = vi
      .fn<(ids: string[]) => Promise<void>>()
      .mockRejectedValueOnce(new Error('nope'))
      .mockResolvedValueOnce(undefined);

    const { result } = renderHook(() =>
      useSortableReorder({ items, getId, onCommit })
    );

    await act(async () => {
      await result.current.handleReorder(['b', 'a', 'c']);
    });
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('nope');
    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'b', 'c']);

    await act(async () => {
      await result.current.handleReorder(['c', 'b', 'a']);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.orderedItems.map(getId)).toEqual(['c', 'b', 'a']);
  });

  it('reverts the order and captures the error when commit rejects', async () => {
    const items = makeItems(['a', 'b', 'c']);
    const onCommit = vi.fn().mockRejectedValue(new Error('persist failed'));

    const { result } = renderHook(() =>
      useSortableReorder({ items, getId, onCommit })
    );

    await act(async () => {
      await result.current.handleReorder(['c', 'a', 'b']);
    });

    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'b', 'c']);
    expect(result.current.isCommitting).toBe(false);
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('persist failed');
  });

  it('re-syncs orderedItems when the items prop id set changes', () => {
    const initial = makeItems(['a', 'b', 'c']);
    const onCommit = vi.fn();

    const { result, rerender } = renderHook(
      ({ items }) => useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: initial } }
    );

    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'b', 'c']);

    const next = makeItems(['a', 'd', 'e']);
    rerender({ items: next });

    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'd', 'e']);
  });

  it('preserves optimistic order when prop items update but id set is unchanged', async () => {
    const first = makeItems(['a', 'b', 'c']);
    const onCommit = vi.fn().mockResolvedValue(undefined);

    const { result, rerender } = renderHook(
      ({ items }) => useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: first } }
    );

    await act(async () => {
      await result.current.handleReorder(['c', 'a', 'b']);
    });
    expect(result.current.orderedItems.map(getId)).toEqual(['c', 'a', 'b']);

    const refreshed: Item[] = [
      { id: 'a', label: 'AAA' },
      { id: 'b', label: 'BBB' },
      { id: 'c', label: 'CCC' },
    ];
    rerender({ items: refreshed });

    await waitFor(() => {
      expect(result.current.orderedItems.map(getId)).toEqual(['c', 'a', 'b']);
    });
    expect(result.current.orderedItems.find((i) => i.id === 'a')?.label).toBe(
      'AAA'
    );
  });

  it('absorbs a changed item body when ids and order are unchanged', () => {
    const first = makeItems(['a', 'b', 'c']);
    const onCommit = vi.fn();

    const { result, rerender } = renderHook(
      ({ items }) => useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: first } }
    );

    const edited: Item[] = [first[0], { id: 'b', label: 'BBB' }, first[2]];
    rerender({ items: edited });

    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'b', 'c']);
    expect(result.current.orderedItems[1].label).toBe('BBB');
  });

  it('does not loop when the caller passes a fresh array reference on every render', () => {
    const onCommit = vi.fn();

    const { rerender, result } = renderHook(
      ({ items }) => useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: makeItems(['a', 'b', 'c']) } }
    );

    for (let i = 0; i < 5; i++) {
      rerender({ items: makeItems(['a', 'b', 'c']) });
    }

    expect(result.current.orderedItems.map(getId)).toEqual(['a', 'b', 'c']);
  });

  it('adopts a new upstream order when no commit is in flight', () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(
      ({ items }) => useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: makeItems(['a', 'b', 'c']) } }
    );

    rerender({ items: makeItems(['c', 'a', 'b']) });

    expect(result.current.orderedItems.map(getId)).toEqual(['c', 'a', 'b']);
  });

  it('keeps the optimistic order while a commit is in flight', async () => {
    let resolveCommit: (() => void) | null = null;
    const onCommit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCommit = resolve;
        })
    );
    const { result, rerender } = renderHook(
      ({ items }) => useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: makeItems(['a', 'b', 'c']) } }
    );

    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.handleReorder(['b', 'c', 'a']);
    });
    rerender({ items: makeItems(['c', 'b', 'a']) });
    expect(result.current.orderedItems.map(getId)).toEqual(['b', 'c', 'a']);

    await act(async () => {
      resolveCommit?.();
      await pending;
    });
    rerender({ items: makeItems(['b', 'c', 'a']) });
    expect(result.current.orderedItems.map(getId)).toEqual(['b', 'c', 'a']);
  });

  it('keeps items that arrived mid-commit when the commit rejects', async () => {
    let rejectCommit: (e: Error) => void = () => undefined;
    const onCommit = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectCommit = reject;
        })
    );
    const { result, rerender } = renderHook(
      ({ items }: { items: Item[] }) =>
        useSortableReorder({ items, getId, onCommit }),
      { initialProps: { items: makeItems(['a', 'b', 'c']) } }
    );

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.handleReorder(['c', 'b', 'a']);
    });
    rerender({ items: makeItems(['a', 'b', 'c', 'd']) });
    await act(async () => {
      rejectCommit(new Error('nope'));
      await pending;
    });

    expect(result.current.orderedItems.map(getId)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });
});

describe('useSortableReorder refused save', () => {
  it('tells the teacher', async () => {
    const addToast = vi.fn();
    const items = makeItems(['a', 'b']);
    const { result } = renderHook(
      () =>
        useSortableReorder({
          items,
          getId,
          onCommit: () => Promise.reject(new Error('permission-denied')),
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(
            DashboardActionsContext.Provider,
            { value: { addToast } as never },
            children
          ),
      }
    );
    await act(async () => {
      await result.current.handleReorder(['b', 'a']);
    });
    expect(addToast).toHaveBeenCalledWith(
      'Could not save the new order. Please try again.',
      'error',
      undefined,
      { replaceKey: 'library-reorder' }
    );
  });
});
