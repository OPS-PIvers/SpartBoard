import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { AssignmentArchiveCard } from './AssignmentArchiveCard';

const ref = (id: string) => ({ kind: 'classlink' as const, sourcedId: id });

const renderCard = (excluded: string[], enabled: boolean) =>
  render(
    <AuthContext.Provider
      value={
        {
          canAccessFeature: vi.fn(() => enabled),
        } as unknown as AuthContextType
      }
    >
      <AssignmentArchiveCard
        assignment={{ excludedTargets: excluded.map(ref) }}
        mode="active"
        status={{ label: 'Live', tone: 'success' }}
        title="Unit quiz"
      />
    </AuthContext.Provider>
  );

describe('ExcludedStudentCount on assignment cards', () => {
  it('counts each skipped student once', () => {
    renderCard(['a', 'b', 'a'], true);
    expect(screen.getByText('2 students skipped')).toBeInTheDocument();
  });

  it('uses the singular for one student', () => {
    renderCard(['a'], true);
    expect(screen.getByText('1 student skipped')).toBeInTheDocument();
  });

  it('shows nothing when no student was skipped', () => {
    renderCard([], true);
    expect(screen.queryByTestId('excluded-student-count')).toBeNull();
  });

  it('shows nothing without the preview flag', () => {
    renderCard(['a'], false);
    expect(screen.queryByTestId('excluded-student-count')).toBeNull();
  });
});
