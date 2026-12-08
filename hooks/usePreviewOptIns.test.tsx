import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { GlobalFeaturePermission } from '@/types';

const { callMock, server } = vi.hoisted(() => ({
  callMock: vi.fn(),
  server: { refuse: false },
}));
vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_f: unknown, name: string) => (data: unknown) => {
    callMock(name, data);
    return server.refuse
      ? Promise.reject(new Error('refused'))
      : Promise.resolve({ data: {} });
  },
}));

import { AuthContext } from '@/context/AuthContextValue';
import { usePreviewOptIns } from './usePreviewOptIns';

const ME = 'me@x.org';
const perm = (
  extra: Partial<GlobalFeaturePermission> = {}
): GlobalFeaturePermission => ({
  featureId: 'scoreboard-custom-points',
  accessLevel: 'beta',
  enabled: true,
  betaUsers: [],
  userOptIn: true,
  ...extra,
});

const wrap = (globalPermissions: GlobalFeaturePermission[], extra = {}) => {
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <AuthContext.Provider
      value={
        {
          user: { email: ME },
          isAdmin: false,
          globalPermissions,
          selectedBuildings: ['schumann'],
          userTier: 'internal',
          ...extra,
        } as never
      }
    >
      {children}
    </AuthContext.Provider>
  );
  return Wrapper;
};

const ids = (perms: GlobalFeaturePermission[], widget?: string, extra = {}) =>
  renderHook(() => usePreviewOptIns(widget), {
    wrapper: wrap(perms, extra),
  }).result.current.items.map((i) => i.featureId);

describe('usePreviewOptIns', () => {
  beforeEach(() => {
    callMock.mockReset();
    server.refuse = false;
  });

  it('lists only previews an admin opened to opt in at the Beta level', () => {
    expect(ids([perm()])).toEqual(['scoreboard-custom-points']);
    expect(ids([perm({ userOptIn: false })])).toEqual([]);
    expect(ids([perm({ accessLevel: 'admin' })])).toEqual([]);
    expect(ids([perm({ accessLevel: 'public' })])).toEqual([]);
    expect(ids([perm({ enabled: false })])).toEqual([]);
    expect(ids([perm({ graduated: true })])).toEqual([]);
  });

  it('hides a preview from an excluded teacher', () => {
    expect(ids([perm({ excludedUsers: ['ME@x.org'] })])).toEqual([]);
  });

  it('hides a preview restricted to other buildings, admins included', () => {
    const p = perm({ buildings: ['orono-high-school'] });
    expect(ids([p])).toEqual([]);
    expect(ids([p], undefined, { isAdmin: true })).toEqual([]);
    expect(ids([perm({ buildings: ['schumann'] })])).toEqual([
      'scoreboard-custom-points',
    ]);
  });

  it('narrows to one widget', () => {
    const weather = perm({ featureId: 'weather-details' });
    expect(ids([perm(), weather], 'weather')).toEqual(['weather-details']);
    expect(ids([perm(), weather], 'clock')).toEqual([]);
  });

  it('shows a preview in every widget it affects', () => {
    const assigned = perm({ featureId: 'assigned-tab' });
    for (const w of ['quiz', 'video-activity', 'writing', 'flashcards']) {
      expect(ids([assigned], w)).toEqual(['assigned-tab']);
    }
    expect(ids([assigned], 'clock')).toEqual([]);
  });

  it('is empty outside AuthProvider', () => {
    expect(renderHook(() => usePreviewOptIns()).result.current.items).toEqual(
      []
    );
  });

  it('shows the switch on at once and calls the server', async () => {
    const { result } = renderHook(() => usePreviewOptIns(), {
      wrapper: wrap([perm()]),
    });
    expect(result.current.items[0].joined).toBe(false);
    await act(() =>
      result.current.setOptIn('scoreboard-custom-points', true, false)
    );
    expect(callMock).toHaveBeenCalledWith('setPreviewOptInV1', {
      featureId: 'scoreboard-custom-points',
      optIn: true,
    });
    expect(result.current.items[0].joined).toBe(true);
  });

  it('flips back and flags the row when the server refuses', async () => {
    server.refuse = true;
    const { result } = renderHook(() => usePreviewOptIns(), {
      wrapper: wrap([perm()]),
    });
    await act(() =>
      result.current.setOptIn('scoreboard-custom-points', true, false)
    );
    await waitFor(() => expect(result.current.items[0].failed).toBe(true));
    expect(result.current.items[0].joined).toBe(false);
  });

  it('reads joined from the Beta list', () => {
    const { result } = renderHook(() => usePreviewOptIns(), {
      wrapper: wrap([perm({ betaUsers: ['Me@X.org'] })]),
    });
    expect(result.current.items[0].joined).toBe(true);
  });

  describe('Assigned tab and Assignment page are one choice', () => {
    const tab = (extra: Partial<GlobalFeaturePermission> = {}) =>
      perm({ featureId: 'assigned-tab', ...extra });
    const page = (extra: Partial<GlobalFeaturePermission> = {}) =>
      perm({ featureId: 'assignment-page', ...extra });
    const joined = (items: { featureId: string; joined: boolean }[]) =>
      Object.fromEntries(items.map((i) => [i.featureId, i.joined]));

    it('shows only the Assignment page on when both Beta lists hold me', () => {
      const { result } = renderHook(() => usePreviewOptIns(), {
        wrapper: wrap([tab({ betaUsers: [ME] }), page({ betaUsers: [ME] })]),
      });
      expect(joined(result.current.items)).toEqual({
        'assigned-tab': false,
        'assignment-page': true,
      });
    });

    it('turning one on leaves the other', async () => {
      const { result } = renderHook(() => usePreviewOptIns(), {
        wrapper: wrap([tab({ betaUsers: [ME] }), page()]),
      });
      await act(() => result.current.setOptIn('assignment-page', true, false));
      expect(callMock).toHaveBeenCalledWith('setPreviewOptInV1', {
        featureId: 'assignment-page',
        optIn: true,
      });
      expect(callMock).toHaveBeenCalledWith('setPreviewOptInV1', {
        featureId: 'assigned-tab',
        optIn: false,
      });
      expect(joined(result.current.items)).toEqual({
        'assigned-tab': false,
        'assignment-page': true,
      });
    });

    it('turning the Assignment page off also leaves a hidden Assigned tab', async () => {
      const { result } = renderHook(() => usePreviewOptIns(), {
        wrapper: wrap([tab({ betaUsers: [ME] }), page({ betaUsers: [ME] })]),
      });
      await act(() => result.current.setOptIn('assignment-page', false, true));
      expect(callMock).toHaveBeenCalledWith('setPreviewOptInV1', {
        featureId: 'assigned-tab',
        optIn: false,
      });
      expect(joined(result.current.items)).toEqual({
        'assigned-tab': false,
        'assignment-page': false,
      });
    });

    it('leaves other previews alone', async () => {
      const { result } = renderHook(() => usePreviewOptIns(), {
        wrapper: wrap([perm({ betaUsers: [ME] }), page()]),
      });
      await act(() => result.current.setOptIn('assignment-page', true, false));
      expect(callMock).toHaveBeenCalledTimes(1);
    });
  });
});
