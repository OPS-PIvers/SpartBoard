import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { onSnapshot } from 'firebase/firestore';
import { usePreviousQuizLibrary } from '@/hooks/usePreviousQuizLibrary';
import { ROLLOUT_SWITCHES } from '@/config/rolloutSwitches';
import {
  PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC,
  normalizePreviousQuizLibrarySettings,
} from '@/config/previousQuizLibrary';

const auth = vi.hoisted((): { user: { uid: string } | null } => ({
  user: { uid: 't1' },
}));
vi.mock('@/context/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  onSnapshot: vi.fn(),
}));

type Next = (snap: { exists: () => boolean; data: () => unknown }) => void;
const listen = () => {
  const [path, next, fail] = vi.mocked(onSnapshot).mock.calls[0] as unknown as [
    string,
    Next,
    () => void,
  ];
  return { path, next, fail };
};
const snap = (data?: unknown) => ({
  exists: () => data !== undefined,
  data: () => data,
});

describe('usePreviousQuizLibrary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.user = { uid: 't1' };
    vi.mocked(onSnapshot).mockReturnValue(vi.fn());
  });

  it('is off until the switch is literally on, and off again after an error', () => {
    const { result } = renderHook(() => usePreviousQuizLibrary());
    const { path, next, fail } = listen();
    expect(path).toBe('admin_settings/previous_quiz_library');
    expect(result.current).toBe(false);
    act(() => next(snap()));
    expect(result.current).toBe(false);
    act(() => next(snap({ enabled: 'true' })));
    expect(result.current).toBe(false);
    act(() => next(snap({ enabled: true })));
    expect(result.current).toBe(true);
    act(() => fail());
    expect(result.current).toBe(false);
  });

  it('does not listen before sign-in', () => {
    auth.user = null;
    renderHook(() => usePreviousQuizLibrary());
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('has a row with the other rollout switches, off by default', () => {
    const sw = ROLLOUT_SWITCHES.find(
      (s) => s.docId === PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC
    );
    expect(sw?.normalize(undefined).enabled).toBe(false);
    expect(normalizePreviousQuizLibrarySettings(null).enabled).toBe(false);
  });
});
