import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassPageAgendas } from '@/hooks/useClassPageAgendas';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import { getClassColor } from '@/utils/studentClassColors';
import { partitionLanding } from '@/utils/studentLanding';
import { StudentLandingLayout } from './StudentLandingLayout';

type Snap = { docs: { id: string; data: () => Record<string, unknown> }[] };

const listeners = vi.hoisted(() => [] as ((snap: unknown) => void)[]);

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: {},
  functions: {},
  storage: {},
  isAuthBypass: false,
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(),
  doc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  onSnapshot: (_ref: unknown, next: (snap: unknown) => void) => {
    listeners.push(next);
    return () => undefined;
  },
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showAlert: vi.fn() }),
}));

const STORED = 'spartboard.classPageSeen.c1';
const assignment: AssignmentSummary = {
  compositeId: 'quiz:q1',
  kind: 'quiz',
  sessionId: 'q1',
  title: 'Chapter 7 quiz',
  openHref: '/quiz',
  channel: 'active',
  classIds: ['c1'],
  gradingState: 'not-graded',
  workKind: 'work',
};
const withLink: Snap = {
  docs: [
    {
      id: 't1',
      data: () => ({
        pinnedLinks: [{ title: 'Syllabus', url: 'https://example.com' }],
      }),
    },
  ],
};

const withAgenda: Snap = {
  docs: [
    { id: 't1', data: () => ({ agenda: { fileId: 'deck_1234567890' } }) },
  ],
};

const Page = () => {
  const classPage = useClassPageAgendas('c1');
  return (
    <StudentLandingLayout
      classes={[
        {
          classId: 'c1',
          name: 'Algebra',
          teachers: 'Ms. Ortiz',
          square: '1',
          periodLabel: 'Period 1',
          color: getClassColor('c1'),
        },
      ]}
      partition={partitionLanding([assignment], {}, 0, 'uid')}
      checks={{}}
      inSessionIds={new Set<string>()}
      nowMs={0}
      selectedClassId="c1"
      onSelectClass={vi.fn()}
      tab="assignments"
      onTabChange={vi.fn()}
      gradesEnabled
      firstName={null}
      pseudonymUid="uid"
      onLockedClick={vi.fn()}
      onOpenGradeOnly={vi.fn()}
      classTopPending={classPage.loading}
    />
  );
};

const skeleton = () => screen.queryByRole('status', { name: 'Loading' });
const row = () => screen.queryByText('Chapter 7 quiz');
const answer = (snap: Snap) => act(() => listeners[0](snap));

describe('the class view while the class page loads', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    listeners.length = 0;
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the rows of an unknown class at once', () => {
    render(<Page />);
    expect(row()).not.toBeNull();
    expect(skeleton()).toBeNull();
    answer(withAgenda);
    expect(localStorage.getItem(STORED)).toBe('1');
  });

  it('holds no agenda space for a class with only links', () => {
    render(<Page />);
    answer(withLink);
    expect(localStorage.getItem(STORED)).toBe('0');
  });

  it('holds the space for a class that had a class page', () => {
    localStorage.setItem(STORED, '1');
    render(<Page />);
    expect(skeleton()).not.toBeNull();
    expect(row()).toBeNull();
    answer(withLink);
    expect(row()).not.toBeNull();
    expect(skeleton()).toBeNull();
  });

  it('lets go of a remembered class that now has none', () => {
    localStorage.setItem(STORED, '1');
    render(<Page />);
    answer({ docs: [] });
    expect(row()).not.toBeNull();
    expect(skeleton()).toBeNull();
    expect(localStorage.getItem(STORED)).toBe('0');
  });

  it('gives up after 1.5 seconds without an answer', () => {
    localStorage.setItem(STORED, '1');
    render(<Page />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(row()).not.toBeNull();
  });

  it('shows the rows when storage is blocked', () => {
    const blocked = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    render(<Page />);
    expect(row()).not.toBeNull();
    blocked.mockRestore();
  });
});
