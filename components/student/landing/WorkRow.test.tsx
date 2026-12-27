import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import { partitionLanding, type LandingRow } from '@/utils/studentLanding';
import { WorkRow } from './LandingRows';
import { formatOpensLabel } from '@/utils/assignmentWindow';
import { SchoolProfileBlockedContext } from './schoolProfileContext';

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showAlert: vi.fn() }),
}));

const NOW = new Date(2026, 9, 2, 10, 12).getTime();

const base: AssignmentSummary = {
  compositeId: 'quiz:q1',
  kind: 'quiz',
  sessionId: 'q1',
  title: 'Chapter 7 quiz',
  openHref: '/quiz?code=ABC123',
  channel: 'active',
  classIds: ['c1'],
  gradingState: 'not-graded',
  workKind: 'work',
};

const manual = (
  state: 'open' | 'closed' | 'paused',
  over: { periodKeys?: string[]; studentAccess?: Record<string, number> } = {}
): AssignmentSummary => ({
  ...base,
  periodGate: {
    accessMode: 'assessment',
    periodAccess: {
      c1: {
        state,
        openAt: null,
        closeAt: null,
        bellPeriodId: null,
        verified: true,
        label: 'P1',
      },
    },
    periodKeys: over.periodKeys ?? ['c1'],
    studentAccess: over.studentAccess,
  },
});

const renderRow = (row: LandingRow) =>
  render(<WorkRow row={row} nowMs={NOW} pseudonymUid="s1" />);

describe('WorkRow', () => {
  it('shows Open on an available row', () => {
    renderRow({ assignment: base, state: 'open' });
    expect(screen.getByRole('link')).toHaveAttribute('href', base.openHref);
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.queryByText('Live')).toBeNull();
  });

  it('marks a started Manual start class Live, with Open', () => {
    renderRow({ assignment: manual('open'), state: 'open' });
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
  });

  it('dims a class not open yet and does not open it', () => {
    const { container } = renderRow({
      assignment: manual('closed'),
      state: 'open',
    });
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByText('Live')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    const row = container.querySelector('[aria-disabled="true"]');
    expect(row?.className).toContain('opacity-60');
  });

  it('says Closed for a class the teacher closed', () => {
    const assignment = manual('closed');
    const row = assignment.periodGate?.periodAccess?.c1;
    if (row) row.closedAt = NOW - 1;
    renderRow({ assignment, state: 'open' });
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.queryByText('Upcoming')).toBeNull();
  });

  it('says Paused for a paused class and keeps the row listed (D22)', () => {
    renderRow({ assignment: manual('paused'), state: 'open' });
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('names the earlier class open over a later own time', () => {
    const classOpen = NOW + 86_400_000;
    const ownFrom = NOW + 5 * 86_400_000;
    const assignment: AssignmentSummary = {
      ...base,
      periodGate: {
        accessMode: 'assessment',
        periodAccess: {
          c1: {
            state: 'open',
            openAt: classOpen,
            closeAt: null,
            bellPeriodId: null,
            verified: true,
            label: 'P1',
          },
        },
        periodKeys: ['c1'],
        studentAccess: { s1: ownFrom + 3_600_000 },
        studentAccessFrom: { s1: ownFrom },
      },
    };
    renderRow({ assignment, state: 'open' });
    expect(screen.getByText(formatOpensLabel(classOpen))).toBeInTheDocument();
  });

  it('says Upcoming for a quiz assigned but not started', () => {
    renderRow({ assignment: { ...base, held: 'not-open' }, state: 'open' });
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says Paused for a paused quiz, with no Open or Live (AB-150)', () => {
    renderRow({
      assignment: { ...base, held: 'paused', live: true },
      state: 'open',
    });
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByText('Live')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps an upcoming row locked with no Open', () => {
    renderRow({
      assignment: { ...base, openAt: NOW + 86_400_000 },
      state: 'upcoming',
    });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Open')).toBeNull();
  });

  it("names the student's own class open on an upcoming row, not the earliest class", () => {
    const early = NOW + 3_600_000;
    const own = NOW + 7_200_000;
    const row = (openAt: number, label: string) => ({
      state: 'open' as const,
      openAt,
      closeAt: openAt + 3_600_000,
      bellPeriodId: null,
      verified: true,
      label,
    });
    renderRow({
      assignment: {
        ...base,
        openAt: early,
        periodGate: {
          accessMode: 'assignment',
          periodAccess: { c1: row(early, 'P1'), c2: row(own, 'P2') },
          periodKeys: ['c2'],
        },
      },
      state: 'upcoming',
    });
    expect(screen.getByText(formatOpensLabel(own))).toBeInTheDocument();
    expect(screen.queryByText(formatOpensLabel(early))).toBeNull();
  });

  it("says Closed once the student's own class has closed", () => {
    renderRow({
      assignment: {
        ...base,
        periodGate: {
          accessMode: 'assignment',
          periodAccess: {
            c1: {
              state: 'open',
              openAt: NOW - 7_200_000,
              closeAt: NOW - 3_600_000,
              bellPeriodId: null,
              verified: true,
              label: 'P1',
            },
          },
          periodKeys: ['c1'],
        },
      },
      state: 'open',
    });
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.queryByText('Upcoming')).toBeNull();
  });

  it('shows In progress and Open on a started attempt', () => {
    renderRow({ assignment: base, state: 'in-progress' });
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
  });

  it('says Reopened by your teacher on a row reopened for this student', () => {
    renderRow({ assignment: base, state: 'in-progress', reopened: true });
    expect(screen.getByText('Reopened by your teacher')).toBeInTheDocument();
    expect(screen.queryByText('In progress')).toBeNull();
    expect(screen.getByText('Open')).toBeInTheDocument();
  });

  it('does not call a Let in now pass on a closed class Live', () => {
    renderRow({
      assignment: manual('closed', { studentAccess: { s1: NOW + 60_000 } }),
      state: 'open',
    });
    expect(screen.queryByText('Live')).toBeNull();
    expect(screen.getByText('Open')).toBeInTheDocument();
  });

  it('keeps a row locked when the student matches no class on the session', () => {
    renderRow({
      assignment: manual('open', { periodKeys: [] }),
      state: 'open',
    });
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Live')).toBeNull();
  });

  it('says Ask your teacher for a run outside every class of the student, and does not open', () => {
    renderRow({
      assignment: { ...base, outsideClasses: true },
      state: 'open',
    });
    expect(screen.getByText('Ask your teacher')).toBeInTheDocument();
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('names the activity type in words', () => {
    renderRow({ assignment: base, state: 'open' });
    expect(screen.getByText('Quiz')).toBeInTheDocument();
  });

  it('names a flashcards check', () => {
    renderRow({
      assignment: {
        ...base,
        kind: 'flashcards',
        flashcardKind: 'check',
        compositeId: 'flashcards:f1',
      },
      state: 'open',
    });
    expect(screen.getByText('Flashcards · Check')).toBeInTheDocument();
  });

  it('says Was due for a past due date', () => {
    renderRow({
      assignment: { ...base, dueAt: NOW - 2 * 86_400_000 },
      state: 'open',
    });
    expect(screen.getByText(/^Was due /)).toBeInTheDocument();
    expect(screen.queryByText(/^Due /)).toBeNull();
  });

  it('keeps Due for a future due date', () => {
    renderRow({
      assignment: { ...base, dueAt: NOW + 2 * 86_400_000 },
      state: 'open',
    });
    expect(screen.getByText(/^Due /)).toBeInTheDocument();
  });

  it('keeps Due today for earlier today', () => {
    renderRow({
      assignment: { ...base, dueAt: new Date(2026, 9, 2, 8, 0).getTime() },
      state: 'open',
    });
    expect(screen.getByText(/^Due today/)).toBeInTheDocument();
  });

  it('shows the missing-open wording with the due date', () => {
    renderRow({
      assignment: { ...base, dueAt: NOW - 2 * 86_400_000 },
      state: 'missing-open',
    });
    expect(screen.getByText('Missing · still open')).toBeInTheDocument();
    expect(screen.getByText(/was due/)).toBeInTheDocument();
  });

  it.each(['closed', 'paused'] as const)(
    'drops still open and the closing date on a %s missing row',
    (state) => {
      renderRow({
        assignment: {
          ...manual(state),
          dueAt: NOW - 86_400_000,
          closeAt: NOW + 86_400_000,
        },
        state: 'missing-open',
      });
      expect(screen.getByText('Missing')).toBeInTheDocument();
      expect(screen.queryByText(/still open/)).toBeNull();
      expect(screen.getByText(/^was due/)).toBeInTheDocument();
      expect(screen.queryByText(/closes/)).toBeNull();
    }
  );
});

describe('WorkRow school Chrome profile', () => {
  const show = (a: AssignmentSummary, blocked: boolean) =>
    render(
      <SchoolProfileBlockedContext.Provider value={blocked}>
        <WorkRow
          row={{ assignment: a, state: 'open' }}
          nowMs={NOW}
          pseudonymUid="u1"
        />
      </SchoolProfileBlockedContext.Provider>
    );
  const needs: AssignmentSummary = { ...base, needsSchoolProfile: true };

  it('locks a row that needs it when the browser failed', () => {
    show(needs, true);
    expect(
      screen.getByText('Requires your school-managed Chrome profile')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('opens it in a school profile', () => {
    show(needs, false);
    expect(screen.getByRole('link')).toHaveAttribute('href', base.openHref);
  });

  it('opens it for a student allowed any browser', () => {
    show({ ...needs, override: { skipSchoolProfile: true } }, true);
    expect(screen.getByRole('link')).toHaveAttribute('href', base.openHref);
  });

  it('opens it once the teacher allows any browser in the monitor', () => {
    const [row] = partitionLanding(
      [needs],
      {
        [needs.compositeId]: {
          turnIn: 'in-progress',
          lockedOut: false,
          resultsOverride: null,
          anyBrowser: true,
        },
      },
      NOW
    ).work;
    render(
      <SchoolProfileBlockedContext.Provider value>
        <WorkRow row={row} nowMs={NOW} pseudonymUid="u1" />
      </SchoolProfileBlockedContext.Provider>
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', base.openHref);
  });
});
