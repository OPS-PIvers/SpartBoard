import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FlashcardAssignment, FlashcardSession } from '@/types';
import { qualifyClassId } from '@/functions/src/shared/districtClassId';

const state = vi.hoisted(
  (): {
    session: unknown;
    results: object[];
    orgId: string | null;
    rosters: object[];
  } => ({ session: null, results: [], orgId: null, rosters: [] })
);

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    orgId: state.orgId,
    user: { uid: 'teacher-1' },
    isExternalUser: false,
    ensureGoogleScope: vi.fn(),
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ rosters: state.rosters, addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/useFlashcardResults', () => ({
  useFlashcardResults: () => ({
    session: state.session,
    results: state.results,
    loading: false,
    error: null,
    resetStudent: vi.fn(),
    resolveFlag: vi.fn(),
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    targetRefKeyByStudentUid: new Map(),
  }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useMinuteClock', () => ({ useMinuteClock: () => 0 }));
vi.mock('@/hooks/useViewAsOutward', () => ({
  useViewAsOutward: () => ({ active: false, locked: false, confirm: vi.fn() }),
  VIEW_AS_WRITES: { exportSheets: [] },
}));

import { FlashcardResultsView } from './FlashcardResultsView';

const assignment = {
  id: 'a1',
  sessionId: 'a1',
  setId: 'set-1',
  setTitle: 'Spanish',
  teacherUid: 'teacher-1',
  kind: 'check',
  status: 'ended',
  createdAt: 1,
  updatedAt: 0,
} as FlashcardAssignment;

const session = (over: Partial<FlashcardSession> = {}) =>
  ({
    id: 'a1',
    teacherUid: 'teacher-1',
    setId: 'set-1',
    title: 'Spanish',
    kind: 'check',
    checkMode: 'write',
    termLanguage: 'es-ES',
    definitionLanguage: 'en-US',
    cards: [],
    classIds: [],
    status: 'ended',
    createdAt: 1,
    ...over,
  }) as FlashcardSession;

const show = (screenName?: 'monitor' | 'results') =>
  render(
    <FlashcardResultsView
      assignment={assignment}
      onBack={vi.fn()}
      screen={screenName}
    />
  );

describe('FlashcardResultsView screens', () => {
  beforeEach(() => {
    state.session = session();
    state.results = [];
    state.orgId = null;
    state.rosters = [];
  });

  it('opens the Results screen for a Check', () => {
    show('results');
    expect(screen.getByText('No data available yet')).toBeInTheDocument();
    expect(screen.getByText('Results')).toBeInTheDocument();
  });

  it('keeps the monitor for Monitor and study assignments', () => {
    const { unmount } = show('monitor');
    expect(
      screen.getByRole('button', { name: /Card results/ })
    ).toBeInTheDocument();
    unmount();
    state.session = session({ kind: 'study' });
    show('results');
    expect(screen.queryByText('No data available yet')).toBeNull();
  });

  it('opens Students on the class of the row Monitor was selected on', () => {
    state.session = session({ classIds: ['c1', 'c2'] });
    state.results = ['c1', 'c2'].map((classId, i) => ({
      studentUid: `u${i}`,
      classId,
      submittedAt: 1,
      score: 1,
      total: 1,
    }));
    render(
      <FlashcardResultsView
        assignment={assignment}
        onBack={vi.fn()}
        screen="monitor"
        initialClass="c2"
      />
    );
    expect(screen.getByLabelText('Class')).toHaveValue('c2');
  });

  it.each(['orono', 'lakeview'])('names each class in %s', (orgId) => {
    const ids = ['c1', 'c2'].map((id) => qualifyClassId(orgId, id));
    state.orgId = orgId;
    state.rosters = [
      { id: 'r1', name: 'Period 1', classlinkClassId: 'c1' },
      { id: 'r2', name: 'Period 2', testClassId: 'c2' },
    ];
    state.session = session({ classIds: ids });
    state.results = ids.map((classId, i) => ({
      studentUid: `u${i}`,
      classId,
      submittedAt: 1,
      score: 1,
      total: 1,
    }));
    show('results');
    expect(
      screen.getByRole('option', { name: /^Period 1/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: /^Period 2/ })
    ).toBeInTheDocument();
  });

  it('opens Results on the class picked on the row and keeps it after a look at Students', () => {
    state.session = session({ classIds: ['c1', 'c2'] });
    state.results = ['c1', 'c2'].map((classId, i) => ({
      studentUid: `u${i}`,
      classId,
      submittedAt: 1,
      score: 1,
      total: 1,
    }));
    const view = (screenName: 'monitor' | 'results') => (
      <FlashcardResultsView
        assignment={assignment}
        onBack={vi.fn()}
        screen={screenName}
        initialClass="c2"
      />
    );
    const { rerender } = render(view('results'));
    expect(screen.getByLabelText('Class')).toHaveValue('c2');
    rerender(view('monitor'));
    expect(screen.getByLabelText('Class')).toHaveValue('');
    rerender(view('results'));
    expect(screen.getByLabelText('Class')).toHaveValue('c2');
  });
});
