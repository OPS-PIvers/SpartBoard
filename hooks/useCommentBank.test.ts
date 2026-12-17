import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentBank } from '@/types';
import {
  addBankItem,
  removeBankItem,
  updateBankItem,
} from '@/utils/commentBank';

const settle = () => new Promise((r) => setTimeout(r, 0));

// One in-memory bank doc on the "server"; the listener and transactions both read it.
let stored: Record<string, unknown> | undefined;
let listener: ((snap: unknown) => void) | null = null;
let listenError: ((err: unknown) => void) | null = null;
let failNextCommit = false;
let beforeCommit: (() => void) | null = null;
let slowReads = false;

const snapOf = () => ({
  exists: () => stored !== undefined,
  data: () => stored,
  metadata: { fromCache: false },
});
const push = () => listener?.(snapOf());

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: (
    _ref: unknown,
    next: (snap: unknown) => void,
    error: (err: unknown) => void
  ) => {
    listener = next;
    listenError = error;
    return () => {
      listener = null;
    };
  },
  runTransaction: async (
    _db: unknown,
    fn: (tx: unknown) => Promise<unknown>
  ) => {
    // Like Firestore: if the doc changed after the read, the commit fails and the function reruns.
    for (let attempt = 0; attempt < 5; attempt++) {
      let write: Record<string, unknown> | undefined;
      const seen = stored;
      const result = await fn({
        get: async () => {
          const snap = snapOf();
          if (slowReads) await settle();
          return snap;
        },
        set: (_ref: unknown, data: Record<string, unknown>) => {
          write = data;
        },
      });
      const hook = beforeCommit;
      beforeCommit = null;
      hook?.();
      if (failNextCommit) {
        failNextCommit = false;
        throw new Error('permission-denied');
      }
      if (stored !== seen) continue;
      if (write) stored = write;
      return result;
    }
    throw new Error('aborted');
  },
}));
vi.mock('@/config/firebase', () => ({ db: {} }));

import { useCommentBankDoc, type CommentBankApi } from './useCommentBank';

const api = (r: { current: CommentBankApi | null }): CommentBankApi => {
  if (!r.current) throw new Error('bank off');
  return r.current;
};

const item = (id: string, name: string) => ({ id, name });
const bankOf = (...names: string[]): CommentBank => ({
  groups: [],
  items: names.map((n, i) => item(`id-${i}`, n)),
});

const mount = (onProblem = vi.fn()) => {
  const hook = renderHook(() =>
    useCommentBankDoc('u1', true, undefined, onProblem)
  );
  return { ...hook, onProblem };
};

const names = (b: CommentBank) => b.items.map((it) => it.name);

describe('useCommentBankDoc', () => {
  beforeEach(() => {
    stored = undefined;
    listener = null;
    listenError = null;
    failNextCommit = false;
    beforeCommit = null;
    slowReads = false;
  });

  it('keeps a change another tab saved while this tab adds an item', async () => {
    stored = { ...bankOf('Clarity') };
    const { result } = mount();
    act(push);
    // Another tab adds "Run-on" after this tab last heard from the server.
    stored = { ...bankOf('Clarity', 'Run-on'), version: 1 };
    let added: string | undefined;
    await act(async () => {
      await settle();
      api(result).update((b) => {
        const res = addBankItem(b, { name: 'Wordiness' });
        added = res?.item.id;
        return res ? res.bank : b;
      });
    });
    expect(names(stored as unknown as CommentBank)).toEqual([
      'Clarity',
      'Run-on',
      'Wordiness',
    ]);
    // The id the caller saw is the one that was saved.
    expect((stored as unknown as CommentBank).items[2].id).toBe(added);
    expect(stored?.version).toBe(2);
  });

  it('shows the edit right away and keeps it until the server copy has it', async () => {
    stored = { ...bankOf('Clarity'), version: 1 };
    const { result } = mount();
    act(push);
    await act(async () => {
      await settle();
      api(result).update((b) => removeBankItem(b, 'id-0'));
    });
    expect(names(api(result).bank)).toEqual([]);
    // A stale snapshot from before the commit doesn't bring the item back.
    act(() =>
      listener?.({
        exists: () => true,
        data: () => ({ ...bankOf('Clarity'), version: 1 }),
        metadata: { fromCache: false },
      })
    );
    expect(names(api(result).bank)).toEqual([]);
    act(push);
    expect(names(api(result).bank)).toEqual([]);
  });

  it('rolls back a failed save and reports it', async () => {
    stored = { ...bankOf('Clarity'), version: 1 };
    const { result, onProblem } = mount();
    act(push);
    failNextCommit = true;
    await act(async () => {
      await settle();
      api(result).update((b) => updateBankItem(b, 'id-0', { name: 'Unclear' }));
    });
    expect(names(api(result).bank)).toEqual(['Clarity']);
    expect(names(stored as unknown as CommentBank)).toEqual(['Clarity']);
    expect(onProblem).toHaveBeenCalledWith('save');
  });

  it('refuses edits after the bank fails to load, so nothing overwrites it', async () => {
    stored = { ...bankOf('Clarity', 'Run-on'), version: 3 };
    const { result, onProblem } = mount();
    act(() => listenError?.(new Error('unavailable')));
    expect(api(result).loading).toBe(false);
    await act(async () => {
      await settle();
      api(result).update(
        (b) => addBankItem(b, { name: 'Wordiness' })?.bank ?? b
      );
    });
    expect(names(stored as unknown as CommentBank)).toEqual([
      'Clarity',
      'Run-on',
    ]);
    expect(onProblem).toHaveBeenCalledWith('load');
  });

  it('writes nothing before the first snapshot', async () => {
    stored = { ...bankOf('Clarity'), version: 1 };
    const { result, onProblem } = mount();
    await act(async () => {
      await settle();
      api(result).update(
        (b) => addBankItem(b, { name: 'Wordiness' })?.bank ?? b
      );
    });
    expect(names(stored as unknown as CommentBank)).toEqual(['Clarity']);
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('replays an edit on newer data when a commit races another tab', async () => {
    stored = { ...bankOf('Clarity', 'Run-on'), version: 1 };
    const { result } = mount();
    act(push);
    beforeCommit = () => {
      // Another tab commits between this tab's read and its commit.
      stored = { ...bankOf('Clarity', 'Run-on', 'Passive voice'), version: 2 };
    };
    await act(async () => {
      await settle();
      api(result).update((b) => removeBankItem(b, 'id-1'));
    });
    expect(names(stored as unknown as CommentBank)).toEqual([
      'Clarity',
      'Passive voice',
    ]);
    expect(stored?.version).toBe(3);
  });

  it("saves this tab's quick edits in the order they were made", async () => {
    stored = { ...bankOf('Clarity'), version: 1 };
    slowReads = true;
    const { result } = mount();
    act(push);
    await act(async () => {
      await settle();
      let id: string | undefined;
      api(result).update((b) => {
        const res = addBankItem(b, { name: 'Wordiness' });
        id = res?.item.id;
        return res ? res.bank : b;
      });
      api(result).update((b) => (id ? removeBankItem(b, id) : b));
      for (let i = 0; i < 10; i++) await settle();
    });
    expect(names(stored as unknown as CommentBank)).toEqual(['Clarity']);
    act(push);
    expect(names(api(result).bank)).toEqual(['Clarity']);
  });
});
