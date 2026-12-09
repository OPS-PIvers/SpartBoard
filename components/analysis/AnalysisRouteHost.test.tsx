import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import {
  DEFAULT_PROFICIENCY_SCALE,
  type GradeIndexRow,
} from '@/utils/gradebook/gradebookCore';
import { AnalysisRouteHost } from './AnalysisRouteHost';

const nav = vi.hoisted(() => vi.fn());
const gradebookOn = vi.hoisted(() => ({ value: false }));
vi.mock('@/utils/plcPath', async (orig) => ({
  ...(await orig<typeof import('@/utils/plcPath')>()),
  spaNavigate: nav,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't' },
    orgId: 'orono',
    selectedBuildings: [],
    canAccessWidget: () => true,
    canAccessFeature: (id: string) => id !== 'gradebook' || gradebookOn.value,
  }),
}));
vi.mock('@/hooks/useStandardsCatalog', () => ({
  useStandardsCatalog: () => ({ benchmarks: [], loading: false, error: null }),
}));

const ana: Student = { id: 's1', firstName: 'Ana', lastName: 'Ruiz', pin: '1' };
const cy: Student = { id: 's3', firstName: 'Cy', lastName: 'Lee', pin: '3' };
const cls = (id: string, name: string, students: Student[]): ClassRoster => ({
  id,
  name,
  driveFileId: null,
  studentCount: students.length,
  createdAt: 0,
  classlinkClassId: `c-${id}`,
  students,
});
const pin: ClassRoster = {
  id: 'pin',
  name: 'PIN class',
  driveFileId: null,
  studentCount: 0,
  createdAt: 0,
  students: [],
};
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    rosters: [
      cls('r2', 'English 8 · Period 2', [cy]),
      cls('r1', 'English 8 · Period 1', [ana]),
      pin,
    ],
  }),
}));
vi.mock('@/hooks/useGradebookRoster', () => ({
  useGradebookRosters: () => ({
    status: 'ready',
    joins: new Map([
      ['r1', { studentByUid: new Map([['u1', ana]]) }],
      ['r2', { studentByUid: new Map([['u3', cy]]) }],
    ]),
  }),
}));

const row = (
  sessionId: string,
  uid: string,
  rosterId: string
): GradeIndexRow => ({
  kind: 'quiz',
  sessionId,
  studentUid: uid,
  ownerUid: 't',
  editorUids: [],
  rosterIds: [rosterId],
  classIds: [],
  title: sessionId === 'q1' ? 'Quiz 1' : 'Quiz 2',
  rawPct: 80,
  points: 8,
  max: 10,
  state: 'scored',
  submittedAt: 1,
  dueAt: 1,
  openAt: null,
  closeAt: null,
  createdAt: 1,
  attempts: [],
  targetEvidence: [],
  published: true,
  assigned: true,
  updatedAt: 1,
});
vi.mock('@/hooks/analysis/useAnalysisSource', () => ({
  useAnalysisSource: () => ({
    status: 'ready',
    rows: [row('q1', 'u1', 'r1'), row('q2', 'u3', 'r2')],
    marks: [],
    configs: [],
    periods: [],
    scale: DEFAULT_PROFICIENCY_SCALE,
  }),
}));

describe('AnalysisRouteHost', () => {
  beforeEach(() => {
    nav.mockClear();
    gradebookOn.value = false;
  });

  it('opens on All my classes and narrows to one Class', () => {
    render(<AnalysisRouteHost />);
    const picker = screen.getByLabelText<HTMLSelectElement>('Class');
    expect(picker.value).toBe('all');
    expect(screen.getByText('2 students · 2 assignments')).toBeTruthy();
    expect(
      screen.getByRole('option', {
        name: 'ClassLink classes only',
      })
    ).toBeTruthy();
    fireEvent.change(picker, { target: { value: 'r1' } });
    expect(screen.getByText('1 students · 1 assignments')).toBeTruthy();
    expect(screen.getByText('Compare with Period 2')).toBeTruthy();
  });

  it('filters to an assignment from its bar with the Gradebook off', () => {
    render(<AnalysisRouteHost />);
    fireEvent.click(screen.getByRole('button', { name: 'Quiz 2' }));
    expect(screen.getByText('2 students · 1 assignments')).toBeTruthy();
    expect(nav).not.toHaveBeenCalled();
  });

  it('closes back to the board', () => {
    render(<AnalysisRouteHost />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }));
    expect(nav).toHaveBeenCalledWith('/');
  });
});
