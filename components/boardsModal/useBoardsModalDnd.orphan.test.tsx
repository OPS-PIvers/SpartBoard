import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DragEndEvent } from '@dnd-kit/core';
import type { Collection } from '@/types';
import { useBoardsModalDnd } from './useBoardsModalDnd';

const reorderSiblings = vi.fn().mockResolvedValue(undefined);
const collections = [
  { id: 'a', name: 'A', order: 0, parentCollectionId: null },
  { id: 'b', name: 'B', order: 1, parentCollectionId: null },
  { id: 'orphan', name: 'O', order: 2, parentCollectionId: 'gone' },
] as Collection[];

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    moveBoardToCollection: vi.fn(),
    reorderDashboards: vi.fn(),
    addToast: vi.fn(),
    collectionsApi: {
      collections,
      moveCollection: vi.fn(),
      reorderSiblings,
    },
  }),
}));
vi.mock('@/hooks/useConfirmLinkedBoardRemoval', () => ({
  useConfirmLinkedBoardRemoval: () => vi.fn().mockResolvedValue(true),
  useConfirmLinkedCollectionMove: () => vi.fn().mockResolvedValue(true),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

describe('useBoardsModalDnd orphan Collections', () => {
  it('reorders an orphan among the top-level Collections it is shown with', async () => {
    const { result } = renderHook(() =>
      useBoardsModalDnd({ visibleBoardIds: [] })
    );
    const event = {
      active: { id: 'collection:orphan' },
      collisions: [
        {
          id: 'collection:a',
          data: {
            pointer: { x: 1, y: 1 },
            rect: { left: 0, top: 0, width: 100, height: 100 },
          },
        },
      ],
    } as unknown as DragEndEvent;
    await act(async () => {
      await result.current.handleDragEnd(event);
    });
    expect(reorderSiblings).toHaveBeenCalledWith(null, ['orphan', 'a', 'b']);
  });
});
