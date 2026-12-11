import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import {
  mergeBetaEdits,
  useGlobalPermissionsEditor,
} from './useGlobalPermissionsEditor';

const setDocMock = vi.hoisted(() => vi.fn());
const addToast = vi.hoisted(() => vi.fn());

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  doc: vi.fn(() => ({})),
  getDocs: vi.fn(() => Promise.resolve({ forEach: () => undefined })),
  serverTimestamp: vi.fn(),
  setDoc: setDocMock,
  // The save writes inside a transaction; route its write through setDocMock.
  runTransaction: async (
    _db: unknown,
    fn: (tx: {
      get: () => Promise<{ exists: () => boolean }>;
      set: (ref: unknown, data: unknown) => void;
    }) => Promise<unknown>
  ) => {
    let write: unknown;
    const result = await fn({
      get: () => Promise.resolve({ exists: () => false }),
      set: (ref, data) => {
        write = setDocMock(ref, data);
      },
    });
    await write;
    return result;
  },
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'admin@test.com' } }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));

describe('useGlobalPermissionsEditor', () => {
  it('keeps an edit made while a save is in flight, still unsaved', async () => {
    let finish: () => void = () => undefined;
    setDocMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let saved: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saved = result.current.savePermission('smart-poll', undefined, '');
    });
    act(() => {
      result.current.updatePermission('smart-poll', { enabled: false });
    });
    await act(async () => {
      finish();
      await saved;
    });

    expect(result.current.getPermission('smart-poll').enabled).toBe(false);
    expect(result.current.unsavedChanges.has('smart-poll')).toBe(true);
  });

  it('clears the unsaved flag when no edit happens during the save', async () => {
    setDocMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      result.current.updatePermission('smart-poll', { enabled: false });
    });
    expect(result.current.unsavedChanges.has('smart-poll')).toBe(true);
    await act(async () => {
      await result.current.savePermission('smart-poll', undefined, '');
    });

    expect(result.current.unsavedChanges.has('smart-poll')).toBe(false);
  });

  it('keeps saved extra fields in state when an edit lands mid-save', async () => {
    let finish: () => void = () => undefined;
    setDocMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let saved: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saved = result.current.savePermission(
        'smart-poll',
        { graduated: true },
        ''
      );
    });
    act(() => {
      result.current.updatePermission('smart-poll', { enabled: false });
    });
    await act(async () => {
      finish();
      await saved;
    });

    const current = result.current.getPermission('smart-poll');
    expect(current.graduated).toBe(true);
    expect(current.enabled).toBe(false);
  });

  it('saves an edit made in the same tick as the save', async () => {
    setDocMock.mockReset();
    setDocMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      result.current.updatePermission('smart-poll', { enabled: false });
      await result.current.savePermission('smart-poll', undefined, '');
    });

    expect(setDocMock).toHaveBeenCalledTimes(1);
    const written = setDocMock.mock.calls[0][1] as { enabled: boolean };
    expect(written.enabled).toBe(false);
  });

  it('stays saving until the last overlapping save of a feature settles', async () => {
    const finishers: Array<() => void> = [];
    setDocMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishers.push(resolve);
        })
    );
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let first: Promise<boolean> = Promise.resolve(false);
    let second: Promise<boolean> = Promise.resolve(false);
    act(() => {
      first = result.current.savePermission('smart-poll', undefined, '');
    });
    act(() => {
      second = result.current.savePermission('smart-poll', undefined, '');
    });
    await waitFor(() => expect(finishers).toHaveLength(2));
    await act(async () => {
      finishers[0]();
      await first;
    });
    expect(result.current.saving.has('smart-poll')).toBe(true);
    await act(async () => {
      finishers[1]();
      await second;
    });
    expect(result.current.saving.has('smart-poll')).toBe(false);
  });
});

describe('useGlobalPermissionsEditor opt-in', () => {
  it('closes opt-in when the row leaves the Beta level', async () => {
    setDocMock.mockReset();
    setDocMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.updatePermission('smart-poll', {
        accessLevel: 'admin',
        userOptIn: true,
      });
    });
    await act(async () => {
      await result.current.savePermission('smart-poll', undefined, '');
    });
    expect(setDocMock.mock.calls[0][1]).toMatchObject({ userOptIn: false });
  });

  it('clears the rollout percent when the row leaves Public', async () => {
    setDocMock.mockReset();
    setDocMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.updatePermission('smart-poll', {
        accessLevel: 'beta',
        rolloutPercent: 10,
      });
    });
    await act(async () => {
      await result.current.savePermission('smart-poll', undefined, '');
    });
    expect(setDocMock.mock.calls[0][1]).not.toHaveProperty('rolloutPercent');
  });

  it('keeps the rollout percent at Public', async () => {
    setDocMock.mockReset();
    setDocMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.updatePermission('smart-poll', {
        accessLevel: 'public',
        rolloutPercent: 10,
      });
    });
    await act(async () => {
      await result.current.savePermission('smart-poll', undefined, '');
    });
    expect(setDocMock.mock.calls[0][1]).toMatchObject({ rolloutPercent: 10 });
  });

  it('saves the exclude list lower-cased, trimmed and de-duplicated', async () => {
    setDocMock.mockReset();
    setDocMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.updatePermission('substitute-sharing', {
        excludedUsers: [
          ' Sub@Orono.k12.mn.us',
          'sub@orono.k12.mn.us',
          'a@b.org',
        ],
      });
    });
    await act(async () => {
      await result.current.savePermission('substitute-sharing', undefined, '');
    });
    expect(setDocMock.mock.calls[0][1]).toMatchObject({
      excludedUsers: ['sub@orono.k12.mn.us', 'a@b.org'],
    });
    expect(
      result.current.permissions.get('substitute-sharing')?.excludedUsers
    ).toEqual(['sub@orono.k12.mn.us', 'a@b.org']);
  });
});

describe('useGlobalPermissionsEditor read source', () => {
  it('reads the public mirror when the caller is not in /admins', async () => {
    const fs = await import('firebase/firestore');
    vi.mocked(fs.collection).mockClear();
    const { result } = renderHook(() => useGlobalPermissionsEditor());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fs.collection).toHaveBeenCalledWith(
      expect.anything(),
      'global_permissions_public'
    );
  });
});

describe('mergeBetaEdits', () => {
  it('keeps teachers who joined after the page loaded', () => {
    expect(
      mergeBetaEdits(['a@x.org', 'new@x.org'], ['a@x.org'], ['a@x.org'])
    ).toEqual(['a@x.org', 'new@x.org']);
  });
  it('applies the admin adds and removes', () => {
    expect(
      mergeBetaEdits(
        ['a@x.org', 'b@x.org', 'new@x.org'],
        ['a@x.org', 'b@x.org'],
        ['b@x.org', 'c@x.org']
      )
    ).toEqual(['b@x.org', 'new@x.org', 'c@x.org']);
  });
  it('drops a teacher who left, even if the page still lists them', () => {
    expect(mergeBetaEdits([], ['gone@x.org'], ['gone@x.org'])).toEqual([]);
  });
  it('matches emails in any case', () => {
    expect(mergeBetaEdits(['A@x.org'], ['a@x.org'], [])).toEqual([]);
  });
});
