import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WritingResults } from './WritingResults';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    orgId: null,
    canAccessFeature: () => false,
    ensureGoogleScope: vi.fn(),
    isExternalUser: false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    loading: false,
    byStudentUid: new Map([
      ['u1', { givenName: 'Ava', familyName: 'Adams' }],
      ['u2', { givenName: 'Bo', familyName: 'Brooks' }],
      ['u3', { givenName: 'Cy', familyName: 'Chen' }],
    ]),
    classIdByStudentUid: new Map([
      ['u1', 'c1'],
      ['u2', 'c2'],
      ['u3', 'c2'],
    ]),
  }),
}));
vi.mock('./WritingGrader', () => ({
  WritingGrader: (p: { initialUid: string }) => <p>Grading {p.initialUid}</p>,
}));
vi.mock('@/hooks/useWritingResults', async (original) => ({
  ...(await original<object>()),
  useWritingAllDrafts: () => ({ loading: false, byStudent: new Map() }),
  useWritingRecord: () => undefined,
  useWritingResults: () => ({
    loading: false,
    error: false,
    session: {
      id: 's1',
      title: 'Essay',
      status: 'ended',
      classIds: ['c1', 'c2'],
      periodNames: ['Period 1', 'Period 2'],
      grading: { mode: 'points', points: 10 },
    },
    responses: [
      { studentUid: 'u1', classId: 'c1', status: 'turned-in' },
      {
        studentUid: 'u2',
        classId: 'c2',
        status: 'turned-in',
        draftCount: 1,
        latestDraftId: 'd1',
      },
    ],
  }),
}));

describe('WritingResults class', () => {
  it('opens on the class picked on the row, counting students who never started', () => {
    const onClassChange = vi.fn();
    render(
      <WritingResults
        sessionId="s1"
        onBack={vi.fn()}
        initialClass="c2"
        onClassChange={onClassChange}
      />
    );
    expect(screen.getByLabelText('Class')).toHaveValue('c2');
    expect(screen.getByText('1 of 2 submitted · 0 returned')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Class'), { target: { value: '' } });
    expect(onClassChange).toHaveBeenCalledWith(null);
    expect(screen.getByText('2 of 3 submitted · 0 returned')).toBeVisible();
  });

  it('opens the grader at the student sent from the Gradebook', () => {
    render(
      <WritingResults sessionId="s1" onBack={vi.fn()} gradeStudentUid="u2" />
    );
    expect(screen.getByText('Grading u2')).toBeVisible();
  });

  it('stays on Results when that student has nothing to grade', () => {
    render(
      <WritingResults sessionId="s1" onBack={vi.fn()} gradeStudentUid="u3" />
    );
    expect(screen.queryByText(/^Grading/)).toBeNull();
  });
});
