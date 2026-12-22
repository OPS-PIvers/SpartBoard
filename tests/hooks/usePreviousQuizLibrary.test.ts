import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { onSnapshot } from 'firebase/firestore';
import { usePreviousQuizLibrary } from '@/hooks/usePreviousQuizLibrary';
import { ROLLOUT_SWITCHES } from '@/config/rolloutSwitches';
import {
  PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC,
  normalizePreviousQuizLibrarySettings,
} from '@/config/previousQuizLibrary';
import {
  readPreviousQuizLibrary,
  rememberPreviousQuizLibrary,
} from '@/utils/previousQuizLibraryMemory';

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
    localStorage.clear();
    auth.user = { uid: 't1' };
    vi.mocked(onSnapshot).mockReturnValue(vi.fn());
  });

  it('opens the new library first and uses the switch from the next open', () => {
    const first = renderHook(() => usePreviousQuizLibrary());
    const { path, next } = listen();
    expect(path).toBe('admin_settings/previous_quiz_library');
    act(() => next(snap({ enabled: true })));
    expect(first.result.current).toBe(false);
    first.unmount();
    expect(renderHook(() => usePreviousQuizLibrary()).result.current).toBe(
      true
    );
  });

  it('forgets the switch once it is off, without swapping an open library', () => {
    rememberPreviousQuizLibrary('on');
    const { result } = renderHook(() => usePreviousQuizLibrary());
    act(() => listen().next(snap()));
    expect(result.current).toBe(true);
    expect(readPreviousQuizLibrary()).toBe('off');
  });

  it('waits for the switch after a crash, and opens the new library on an error', () => {
    rememberPreviousQuizLibrary('check');
    const waiting = renderHook(() => usePreviousQuizLibrary());
    expect(waiting.result.current).toBeNull();
    act(() => listen().next(snap({ enabled: true })));
    expect(waiting.result.current).toBe(true);
    waiting.unmount();
    vi.mocked(onSnapshot).mockClear();
    rememberPreviousQuizLibrary('check');
    const failing = renderHook(() => usePreviousQuizLibrary());
    act(() => listen().fail());
    expect(failing.result.current).toBe(false);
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
