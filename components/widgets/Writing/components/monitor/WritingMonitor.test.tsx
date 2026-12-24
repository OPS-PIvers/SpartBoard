import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { WritingMonitor, WritingMonitorView } from './WritingMonitor';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import type { WritingAssignmentSession, WritingResponse } from '@/types';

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

describe('WritingMonitor class', () => {
  it('opens on the class it was given', () => {
    state.session = {
      ...session(),
      classIds: ['c1', 'c2'],
      periodNames: ['P1', 'P2'],
    };
    render(
      <WritingMonitor
        sessionId="s1"
        record={undefined}
        onBack={vi.fn()}
        initialClass="c2"
      />
    );
    expect(screen.getByRole('combobox', { name: 'Class' })).toHaveValue('c2');
  });
});

describe('WritingMonitorView row actions', () => {
  const view = (
    over: Partial<WritingAssignmentSession>,
    status: string,
    canLetIn: boolean,
    onPause?: () => void
  ) => {
    const onRowAction = vi.fn();
    render(
      <WritingMonitorView
        session={{ ...session(), ...over }}
        fallbackClasses={{ classIds: ['c1'], periodNames: ['P1'] }}
        responses={
          [
            {
              studentUid: 'u1',
              classId: 'c1',
              status,
              draftCount: 1,
              saveCount: 1,
            },
          ] as unknown as WritingResponse[]
        }
        names={new Map([['u1', { givenName: 'Ava', familyName: 'Ng' }]])}
        rosterUids={['u1']}
        loading={false}
        missing={false}
        classId=""
        onClassChange={vi.fn()}
        onBack={vi.fn()}
        onRowAction={onRowAction}
        onPause={onPause}
        canLetIn={canLetIn}
      />
    );
    return onRowAction;
  };

  it('offers Unsubmit on submitted writing', () => {
    const onRowAction = view({}, 'turned-in', false);
    fireEvent.click(screen.getByRole('button', { name: /Submitted/ }));
    fireEvent.click(screen.getByRole('button', { name: /Actions for/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Unsubmit/ }));
    expect(onRowAction).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'u1' }),
      'unsubmit'
    );
  });

  it('offers Let in now to a writer whose class is paused', () => {
    const onRowAction = view(
      {
        periodAccess: {
          c1: {
            state: 'paused',
            openAt: null,
            closeAt: null,
            bellPeriodId: null,
            verified: false,
            label: 'P1',
          },
        },
      },
      'draft',
      true
    );
    fireEvent.click(screen.getByRole('button', { name: /In progress/ }));
    expect(screen.getByText('Class paused')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Actions for/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Let in now/ }));
    expect(onRowAction).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'u1' }),
      'let-in'
    );
  });

  it('keeps a menu with no action for a writer whose class is open', () => {
    view({}, 'draft', true);
    fireEvent.click(screen.getByRole('button', { name: /In progress/ }));
    fireEvent.click(screen.getByRole('button', { name: /Actions for/ }));
    expect(
      screen.getByRole('menuitem', { name: /No actions right now/ })
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows Resume instead of Let in now when the row can pause', () => {
    const onPause = vi.fn();
    view(
      {
        periodAccess: {
          c1: {
            state: 'paused',
            openAt: null,
            closeAt: null,
            bellPeriodId: null,
            verified: false,
            label: 'P1',
          },
        },
      },
      'draft',
      true,
      onPause
    );
    fireEvent.click(screen.getByRole('button', { name: /In progress/ }));
    fireEvent.click(screen.getByRole('button', { name: /Actions for/ }));
    expect(screen.queryByRole('menuitem', { name: /Let in now/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume Ava Ng' }));
    expect(onPause).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'u1' }),
      false
    );
  });
});

describe('WritingMonitorView support note', () => {
  it('shows a menu on every row and the note only on the marked one', () => {
    const onRowAction = vi.fn();
    render(
      <WritingMonitorView
        session={session()}
        fallbackClasses={{ classIds: ['c1'], periodNames: ['P1'] }}
        responses={
          [
            {
              studentUid: 'u1',
              classId: 'c1',
              status: 'draft',
              draftCount: 1,
              saveCount: 1,
              supportAction: {
                action: 'reopen',
                at: 1_700_000_000_000,
              },
            },
            {
              studentUid: 'u2',
              classId: 'c1',
              status: 'draft',
              draftCount: 1,
              saveCount: 1,
            },
          ] as unknown as WritingResponse[]
        }
        names={
          new Map([
            ['u1', { givenName: 'Ava', familyName: 'Ng' }],
            ['u2', { givenName: 'Bo', familyName: 'Li' }],
          ])
        }
        rosterUids={['u1', 'u2']}
        supportActors={{ u1: { at: 1_700_000_000_000, name: 'Kim Lee' } }}
        loading={false}
        missing={false}
        classId=""
        onClassChange={vi.fn()}
        onBack={vi.fn()}
        onRowAction={onRowAction}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /In progress/ }));
    const triggers = screen.getAllByRole('button', { name: /Actions for/ });
    expect(triggers).toHaveLength(2);
    const attrs = (el: HTMLElement) =>
      Object.fromEntries(
        Array.from(el.attributes)
          .filter((a) => a.name !== 'aria-label' && a.name !== 'title')
          .map((a) => [a.name, a.value])
      );
    const marked = screen.getByRole('button', { name: 'Actions for Ava Ng' });
    const plain = screen.getByRole('button', { name: 'Actions for Bo Li' });
    const clean = (o: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(o).filter(([k]) => !k.startsWith('data-tour'))
      );
    expect(clean(attrs(marked))).toEqual(clean(attrs(plain)));
    fireEvent.click(marked);
    expect(screen.getByText(/Reopened by Kim Lee/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('menuitem', { name: /No actions right now/ })
    );
    expect(onRowAction).not.toHaveBeenCalled();
  });
});
