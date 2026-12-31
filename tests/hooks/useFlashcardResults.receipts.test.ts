import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(
  (): {
    session: Record<string, unknown>;
    ops: { op: string; ref: string; data?: unknown; options?: unknown }[];
  } => ({ session: {}, ops: [] })
);

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('firebase/firestore', () => {
  const path = (_db: unknown, ...segs: string[]) => segs.join('/');
  return {
    collection: path,
    doc: path,
    deleteField: () => 'DELETE',
    onSnapshot: (ref: string, next: (snap: unknown) => void) => {
      if (ref === 'flashcard_sessions/fc-1')
        next({ exists: () => true, id: 'fc-1', data: () => h.session });
      return () => undefined;
    },
    writeBatch: () => ({
      update: (ref: string, data: unknown) =>
        h.ops.push({ op: 'update', ref, data }),
      set: (ref: string, data: unknown, options: unknown) =>
        h.ops.push({ op: 'set', ref, data, options }),
      delete: (ref: string) => h.ops.push({ op: 'delete', ref }),
      commit: () => Promise.resolve(),
    }),
  };
});

import { useFlashcardResults } from '@/hooks/useFlashcardResults';

const PROGRESS = 'flashcard_sessions/fc-1/progress/s1';
const RECEIPT = 'flashcard_sessions/fc-1/receipts/s1';
const SHOWN = {
  mode: 'shown' as const,
  visibility: 'score-only' as const,
  publishedAt: 1,
};

const REPLACE = { mergeFields: ['resultsOverride'] };

beforeEach(() => {
  h.ops = [];
  h.session = { title: 'Numbers', cards: [], receipts: true };
});

describe('useFlashcardResults receipts', () => {
  it('copies a per-student results choice onto the receipt', async () => {
    const { result } = renderHook(() => useFlashcardResults('fc-1'));
    await act(() => result.current.setResultsOverride(['s1'], SHOWN));
    await act(() => result.current.setResultsOverride(['s1'], null));
    expect(h.ops).toEqual([
      { op: 'update', ref: PROGRESS, data: { resultsOverride: SHOWN } },
      {
        op: 'set',
        ref: RECEIPT,
        data: { resultsOverride: SHOWN },
        options: REPLACE,
      },
      { op: 'update', ref: PROGRESS, data: { resultsOverride: 'DELETE' } },
      {
        op: 'set',
        ref: RECEIPT,
        data: { resultsOverride: 'DELETE' },
        options: REPLACE,
      },
    ]);
  });

  it('resets the receipt with the progress', async () => {
    const { result } = renderHook(() => useFlashcardResults('fc-1'));
    await act(() => result.current.resetStudent('s1'));
    expect(h.ops).toEqual([
      { op: 'delete', ref: PROGRESS },
      { op: 'delete', ref: RECEIPT },
    ]);
  });

  it('leaves receipts alone on a Check assigned before them', async () => {
    h.session = { title: 'Numbers', cards: [] };
    const { result } = renderHook(() => useFlashcardResults('fc-1'));
    await act(() => result.current.setResultsOverride(['s1'], SHOWN));
    await act(() => result.current.resetStudent('s1'));
    expect(h.ops.map((op) => op.ref)).toEqual([PROGRESS, PROGRESS]);
  });
});
