import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { WritingMonitor } from './WritingMonitor';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import type { WritingAssignmentSession } from '@/types';

const state = vi.hoisted((): { session: unknown } => ({ session: null }));

vi.mock('@/context/useAuth', () => ({ useAuth: () => ({ orgId: 'o1' }) }));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ rosters: [] }),
}));
vi.mock('@/hooks/useWritingMonitor', () => ({
  useWritingMonitor: () => ({
    session: state.session,
    responses: [],
    loading: false,
    missing: false,
    seenAt: {},
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    loading: false,
    byStudentUid: new Map(),
    targetRefKeyByStudentUid: new Map(),
  }),
}));
vi.mock('@/hooks/usePeriodAccess', () => ({
  EXTEND_MS: 1,
  usePeriodAccess: () => ({}),
}));
vi.mock('@/hooks/usePeriodRunner', () => ({ usePeriodRunner: () => vi.fn() }));
vi.mock('@/hooks/useWritingAssignmentSessions', () => ({
  updateWritingSession: vi.fn(),
}));
vi.mock('@/hooks/useServerNow', () => ({ useServerNow: () => 0 }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn() }));
vi.mock('@/config/firebase', () => ({ functions: {} }));

const session = (peerReview?: object): WritingAssignmentSession =>
  ({
    id: 's1',
    status: 'active',
    teacherUid: 't1',
    classIds: ['c1'],
    periodNames: ['P1'],
    title: 'Essay',
    peerReview,
  }) as unknown as WritingAssignmentSession;

const renderMonitor = (flag: boolean, s: WritingAssignmentSession) => {
  state.session = s;
  const auth = {
    user: { uid: 't1' },
    canAccessFeature: (id: string) => flag && id === 'writing-peer-review',
  } as unknown as AuthContextType;
  render(
    <AuthContext.Provider value={auth}>
      <WritingMonitor sessionId="s1" record={undefined} onBack={vi.fn()} />
    </AuthContext.Provider>
  );
};

describe('WritingMonitor peer review control', () => {
  it('hides the control without the flag when no review is running', () => {
    renderMonitor(false, session());
    expect(screen.queryByText(/peer review/i)).not.toBeInTheDocument();
  });

  it('keeps the control for a running review after the flag is lost', () => {
    renderMonitor(false, session({ access: 'comment', startedAt: 1 }));
    expect(screen.getByText(/peer review: comment only/i)).toBeInTheDocument();
  });

  it('shows the control with the flag', () => {
    renderMonitor(true, session());
    expect(screen.getByText('Peer review')).toBeInTheDocument();
  });
});
