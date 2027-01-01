import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { BuildingScheduleDefaults } from '@/types';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { ClassDirectoryResult } from '@/hooks/useStudentClassDirectory';
import { MyAssignmentsPage } from './MyAssignmentsPage';

const directory: { value: ClassDirectoryResult } = {
  value: { status: 'loading', classes: [], byId: {}, retry: vi.fn() },
};

const ORONO_STUDENT = {
  classIds: ['ENG', 'HOMEROOM', 'ART', 'ALG', 'BIO'],
  orgId: 'orono',
};
const student = { value: ORONO_STUDENT };
vi.mock('@/context/useStudentAuth', () => ({
  useStudentAuth: () => ({
    ...student.value,
    pseudonymUid: 'student-1',
    firstName: null,
    signOut: vi.fn(),
  }),
}));

vi.mock('@/hooks/useStudentClassDirectory', () => ({
  useStudentClassDirectory: () => directory.value,
}));

const turnIns = { settled: true };
vi.mock('@/hooks/useStudentTurnIns', () => ({
  useStudentTurnIns: () => ({
    checks: {},
    recheck: vi.fn(),
    settled: turnIns.settled,
  }),
  areResultsShared: () => false,
}));

const NO_ASSIGNMENTS: AssignmentSummary[] = [];
const work = { value: NO_ASSIGNMENTS };
vi.mock('@/hooks/useStudentAssignments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useStudentAssignments')>()),
  useStudentAssignments: () => ({
    loadState: 'ready',
    assignments: work.value,
    hasErrors: false,
    hasClassErrors: false,
    retry: vi.fn(),
  }),
}));

const classReads: { grades: string | null; page: string | null } = {
  grades: null,
  page: null,
};
vi.mock('@/hooks/useStudentFeatureOpen', () => ({
  useStudentGradebookEnabled: () => false,
  useStudentFeatureOpen: () => false,
}));
vi.mock('@/hooks/useStudentGrades', () => ({
  useStudentGrades: (_uid: string, classId: string | null) => {
    classReads.grades = classId;
    return { status: 'loading' };
  },
}));

const courseLink: {
  value: import('@/hooks/useCourseLinkClass').CourseLinkClass;
} = { value: { status: 'none' } };
const courseLinkArgs: unknown[][] = [];
vi.mock('@/hooks/useCourseLinkClass', () => ({
  useCourseLinkClass: (...args: unknown[]) => {
    courseLinkArgs.push(args);
    return courseLink.value;
  },
}));

vi.mock('@/hooks/useClassPageAgendas', () => ({
  useClassPageAgendas: (classId: string | null) => {
    classReads.page = classId;
    return { agendas: [], links: [] };
  },
}));

const clock = { now: 0 };
const OMS: BuildingScheduleDefaults = {
  buildingId: 'oms',
  items: [],
  schedules: [
    {
      id: 'regular',
      name: 'Regular',
      days: [1, 2, 3, 4, 5],
      items: [
        {
          task: 'P1',
          startTime: '08:00',
          endTime: '08:50',
          isClassPeriod: true,
          periodId: '1',
        },
        {
          task: 'P2',
          startTime: '09:00',
          endTime: '09:50',
          isClassPeriod: true,
          periodId: '2',
        },
      ],
    },
    { id: 'early', name: 'Early', days: [], items: [] },
  ],
};
const schedules = { status: 'ready' as 'ready' | 'loading' };
vi.mock('@/hooks/useStudentBellSchedules', () => ({
  useStudentBellSchedules: () => ({
    status: schedules.status,
    scheduleFor: (id: string) => (id === 'oms' ? OMS : null),
  }),
}));

vi.mock('@/utils/serverTime', () => ({
  getServerNow: () => clock.now,
  syncServerTime: vi.fn(),
}));

const at = (h: number, m: number) => new Date(2026, 9, 2, h, m).getTime();

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: true });
  schedules.status = 'ready';
  turnIns.settled = true;
  clock.now = at(8, 30);
  window.history.replaceState(null, '', '/my-assignments');
  courseLink.value = { status: 'none' };
  courseLinkArgs.length = 0;
  student.value = ORONO_STUDENT;
  work.value = NO_ASSIGNMENTS;
});

describe('MyAssignmentsPage class list', () => {
  it('shows an error with Retry when the class directory fails', () => {
    const retry = vi.fn();
    directory.value = { status: 'error', classes: [], byId: {}, retry };
    render(<MyAssignmentsPage />);

    expect(screen.getByText("We couldn't load your classes")).toBeTruthy();
    expect(screen.queryByText('Class')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('lists only classes the directory resolved', () => {
    const eng = {
      classId: 'ENG',
      name: 'English 9 Honors',
      teacherDisplayName: 'Ms. Ortiz & Mr. Lee',
    };
    directory.value = {
      status: 'ready',
      classes: [eng],
      byId: { ENG: eng },
      retry: vi.fn(),
    };
    render(<MyAssignmentsPage />);

    expect(screen.getByText('English 9 Honors')).toBeTruthy();
    expect(screen.getByText('Ms. Ortiz & Mr. Lee')).toBeTruthy();
    expect(screen.queryByText('Class')).toBeNull();
  });
});

describe('MyAssignmentsPage bell period', () => {
  const entry = (classId: string, name: string, periodId?: string) => ({
    classId,
    name,
    teacherDisplayName: `T-${classId}`,
    ...(periodId ? { bellPeriod: { buildingId: 'oms', periodId } } : {}),
  });
  const setClasses = () => {
    const list = [
      entry('ART', 'Art'),
      entry('ALG', 'Algebra', '2'),
      entry('BIO', 'Biology', '1'),
    ];
    directory.value = {
      status: 'ready',
      classes: list,
      byId: Object.fromEntries(list.map((c) => [c.classId, c])),
      retry: vi.fn(),
    };
  };
  const sidebarOrder = () =>
    within(
      screen.queryByRole('navigation', { name: 'Classes' }) ?? document.body
    )
      .getAllByRole('button')
      .map((b) => /^\w?(Art|Algebra|Biology)/.exec(b.textContent ?? '')?.[1])
      .filter(Boolean);
  const heading = () =>
    screen.queryByRole('heading', { level: 1 })?.textContent;

  it('orders by bell period and opens the class in session', () => {
    setClasses();
    render(<MyAssignmentsPage />);
    expect(sidebarOrder()).toEqual(['Biology', 'Algebra', 'Art']);
    expect(heading()).toBe('Biology');
    expect(document.title).toBe('Assignments · Spartboard');
  });

  it('opens the Overview when no class is in session', () => {
    setClasses();
    clock.now = at(12, 0);
    render(<MyAssignmentsPage />);
    expect(screen.getByText('Up next')).toBeTruthy();
  });

  it('lets a class in the URL win', () => {
    setClasses();
    window.history.replaceState(null, '', '/my-assignments/ALG');
    render(<MyAssignmentsPage />);
    expect(heading()).toBe('Algebra');
  });

  const quiz = (classId: string): AssignmentSummary => ({
    compositeId: 'quiz:q1',
    kind: 'quiz',
    sessionId: 'q1',
    title: 'Cells quiz',
    openHref: '/quiz',
    channel: 'active',
    classIds: [classId],
    gradingState: 'not-graded',
    workKind: 'work',
  });

  it.each([
    ['orono', ['BIO', 'ALG', 'ART'], 'BIO'],
    [
      'lakeview',
      ['lakeview:BIO', 'lakeview:ALG', 'lakeview:ART', 'BIO', 'ALG', 'ART'],
      'lakeview:BIO',
    ],
    [
      'lakeview',
      ['lakeview:BIO', 'lakeview:ALG', 'lakeview:ART'],
      'lakeview:BIO',
    ],
  ])(
    'shows a class its work, grades and Class page in %s',
    (orgId, classIds, stored) => {
      setClasses();
      student.value = { classIds, orgId };
      work.value = [quiz(stored)];
      render(<MyAssignmentsPage />);
      expect(heading()).toBe('Biology');
      expect(screen.getByText('Cells quiz')).toBeTruthy();
      expect(classReads).toEqual({ grades: stored, page: stored });
    }
  );

  it('opens a Course link stored with the district', () => {
    setClasses();
    student.value = { classIds: ['lakeview:ART'], orgId: 'lakeview' };
    window.history.replaceState(null, '', '/my-assignments/course/link-1');
    courseLink.value = { status: 'found', classId: 'lakeview:ART' };
    render(<MyAssignmentsPage />);
    expect(heading()).toBe('Art');
  });

  const away = (ms: number) => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    const realNow = Date.now;
    Date.now = () => realNow() + ms;
    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    Date.now = realNow;
    visibility.mockRestore();
  };

  it('re-selects after the tab was away more than 10 minutes', () => {
    setClasses();
    render(<MyAssignmentsPage />);
    expect(heading()).toBe('Biology');
    clock.now = at(9, 20);
    away(11 * 60 * 1000);
    expect(heading()).toBe('Algebra');
  });

  it('ignores a short absence', () => {
    setClasses();
    render(<MyAssignmentsPage />);
    clock.now = at(9, 20);
    away(5 * 60 * 1000);
    expect(heading()).toBe('Biology');
  });

  it("opens a Course link on the student's own class in it", () => {
    setClasses();
    window.history.replaceState(null, '', '/my-assignments/course/link-1');
    courseLink.value = { status: 'found', classId: 'ART' };
    render(<MyAssignmentsPage />);
    expect(courseLinkArgs[0]?.[0]).toBe('link-1');
    expect(heading()).toBe('Art');
    expect(window.location.pathname).toBe('/my-assignments');
  });

  it('waits on a Course link, then falls back to the class in session', () => {
    setClasses();
    window.history.replaceState(null, '', '/my-assignments/course/link-1');
    courseLink.value = { status: 'loading' };
    const { rerender } = render(<MyAssignmentsPage />);
    expect(
      screen.getByRole('status', { name: 'Loading your assignments…' })
    ).toBeTruthy();
    courseLink.value = { status: 'missing' };
    rerender(<MyAssignmentsPage />);
    expect(heading()).toBe('Biology');
    expect(window.location.pathname).toBe('/my-assignments');
    const notice = 'This class link no longer works.';
    expect(screen.getByText(notice)).toBeTruthy();
    expect(screen.getByText('Select your class from the list.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Art/ }));
    expect(screen.queryByText(notice)).toBeNull();
  });

  it('never switches once the student has picked a class', () => {
    setClasses();
    render(<MyAssignmentsPage />);
    fireEvent.click(screen.getByRole('button', { name: /^Art/ }));
    expect(heading()).toBe('Art');
    clock.now = at(9, 20);
    away(11 * 60 * 1000);
    expect(heading()).toBe('Art');
  });
});

describe('MyAssignmentsPage turn-in checks', () => {
  const setReady = () => {
    const eng = { classId: 'ENG', name: 'English 9', teacherDisplayName: 'T' };
    directory.value = {
      status: 'ready',
      classes: [eng],
      byId: { ENG: eng },
      retry: vi.fn(),
    };
  };

  it('keeps the loading screen until checks settle', () => {
    setReady();
    turnIns.settled = false;
    const { rerender } = render(<MyAssignmentsPage />);
    expect(
      screen.getByRole('status', { name: 'Loading your assignments…' })
    ).toBeTruthy();
    turnIns.settled = true;
    rerender(<MyAssignmentsPage />);
    expect(
      screen.queryByRole('status', { name: 'Loading your assignments…' })
    ).toBeNull();
    expect(screen.getByText('English 9')).toBeTruthy();
  });

  it('shows the list after 4 seconds even if checks never settle', () => {
    vi.useFakeTimers();
    try {
      setReady();
      turnIns.settled = false;
      render(<MyAssignmentsPage />);
      expect(
        screen.getByRole('status', { name: 'Loading your assignments…' })
      ).toBeTruthy();
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(
        screen.queryByRole('status', { name: 'Loading your assignments…' })
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not bring the loading screen back after the list appeared', () => {
    setReady();
    const { rerender } = render(<MyAssignmentsPage />);
    expect(
      screen.queryByRole('status', { name: 'Loading your assignments…' })
    ).toBeNull();
    turnIns.settled = false;
    rerender(<MyAssignmentsPage />);
    expect(
      screen.queryByRole('status', { name: 'Loading your assignments…' })
    ).toBeNull();
  });
});
