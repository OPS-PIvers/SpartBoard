import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
} from '@/utils/gradebook/gradebookCore';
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

const show = () =>
  render(
    <GradebookRouteHost
      parsed={{
        rosterId: 'r1',
        view: 'grid',
        studentUid: null,
        sessionId: null,
      }}
    />
  );

describe('GradebookRouteHost', () => {
  it('says so when the class list could not load', () => {
    Object.assign(load, { roster: 'error', grades: 'ready' });
    show();
    expect(screen.getByText('Could not load this class')).toBeInTheDocument();
  });

  it('says so when the grades could not load', () => {
    Object.assign(load, { roster: 'ready', grades: 'error' });
    show();
    expect(screen.getByText('Could not load grades')).toBeInTheDocument();
  });
});
