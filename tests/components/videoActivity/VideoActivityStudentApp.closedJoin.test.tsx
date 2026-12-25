import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const { mockAuth, mockJoinSession, mockLookupSession, mockUsePointer } =
  vi.hoisted(() => ({
    mockAuth: {
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: {
        uid: 'sso-uid',
        isAnonymous: false,
        getIdTokenResult: () =>
          Promise.resolve({ claims: { studentRole: true, classIds: [] } }),
      },
    },
    mockJoinSession: vi.fn(),
    mockLookupSession: vi.fn(),
    mockUsePointer: vi.fn(),
  }));

vi.mock('@/config/firebase', () => ({
  isConfigured: false,
  isAuthBypass: false,
  app: {},
  db: {},
  auth: mockAuth,
  storage: {},
  functions: {},
  GOOGLE_OAUTH_SCOPES: [] as string[],
  googleProvider: {},
}));

vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn().mockResolvedValue({ user: { uid: 'anon' } }),
  onAuthStateChanged: vi.fn(() => () => undefined),
}));

vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  serverTimestamp: vi.fn(),
}));

vi.mock('@/hooks/useVideoActivitySession', () => ({
  useVideoActivitySessionStudent: () => {
    const [joinStatus, setJoinStatus] = useState('idle');
    const [error, setError] = useState<string | null>(null);
    const [join] = useState(() => () => {
      mockJoinSession();
      setJoinStatus('loading');
      setError(null);
      return Promise.resolve().then(() => {
        setJoinStatus('error');
        setError('This activity has been closed by your teacher.');
      });
    });
    return {
      session: null,
      myResponse: null,
      joinStatus,
      error,
      lookupSession: mockLookupSession,
      joinSession: join,
      submitAnswer: vi.fn(),
      completeActivity: vi.fn(),
      reportTabSwitch: vi.fn(),
    };
  },
}));

vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: mockUsePointer,
}));

import { VideoActivityStudentApp } from '@/components/videoActivity/VideoActivityStudentApp';

describe('VideoActivityStudentApp — closed activity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLookupSession.mockResolvedValue({ periodNames: [], classIds: [] });
    mockUsePointer.mockReturnValue(null);
    window.history.replaceState({}, '', '/activity/session-1');
  });

  it('tries to join once and then stays on the closed message', async () => {
    render(<VideoActivityStudentApp />);
    expect(await screen.findByText(/closed by your teacher/i)).toBeVisible();
    await act(() => new Promise((r) => setTimeout(r, 60)));
    expect(mockJoinSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/closed by your teacher/i)).toBeVisible();
  });
});
