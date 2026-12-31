import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
} from '@/functions/src/shared/gradebookCore';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { GradebookRouteHost } from './GradebookRouteHost';

const roster = {
  id: 'r1',
  name: 'Period 1',
  driveFileId: null,
  studentCount: 0,
  createdAt: 0,
  classlinkClassId: 'c1',
  students: [],
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    orgId: 'orono',
    selectedBuildings: [],
    canAccessFeature: (id: string) => id === 'gradebook',
    canAccessWidget: () => true,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ rosters: [roster], addToast: vi.fn() }),
}));
const load = vi.hoisted(() => ({ roster: 'error', grades: 'ready' }));
vi.mock('@/hooks/useGradebookRoster', () => ({
  useGradebookRoster: () => ({
    status: load.roster,
    studentUidByStudentId: new Map(),
    studentByUid: new Map(),
    unmatchedStudentIds: [],
    unrosteredUids: [],
  }),
}));
vi.mock('@/hooks/useGradebookSettings', () => ({
  useGradebookSettings: () => ({
    configForClass: () => ({ body: DEFAULT_GRADEBOOK_SETTINGS }),
    classProficiency: new Map(),
    scaleOptions: [],
    districtScale: DEFAULT_PROFICIENCY_SCALE,
    loading: false,
  }),
}));
vi.mock('@/hooks/useGradebookSource', () => ({
  useGradebookSource: () => ({
    status: load.grades,
    rows: [],
    marks: [],
    columnConfigs: [],
    classState: null,
    settings: DEFAULT_GRADEBOOK_SETTINGS,
    scale: DEFAULT_PROFICIENCY_SCALE,
    periods: [],
    saveMarks: vi.fn(),
    saveColumn: vi.fn(),
    saveClassState: vi.fn(),
  }),
}));

const show = (framed: boolean) =>
  render(
    <AuthContext.Provider
      value={{ canAccessFeature: () => framed } as unknown as AuthContextType}
    >
      <GradebookRouteHost
        parsed={{
          rosterId: 'r1',
          view: 'grid',
          studentUid: null,
          sessionId: null,
        }}
      />
    </AuthContext.Provider>
  );

describe.each([true, false])('GradebookRouteHost, page frame %s', (framed) => {
  beforeEach(() => window.sessionStorage.clear());

  it('says so when the class list could not load', () => {
    Object.assign(load, { roster: 'error', grades: 'ready' });
    show(framed);
    expect(screen.getByText('Could not load this class')).toBeInTheDocument();
  });

  it('says so when the grades could not load', () => {
    Object.assign(load, { roster: 'ready', grades: 'error' });
    show(framed);
    expect(screen.getByText('Could not load grades')).toBeInTheDocument();
  });

  it('keeps one set of view tabs, the class menu and the way back', () => {
    Object.assign(load, { roster: 'ready', grades: 'ready' });
    show(framed);
    expect(
      screen.getByRole('dialog', { name: 'Gradebook' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('tab', { name: 'Grades' })).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Class' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    expect(window.location.pathname).toBe('/gradebook/r1/analysis');
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }));
    expect(window.location.pathname).toBe('/');
  });

  it('still blurs scores with the P key', () => {
    Object.assign(load, { roster: 'ready', grades: 'ready' });
    show(framed);
    const blur = screen.getByRole('button', { name: 'Privacy blur' });
    expect(blur).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(blur, { key: 'p' });
    expect(blur).toHaveAttribute('aria-pressed', 'true');
  });
});
