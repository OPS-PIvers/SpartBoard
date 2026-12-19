import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { Toast } from '@/types';

const writePlcActivityEvent = vi.fn<(...a: unknown[]) => Promise<void>>(() =>
  Promise.resolve()
);
vi.mock('@/utils/plcActivity', () => ({
  writePlcActivityEvent: (...args: unknown[]): Promise<void> =>
    writePlcActivityEvent(...args),
}));

const mockUser = {
  uid: 'me-uid',
  displayName: 'Mona Member',
  email: 'mona@example.com',
};
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: mockUser }),
}));

const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
  query: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => ({ __ts: true })),
  updateDoc: vi.fn(),
}));

import { usePlcSoftDelete } from '@/hooks/usePlcTrash';
import { parseTodo } from '@/hooks/usePlcTodos';
import { parseDoc } from '@/hooks/usePlcDocs';
import { parsePlcQuizEntry } from '@/hooks/usePlcQuizzes';
import { parsePlcVideoActivityEntry } from '@/hooks/usePlcVideoActivities';

const isLive = (item: { deletedAt?: number | null }) => item.deletedAt == null;

function mustParse<T>(value: T | null, label: string): T {
  if (value === null) throw new Error(`expected ${label} to parse, got null`);
  return value;
}

describe('soft-delete list filtering', () => {
  it('parseTodo surfaces deletedAt and the live filter drops tombstoned to-dos', () => {
    const live = mustParse(
      parseTodo('a', {
        text: 'Live',
        done: false,
        createdBy: 'u',
        createdAt: 1,
      }),
      'live todo'
    );
    const deleted = mustParse(
      parseTodo('b', {
        text: 'Deleted',
        done: false,
        createdBy: 'u',
        createdAt: 1,
        deletedAt: 5000,
      }),
      'deleted todo'
    );
    expect(live.deletedAt).toBeUndefined();
    expect(deleted.deletedAt).toBe(5000);
    const list = [live, deleted].filter(isLive);
    expect(list).toHaveLength(1);
    expect(list[0]?.text).toBe('Live');
  });

  it('parseTodo treats explicit null deletedAt as live', () => {
    const restored = mustParse(
      parseTodo('a', {
        text: 'Restored',
        done: false,
        createdBy: 'u',
        createdAt: 1,
        deletedAt: null,
      }),
      'restored todo'
    );
    expect(restored.deletedAt).toBeNull();
    expect([restored].filter(isLive)).toHaveLength(1);
  });

  it('parseDoc surfaces deletedAt and the live filter drops tombstoned docs', () => {
    const deleted = mustParse(
      parseDoc('d', {
        title: 'Old doc',
        url: 'https://docs.google.com/document/d/x',
        createdBy: 'u',
        createdByName: 'U',
        createdAt: 1,
        updatedAt: 1,
        deletedAt: 9000,
      }),
      'deleted doc'
    );
    expect(deleted.deletedAt).toBe(9000);
    expect([deleted].filter(isLive)).toHaveLength(0);
  });

  it('parsePlcQuizEntry surfaces deletedAt (int) and filters tombstoned entries', () => {
    const base = {
      title: 'CFA',
      questionCount: 10,
      syncGroupId: 'g1',
      sharedBy: 'u',
      sharedAt: 1,
      updatedAt: 1,
    };
    const live = mustParse(parsePlcQuizEntry('q1', base), 'live quiz');
    const deleted = mustParse(
      parsePlcQuizEntry('q2', { ...base, deletedAt: 7000 }),
      'deleted quiz'
    );
    expect(live.deletedAt).toBeUndefined();
    expect(deleted.deletedAt).toBe(7000);
    expect([live, deleted].filter(isLive)).toEqual([live]);
  });

  it('parsePlcVideoActivityEntry surfaces deletedAt and filters tombstoned entries', () => {
    const base = {
      title: 'VA',
      youtubeUrl: 'https://youtu.be/x',
      questionCount: 3,
      syncGroupId: 'g1',
      sharedBy: 'u',
      sharedAt: 1,
      updatedAt: 1,
    };
    const live = mustParse(parsePlcVideoActivityEntry('v1', base), 'live VA');
    const deleted = mustParse(
      parsePlcVideoActivityEntry('v2', { ...base, deletedAt: 8 }),
      'deleted VA'
    );
    expect(deleted.deletedAt).toBe(8);
    expect([live, deleted].filter(isLive)).toEqual([live]);
  });
});

describe('usePlcSoftDelete', () => {
  beforeEach(() => {
    writePlcActivityEvent.mockClear();
    addToast.mockClear();
  });

  function setup() {
    const runDelete = vi.fn().mockResolvedValue(undefined);
    const runRestore = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => usePlcSoftDelete('plc-1'));
    return { result, runDelete, runRestore };
  }

  it('runs the delete, logs item_deleted, and shows an undo toast', async () => {
    const { result, runDelete, runRestore } = setup();
    await act(async () => {
      await result.current.softDelete({
        type: 'note',
        id: 'n1',
        title: 'Agenda',
        runDelete,
        runRestore,
      });
    });

    expect(runDelete).toHaveBeenCalledTimes(1);
    expect(writePlcActivityEvent).toHaveBeenCalledWith(
      'plc-1',
      expect.objectContaining({
        type: 'item_deleted',
        actorUid: 'me-uid',
        actorName: 'Mona Member',
        targetType: 'note',
        targetId: 'n1',
        targetTitle: 'Agenda',
      })
    );
    expect(addToast).toHaveBeenCalledTimes(1);
    const [, type, action] = addToast.mock.calls[0] as [
      string,
      string,
      Toast['action'],
    ];
    expect(type).toBe('info');
    expect(action?.label).toBe('Undo');
    expect(typeof action?.onClick).toBe('function');
  });

  it('undo action restores the item and logs item_restored', async () => {
    const { result, runDelete, runRestore } = setup();
    await act(async () => {
      await result.current.softDelete({
        type: 'note',
        id: 'td1',
        title: 'Run CFA',
        runDelete,
        runRestore,
      });
    });
    const action = (
      addToast.mock.calls[0] as [string, string, Toast['action']]
    )[2];
    if (!action) throw new Error('undo toast action missing');

    writePlcActivityEvent.mockClear();
    await act(async () => {
      action.onClick();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runRestore).toHaveBeenCalledTimes(1);
    expect(writePlcActivityEvent).toHaveBeenCalledWith(
      'plc-1',
      expect.objectContaining({
        type: 'item_restored',
        targetType: 'note',
        targetId: 'td1',
        targetTitle: 'Run CFA',
      })
    );
  });

  it('does NOT show the undo toast when the delete write fails', async () => {
    const { result, runRestore } = setup();
    const runDelete = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(
      act(async () => {
        await result.current.softDelete({
          type: 'doc',
          id: 'd1',
          title: 'Doc',
          runDelete,
          runRestore,
        });
      })
    ).rejects.toThrow('boom');
    expect(addToast).not.toHaveBeenCalled();
    expect(writePlcActivityEvent).not.toHaveBeenCalled();
  });
});
