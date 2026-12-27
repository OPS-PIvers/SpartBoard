import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { SAMPLE_ROSTERS } from './assignStepperTestRosters';
import {
  modificationClassGroups,
  modificationRows,
} from './ModificationsView.helpers';
import { ModificationGroupsStep } from './ModificationGroupsStep';
import {
  newModificationGroup,
  overrideForGroup,
  type ModificationGroup,
} from './modificationGroups';

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));
vi.mock('./SupportsEditor', () => ({ SupportsEditor: () => null }));
vi.mock('@/hooks/useQuizTranslationSettings', () => ({
  useQuizTranslationSettings: () => ({ languages: [] }),
}));

const rows = modificationRows({
  rosters: SAMPLE_ROSTERS,
  selectedRosterIds: ['c1'],
});
const classGroups = modificationClassGroups(SAMPLE_ROSTERS, ['c1'], rows);

const authWith = (...features: string[]) =>
  ({
    canAccessFeature: (id: string) => features.includes(id),
  }) as unknown as AuthContextType;

let latest: ModificationGroup[] = [];
const Host = () => {
  const [groups, setGroups] = useState([newModificationGroup()]);
  return (
    <ModificationGroupsStep
      groups={groups}
      onChange={(next) => {
        latest = next;
        setGroups(next);
      }}
      rows={rows}
      classGroups={classGroups}
      unresolvableCount={0}
      quizContext={{ questions: [], rubrics: [] }}
      overridesByKey={{}}
    />
  );
};

describe('ModificationGroupsStep class groups', () => {
  it('adds and removes a whole class group from the Students menu', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: /Select students/ }));
    const group = screen.getByRole('button', { name: /Reading group A/ });
    expect(group).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(group);
    expect(latest[0].studentKeys).toHaveLength(2);
    expect(group).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: 'Reading group A', expanded: true })
    ).toBeInTheDocument();
    fireEvent.click(group);
    expect(latest[0].studentKeys).toHaveLength(0);
  });

  it('disables a group with nobody who has a school sign-in', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: /Select students/ }));
    expect(
      screen.getByRole('button', { name: /Needs reteach/ })
    ).toBeDisabled();
  });

  it('closes the menu with Done and clears picks with Clear', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: /Select students/ }));
    fireEvent.click(screen.getByRole('button', { name: /Reading group A/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(latest[0].studentKeys).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Students' })).toBeNull();
  });
});

describe('ModificationGroupsStep any browser', () => {
  it('lets the picked students open a school-profile quiz in any browser', () => {
    render(
      <AuthContext.Provider value={authWith('require-school-profile')}>
        <Host />
      </AuthContext.Provider>
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Allow any browser' }));
    expect(overrideForGroup(latest[0], undefined)).toEqual({
      skipSchoolProfile: true,
    });
  });

  it('stays away without the feature', () => {
    render(<Host />);
    expect(screen.queryByText('Allow any browser')).toBeNull();
  });
});
