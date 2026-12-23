import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import { AssignmentArchiveCard } from './AssignmentArchiveCard';
import {
  skippedRefs,
  skippedRosters,
} from './__fixtures__/excludedStudentCount';

const renderCard = (
  assignment: Record<string, unknown>,
  { enabled = true } = {}
) =>
  render(
    <AuthContext.Provider
      value={
        {
          canAccessFeature: vi.fn(() => enabled),
        } as unknown as AuthContextType
      }
    >
      <DashboardContext.Provider
        value={{ rosters: skippedRosters } as unknown as DashboardContextValue}
      >
        <AssignmentArchiveCard
          assignment={assignment}
          mode="active"
          status={{ label: 'Live', tone: 'success' }}
          title="Unit quiz"
        />
      </DashboardContext.Provider>
    </AuthContext.Provider>
  );

const count = () => screen.queryByTestId('excluded-student-count');
const { ada, ben, cy, dee } = skippedRefs;

describe('ExcludedStudentCount on assignment cards', () => {
  it('counts each skipped student once', () => {
    renderCard({ rosterIds: ['p3'], excludedTargets: [ada, ben, ada] });
    expect(count()).toHaveTextContent('2 students skipped');
  });

  it('leaves out students from a class removed from the assignment', () => {
    renderCard({ rosterIds: ['p3'], excludedTargets: [ada, cy] });
    expect(count()).toHaveTextContent('1 student skipped');
  });

  it('leaves out students who left the roster', () => {
    renderCard({
      rosterIds: ['p3'],
      excludedTargets: [{ kind: 'classlink', sourcedId: 'gone' }],
    });
    expect(count()).toBeNull();
  });

  it('counts a student without a ClassLink id', () => {
    renderCard({ rosterIds: ['mock'], excludedTargets: [dee] });
    expect(count()).toHaveTextContent('1 student skipped');
  });

  it('shows nothing when no student was skipped', () => {
    renderCard({ rosterIds: ['p3'], excludedTargets: [] });
    expect(count()).toBeNull();
  });

  it('shows nothing without the preview flag', () => {
    renderCard(
      { rosterIds: ['p3'], excludedTargets: [ada] },
      { enabled: false }
    );
    expect(count()).toBeNull();
  });
});
