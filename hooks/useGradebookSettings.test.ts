import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useGradebookSettings } from './useGradebookSettings';

type Handler = (snap: unknown) => void;
const handlers = vi.hoisted(() => new Map<string, Handler>());
const batchSet = vi.hoisted(() => vi.fn());
const batchCommit = vi.hoisted(() => vi.fn());

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segs: string[]) => segs.join('/'),
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  query: (ref: string) => ref,
  where: vi.fn(),
  deleteDoc: vi.fn(),
  setDoc: vi.fn(() => Promise.resolve()),
  writeBatch: () => ({ set: batchSet, commit: batchCommit }),
  onSnapshot: (ref: string, ...rest: unknown[]) => {
    const next = rest.find((r) => typeof r === 'function') as Handler;
    handlers.set(ref, next);
    return () => undefined;
  },
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    orgId: null,
    selectedBuildings: [],
  }),
}));
vi.mock('@/hooks/usePlcs', () => ({ usePlcs: () => ({ plcs: [] }) }));
vi.mock('@/hooks/useOrganization', () => ({
  useOrganization: () => ({ organization: null }),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const snap = (docs: { id: string; data: () => unknown }[]) => ({
  docs,
  metadata: { fromCache: false },
});
const VALUE = { scale: 'district', method: 'average' } as never;

describe('useGradebookSettings setCourseProficiency', () => {
  beforeEach(() => {
    handlers.clear();
    batchSet.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
  });

  const setup = (classDocs: { id: string; data: () => unknown }[]) => {
    const hook = renderHook(() => useGradebookSettings(true));
    act(() => {
      handlers.get('users/teacher-1/gradebook_settings')?.(
        snap([{ id: 'p1', data: () => ({ name: 'Mine' }) }])
      );
      handlers.get('users/teacher-1/gradebook_classes')?.(snap(classDocs));
    });
    return hook;
  };

  it('pins the resolved configuration on a class without a state doc', async () => {
    const { result } = setup([]);
    await act(async () => {
      await result.current.setCourseProficiency(['r1'], VALUE);
    });
    const body = batchSet.mock.calls[0][1] as Record<string, unknown>;
    expect(body.configRef).toEqual(result.current.configForClass('r1').ref);
    expect(body.proficiency).toMatchObject({ scale: 'district' });
    expect(batchSet.mock.calls[0][2]).toEqual({ merge: true });
    expect(batchCommit).toHaveBeenCalledOnce();
  });

  it('leaves the configuration alone on a class that already has a state doc', async () => {
    const { result } = setup([{ id: 'r1', data: () => ({ configRef: null }) }]);
    await act(async () => {
      await result.current.setCourseProficiency(['r1'], VALUE);
    });
    expect(batchSet.mock.calls[0][1]).not.toHaveProperty('configRef');
  });
});
