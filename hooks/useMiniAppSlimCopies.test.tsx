import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/context/useAuth';
import { useMiniAppSlimCopies } from './useMiniAppSlimCopies';
import type { MiniAppItem } from '@/types';
import { appToRun, slimMiniAppCopy } from '@/utils/miniAppSlimCopy';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...path: string[]) => ({ path: path.join('/') })),
  onSnapshot: vi.fn(),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/context/useAuth', () => ({ useAuth: vi.fn() }));

const allow = (allowed: boolean) =>
  vi.mocked(useAuth).mockReturnValue({
    canAccessFeature: () => allowed,
  } as unknown as ReturnType<typeof useAuth>);

const serve = (data: unknown) =>
  vi.mocked(onSnapshot).mockImplementation(((
    _ref: unknown,
    next: (snap: unknown) => void
  ) => {
    next({ exists: () => data !== undefined, data: () => data });
    return () => undefined;
  }) as unknown as typeof onSnapshot);

describe('useMiniAppSlimCopies', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stays off and reads nothing without the feature gate', () => {
    allow(false);
    const { result } = renderHook(() => useMiniAppSlimCopies());
    expect(result.current).toBe(false);
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('is off when the switch is off or missing', () => {
    allow(true);
    serve({ enabled: false });
    expect(renderHook(() => useMiniAppSlimCopies()).result.current).toBe(false);
    serve(undefined);
    expect(renderHook(() => useMiniAppSlimCopies()).result.current).toBe(false);
  });

  it('is off when the switch cannot be read', () => {
    allow(true);
    vi.mocked(onSnapshot).mockImplementation(((
      _ref: unknown,
      _next: unknown,
      fail: () => void
    ) => {
      fail();
      return () => undefined;
    }) as unknown as typeof onSnapshot);
    expect(renderHook(() => useMiniAppSlimCopies()).result.current).toBe(false);
  });

  it('is on when the gate and the switch are on', () => {
    allow(true);
    serve({ enabled: true });
    expect(renderHook(() => useMiniAppSlimCopies()).result.current).toBe(true);
  });
});

describe('slimMiniAppCopy', () => {
  it('keeps only id, title and date', () => {
    expect(
      slimMiniAppCopy(
        {
          id: 'a',
          title: 'T',
          html: '<p>x</p>',
          htmlFile: { driveFileId: 'd', bytes: 3 },
          createdAt: 7,
          order: 2,
          collectsResults: true,
        },
        undefined
      )
    ).toEqual({
      id: 'a',
      title: 'T',
      html: '',
      createdAt: 7,
      collectsResults: true,
    });
  });

  it('keeps the results fields an assignment needs', () => {
    const submitCheck = { len: 9, submits: true };
    const manifest = { questions: [] } as unknown as MiniAppItem['manifest'];
    expect(
      slimMiniAppCopy(
        {
          id: 'a',
          title: 'T',
          html: '<p>x</p>',
          createdAt: 7,
          collectsResults: true,
          manifest,
          submitCheck,
        },
        undefined
      )
    ).toEqual({
      id: 'a',
      title: 'T',
      html: '',
      createdAt: 7,
      collectsResults: true,
      manifest,
      submitCheck,
    });
  });
});

describe('appToRun', () => {
  const app: MiniAppItem = {
    id: 'a',
    title: 'T',
    html: '<p>x</p>',
    createdAt: 7,
    collectsResults: true,
  };
  const base = {
    app,
    slimCopiesOn: true,
    inShare: false,
    linkedShareId: undefined,
    ownLibrary: [app],
    ownerUid: 'u1',
  };

  it('writes a slim copy for an app in the teacher library', () => {
    expect(appToRun(base)).toEqual(slimMiniAppCopy(app, 'u1'));
    expect(appToRun(base).libraryOwnerUid).toBe('u1');
    expect(appToRun(base).html).toBe('');
  });

  it('keeps the results fields so assigning still collects results', () => {
    expect(appToRun(base).collectsResults).toBe(true);
  });

  it.each([
    ['the switch is off', { slimCopiesOn: false }],
    ['a substitute share', { inShare: true }],
    ['a linked share board', { linkedShareId: 'sh' }],
    ['a global-library app', { ownLibrary: [] }],
  ])('keeps inline html for %s', (_label, change) => {
    expect(appToRun({ ...base, ...change })).toBe(app);
  });
});
