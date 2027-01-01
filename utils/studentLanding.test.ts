import { describe, expect, it } from 'vitest';
import {
  withPointer,
  type AssignmentSummary,
} from '@/hooks/useStudentAssignments';
import type { TurnInMap } from '@/hooks/useStudentTurnIns';
import type { StudentGradeRow } from '@/utils/gradebook/studentGrades';
import {
  classListLine,
  completedItems,
  completedWithRetakes,
  hasResultsReady,
  recentResults,
  resultsHref,
  EMPTY_LANDING,
  gradebookItems,
  landingRowState,
  partitionLanding,
  periodLabel,
  periodSquare,
  previewedWork,
  upNextRows,
  withPassWindow,
  workAvailability,
} from './studentLanding';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
  type GradebookMark,
  type GradeIndexRow,
} from '@/functions/src/shared/gradebookCore';
import {
  buildStudentGradesPreview,
  studentGradeRows,
} from '@/utils/gradebook/studentGrades';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 9, 2, 15, 40).getTime();

const a = (over: Partial<AssignmentSummary>): AssignmentSummary => ({
  compositeId: `quiz:${over.sessionId ?? 'x'}`,
  kind: 'quiz',
  sessionId: 'x',
  title: 'T',
  openHref: '#',
  channel: 'active',
  classIds: ['c1'],
  gradingState: 'not-graded',
  workKind: 'work',
  ...over,
});

const checked = (
  row: AssignmentSummary,
  turnIn: 'turned-in' | 'in-progress' | 'not-started'
): TurnInMap => ({
  [row.compositeId]: { turnIn, lockedOut: false, resultsOverride: null },
});

describe('landingRowState', () => {
  it('counts only a real submission as turned in', () => {
    const row = a({});
    expect(landingRowState(row, checked(row, 'turned-in'), NOW)).toBe(
      'turned-in'
    );
    expect(landingRowState(row, checked(row, 'in-progress'), NOW)).toBe(
      'in-progress'
    );
    expect(landingRowState(row, {}, NOW)).toBe('open');
  });

  it('keeps a teacher-reopened quiz open after its close time, not after End', () => {
    const row = a({ dueAt: NOW - 2 * DAY, closeAt: NOW - DAY });
    const reopened: TurnInMap = {
      [row.compositeId]: {
        turnIn: 'in-progress',
        reopened: true,
        lockedOut: false,
        resultsOverride: null,
      },
    };
    expect(landingRowState(row, reopened, NOW)).toBe('in-progress');
    const ended = a({ dueAt: NOW - 2 * DAY, endedAt: NOW - DAY });
    expect(
      landingRowState(
        ended,
        { [ended.compositeId]: reopened[row.compositeId] },
        NOW
      )
    ).toBe('missing');
  });

  it('never marks a printed copy Missing before its scan', () => {
    const open = a({
      dueAt: NOW - DAY,
      closeAt: NOW + DAY,
      override: { onPaper: true },
    });
    expect(landingRowState(open, checked(open, 'not-started'), NOW)).toBe(
      'open'
    );
    const closed = a({
      dueAt: NOW - 2 * DAY,
      endedAt: NOW - DAY,
      override: { onPaper: true },
    });
    expect(landingRowState(closed, checked(closed, 'not-started'), NOW)).toBe(
      null
    );
    expect(landingRowState(closed, checked(closed, 'turned-in'), NOW)).toBe(
      'turned-in'
    );
    expect(landingRowState(closed, checked(closed, 'in-progress'), NOW)).toBe(
      'closed'
    );
  });

  it('marks past-due open work as missing still open, never before its check', () => {
    const row = a({ dueAt: NOW - DAY, closeAt: NOW + DAY });
    expect(landingRowState(row, {}, NOW)).toBe('open');
    expect(landingRowState(row, checked(row, 'not-started'), NOW)).toBe(
      'missing-open'
    );
  });

  it('never marks a paused or not-yet-open quiz missing', () => {
    for (const held of ['paused', 'not-open'] as const) {
      const row = a({ dueAt: NOW - DAY, held });
      expect(landingRowState(row, checked(row, 'not-started'), NOW)).toBe(
        'open'
      );
    }
  });

  it('never marks a run outside the student classes missing or live, and locks it', () => {
    const row = a({ dueAt: NOW - DAY, outsideClasses: true, live: true });
    const state = landingRowState(row, checked(row, 'not-started'), NOW);
    expect(state).toBe('open');
    expect(
      workAvailability({ assignment: row, state: 'open' }, NOW, 'u1')
    ).toBe('locked');
  });

  it('locks an open class for a student marked absent until they start or are let in', () => {
    const gate = {
      periodAccess: {
        c1: {
          state: 'open' as const,
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: 'P1',
        },
      },
      absentUntil: { u1: NOW + DAY },
      periodKeys: ['c1'],
    };
    const row = a({ periodGate: gate });
    expect(
      workAvailability({ assignment: row, state: 'open' }, NOW, 'u1')
    ).toBe('locked');
    expect(
      workAvailability({ assignment: row, state: 'in-progress' }, NOW, 'u1')
    ).toBe('open');
    expect(
      workAvailability({ assignment: row, state: 'open' }, NOW, 'u2')
    ).toBe('open');
    const letIn = a({
      periodGate: { ...gate, studentAccess: { u1: NOW + 60_000 } },
    });
    expect(
      workAvailability({ assignment: letIn, state: 'open' }, NOW, 'u1')
    ).toBe('open');
  });

  it('moves closed, unsubmitted work with a due date to missing and drops it without one', () => {
    const started = a({ channel: 'ended', endedAt: NOW - DAY });
    expect(landingRowState(started, checked(started, 'in-progress'), NOW)).toBe(
      'missing'
    );
    const due = a({
      channel: 'ended',
      endedAt: NOW - DAY,
      dueAt: NOW - 2 * DAY,
    });
    expect(landingRowState(due, checked(due, 'not-started'), NOW)).toBe(
      'missing'
    );
    const noDue = a({ channel: 'ended', endedAt: NOW - DAY });
    expect(
      landingRowState(noDue, checked(noDue, 'not-started'), NOW)
    ).toBeNull();
    expect(landingRowState(due, {}, NOW)).toBeNull();
  });

  it('hides a resource once it closes', () => {
    expect(landingRowState(a({ workKind: 'resource' }), {}, NOW)).toBe(
      'resource'
    );
    expect(
      landingRowState(a({ workKind: 'resource', closeAt: NOW - 1 }), {}, NOW)
    ).toBeNull();
  });

  it('shows a live session as live and an unopened window as upcoming', () => {
    expect(landingRowState(a({ live: true }), {}, NOW)).toBe('live');
    expect(landingRowState(a({ openAt: NOW + DAY }), {}, NOW)).toBe('upcoming');
  });
});

describe('landingRowState for projects', () => {
  const project = (over: Partial<AssignmentSummary> = {}) =>
    a({
      kind: 'projects',
      compositeId: 'projects:r1',
      sessionId: 'r1',
      acceptingResponses: true,
      ...over,
    });

  it('keeps a closed run without submissions under Completed as before', () => {
    const row = project({ acceptingResponses: false });
    expect(landingRowState(row, {}, NOW)).toBe('turned-in');
  });

  it('moves a submitted group to Completed while the run stays open', () => {
    const row = project({ studentSubmit: true });
    expect(landingRowState(row, checked(row, 'turned-in'), NOW)).toBe(
      'turned-in'
    );
    expect(landingRowState(row, checked(row, 'in-progress'), NOW)).toBe(
      'in-progress'
    );
  });

  it('never marks a student in no group Missing', () => {
    const open = project({ studentSubmit: true, dueAt: NOW - DAY });
    expect(landingRowState(open, checked(open, 'not-started'), NOW)).toBe(
      'open'
    );
    const closed = project({
      studentSubmit: true,
      dueAt: NOW - DAY,
      acceptingResponses: false,
    });
    expect(landingRowState(closed, checked(closed, 'not-started'), NOW)).toBe(
      'turned-in'
    );
  });

  it('shows Missing past due, open or closed', () => {
    const open = project({ studentSubmit: true, dueAt: NOW - DAY });
    expect(landingRowState(open, checked(open, 'in-progress'), NOW)).toBe(
      'missing-open'
    );
    const closed = project({
      studentSubmit: true,
      dueAt: NOW - DAY,
      acceptingResponses: false,
    });
    expect(landingRowState(closed, checked(closed, 'in-progress'), NOW)).toBe(
      'missing'
    );
    expect(landingRowState(closed, checked(closed, 'turned-in'), NOW)).toBe(
      'turned-in'
    );
  });
});

describe('partitionLanding', () => {
  it('marks a quiz reopened for this student only while the class is closed', () => {
    const closed = a({
      sessionId: 'closed',
      dueAt: NOW - 2 * DAY,
      closeAt: NOW - DAY,
    });
    const open = a({ sessionId: 'open', dueAt: NOW + DAY });
    const reopenedCheck = {
      turnIn: 'in-progress' as const,
      reopened: true,
      lockedOut: false,
      resultsOverride: null,
    };
    const p = partitionLanding(
      [closed, open],
      {
        [closed.compositeId]: reopenedCheck,
        [open.compositeId]: reopenedCheck,
      },
      NOW
    );
    const bySession = Object.fromEntries(
      p.work.map((r) => [r.assignment.sessionId, r])
    );
    expect(bySession.closed).toMatchObject({
      state: 'in-progress',
      reopened: true,
    });
    expect(bySession.open.reopened).toBeUndefined();
    const notReopened = partitionLanding(
      [closed],
      { [closed.compositeId]: { ...reopenedCheck, reopened: false } },
      NOW
    );
    expect(notReopened.work).toEqual([]);
  });

  it('sorts Missing still open first, then by due date, then no due date', () => {
    const later = a({ sessionId: 'later', dueAt: NOW + 3 * DAY });
    const none = a({ sessionId: 'none' });
    const soon = a({ sessionId: 'soon', dueAt: NOW + DAY });
    const missing = a({ sessionId: 'missing', dueAt: NOW - DAY });
    const p = partitionLanding(
      [later, none, soon, missing],
      checked(missing, 'not-started'),
      NOW
    );
    expect(p.work.map((r) => r.assignment.sessionId)).toEqual([
      'missing',
      'soon',
      'later',
      'none',
    ]);
  });

  it('puts open work above paused, not-open-yet and locked work, even with no due date', () => {
    const access = (state: 'open' | 'paused' | 'closed') => ({
      state,
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
      label: 'P1',
    });
    const gate = (state: 'open' | 'paused' | 'closed') => ({
      accessMode: 'assessment' as const,
      periodAccess: { p1: access(state) },
      periodKeys: ['p1'],
    });
    const notOpen = a({ sessionId: 'not-open', held: 'not-open' });
    const paused = a({ sessionId: 'paused', dueAt: NOW + DAY, held: 'paused' });
    const classPaused = a({
      sessionId: 'class-paused',
      periodGate: gate('paused'),
    });
    const upcoming = a({ sessionId: 'upcoming', openAt: NOW + DAY });
    const live = a({ sessionId: 'live', periodGate: gate('open') });
    const open = a({ sessionId: 'open', dueAt: NOW + 2 * DAY });
    const p = partitionLanding(
      [notOpen, paused, classPaused, upcoming, open, live],
      {},
      NOW,
      'stu'
    );
    expect(p.work.map((r) => r.assignment.sessionId)).toEqual([
      'live',
      'open',
      'paused',
      'not-open',
      'class-paused',
      'upcoming',
    ]);
    expect(p.work.map((r) => workAvailability(r, NOW, 'stu'))).toEqual([
      'live',
      'open',
      'locked',
      'locked',
      'locked',
      'locked',
    ]);
  });

  it('moves closed work never turned in to Expired, out of Completed', () => {
    const old = a({ sessionId: 'old', dueAt: NOW - 9 * DAY });
    const recent = a({ sessionId: 'recent', dueAt: NOW - 2 * DAY });
    const gone = a({
      sessionId: 'gone',
      channel: 'ended',
      endedAt: NOW - DAY,
      dueAt: NOW - 20 * DAY,
    });
    const started = a({
      sessionId: 'started',
      channel: 'ended',
      endedAt: NOW - 3 * DAY,
    });
    const late = a({
      sessionId: 'late',
      dueAt: NOW - DAY,
      closeAt: NOW + DAY,
    });
    const p = partitionLanding(
      [old, recent, gone, started, late],
      {
        ...checked(old, 'turned-in'),
        ...checked(recent, 'turned-in'),
        ...checked(gone, 'not-started'),
        ...checked(started, 'in-progress'),
        ...checked(late, 'not-started'),
      },
      NOW
    );
    expect(p.done.map((r) => r.assignment.sessionId)).toEqual([
      'recent',
      'old',
    ]);
    expect(p.expired.map((r) => r.assignment.sessionId)).toEqual([
      'started',
      'gone',
    ]);
    expect(p.work.map((r) => r.assignment.sessionId)).toEqual(['late']);
  });

  it('keeps a printed copy waiting for its scan in Completed', () => {
    const paper = a({
      sessionId: 'paper',
      dueAt: NOW - 2 * DAY,
      endedAt: NOW - DAY,
      override: { onPaper: true },
    });
    const p = partitionLanding([paper], checked(paper, 'in-progress'), NOW);
    expect(p.done.map((r) => r.state)).toEqual(['closed']);
    expect(p.expired).toEqual([]);
  });
});

describe('upNextRows', () => {
  it('always keeps Missing and due today, then three more', () => {
    const work = [0, 1, 2, 3, 4, 5].map((i) => ({
      assignment: a({ sessionId: `w${i}`, dueAt: NOW + i * DAY + 60_000 }),
      state: 'open' as const,
    }));
    const { shown, total } = upNextRows(work, NOW);
    expect(total).toBe(6);
    expect(shown.map((r) => r.assignment.sessionId)).toEqual([
      'w0',
      'w1',
      'w2',
      'w3',
    ]);
  });
  it('keeps the list order, so a locked row due today stays below open ones', () => {
    const locked = {
      assignment: a({
        sessionId: 'locked',
        dueAt: NOW + 60_000,
        held: 'paused',
      }),
      state: 'open' as const,
    };
    const open = [1, 2, 3, 4].map((i) => ({
      assignment: a({ sessionId: `o${i}`, dueAt: NOW + i * DAY }),
      state: 'open' as const,
    }));
    const { shown } = upNextRows([...open, locked], NOW);
    expect(shown.map((r) => r.assignment.sessionId)).toEqual([
      'o1',
      'o2',
      'o3',
      'locked',
    ]);
  });
});

describe('classListLine', () => {
  const missing = {
    assignment: a({ dueAt: NOW - DAY }),
    state: 'missing-open' as const,
  };
  const soon = { assignment: a({ dueAt: NOW + DAY }), state: 'open' as const };
  it('prefers in class now, then Missing, then due this week, then teachers', () => {
    expect(classListLine([missing], true, 'Ms. A', NOW).text).toBe(
      'In class now'
    );
    expect(classListLine([missing, soon], false, 'Ms. A', NOW).text).toBe(
      'Missing: 1'
    );
    expect(classListLine([soon], false, 'Ms. A', NOW).text).toBe(
      '1 due this week'
    );
    expect(classListLine([], false, 'Ms. A', NOW).text).toBe('Ms. A');
  });
});

describe('period helpers', () => {
  it('puts the period number in the square, else the first letter', () => {
    expect(periodSquare('Biology', { buildingId: 'b', periodId: 'P3' })).toBe(
      '3'
    );
    expect(periodSquare('Biology', { buildingId: 'b', periodId: '5a' })).toBe(
      '5A'
    );
    expect(periodSquare('biology')).toBe('B');
  });

  it('names the period from the schedule, with a plain fallback', () => {
    expect(periodLabel(undefined, () => null)).toBeUndefined();
    expect(periodLabel({ buildingId: 'b', periodId: '3' }, () => null)).toBe(
      'Period 3'
    );
  });
});

describe('gradebookItems', () => {
  const grade = (
    sessionId: string,
    over: Partial<StudentGradeRow> = {}
  ): StudentGradeRow => ({
    sessionId,
    kind: 'quiz',
    title: `G ${sessionId}`,
    dueAt: null,
    status: 'scored',
    points: 8,
    max: 10,
    pct: 80,
    flags: [],
    comment: null,
    updatedAt: 0,
    ...over,
  });

  it('joins grades to done rows, adds graded sessions that left the list, and skips open work', () => {
    const done = a({ sessionId: 'd', channel: 'ended', dueAt: NOW - DAY });
    const open = a({ sessionId: 'o', dueAt: NOW + DAY });
    const p = partitionLanding(
      [done, open],
      { ...checked(done, 'turned-in'), ...checked(open, 'not-started') },
      NOW
    );
    const items = gradebookItems(p, [
      grade('d'),
      grade('o', {
        flags: [{ id: 'missing', name: 'Missing', key: 'M', color: 'rose' }],
      }),
      grade('gone', { kind: 'video-activity', dueAt: NOW - 3 * DAY }),
    ]);
    expect(items.map((i) => i.sessionId)).toEqual(['d', 'gone']);
    expect(items[0].grade?.sessionId).toBe('d');
    expect(items[0].row?.assignment.sessionId).toBe('d');
    expect(items[1].row).toBeUndefined();
    expect(items[1].kind).toBe('video-activity');
  });

  it('puts Missing first, from the row or from a grade-only Missing flag, then newest first', () => {
    const older = a({
      sessionId: 'old',
      channel: 'ended',
      dueAt: NOW - 5 * DAY,
    });
    const newer = a({ sessionId: 'new', channel: 'ended', dueAt: NOW - DAY });
    const p = partitionLanding(
      [older, newer],
      { ...checked(older, 'turned-in'), ...checked(newer, 'turned-in') },
      NOW
    );
    const items = gradebookItems(p, [
      grade('m', {
        dueAt: NOW - 9 * DAY,
        flags: [{ id: 'missing', name: 'Missing', key: 'M', color: 'rose' }],
      }),
    ]);
    expect(items.map((i) => [i.sessionId, i.missing])).toEqual([
      ['m', true],
      ['new', false],
      ['old', false],
    ]);
  });
});

describe('gradebookItems for an Excused student', () => {
  it('does not call closed work Missing', () => {
    const closed = a({
      sessionId: 'x1',
      channel: 'ended',
      dueAt: NOW - 5 * DAY,
      closeAt: NOW - 5 * DAY,
    });
    const p = partitionLanding([closed], checked(closed, 'not-started'), NOW);
    const missing = (status: 'excluded' | 'hidden') =>
      gradebookItems(p, [
        {
          kind: 'quiz',
          sessionId: 'x1',
          title: 'T',
          dueAt: NOW - 5 * DAY,
          status,
          points: null,
          max: null,
          pct: null,
          flags: [],
          comment: null,
          updatedAt: 0,
        },
      ]).map((i) => i.missing);
    expect(missing('hidden')).toEqual([true]);
    expect(missing('excluded')).toEqual([false]);
  });
});

describe('completedItems', () => {
  it('keeps the partition order and marks Missing rows', () => {
    const missed = a({
      sessionId: 'm',
      channel: 'ended',
      endedAt: NOW - DAY,
      dueAt: NOW - 2 * DAY,
    });
    const p = partitionLanding([missed], checked(missed, 'not-started'), NOW);
    expect(
      completedItems(p.expired).map((i) => [i.sessionId, i.missing])
    ).toEqual([['m', true]]);
  });
});

describe('a pass on a quiz past its Manual due', () => {
  const closedGate = (studentAccess: Record<string, number>) => ({
    accessMode: 'assessment' as const,
    periodAccess: {
      c1: {
        state: 'closed' as const,
        openAt: null,
        closeAt: NOW - DAY,
        bellPeriodId: null,
        verified: true,
        label: 'P1',
      },
    },
    studentAccess,
    periodKeys: ['c1'],
  });
  const locked = (studentAccess: Record<string, number>) =>
    a({
      sessionId: 'unit6',
      dueAt: NOW - DAY,
      closeAt: NOW - DAY,
      closeIsDueLock: true,
      periodGate: closedGate(studentAccess),
    });

  it('stays open work for the student holding a running pass', () => {
    const row = locked({ kid: NOW + 60_000 });
    const p = partitionLanding([row], checked(row, 'not-started'), NOW, 'kid');
    expect(p.expired).toEqual([]);
    expect(p.work.map((r) => r.state)).toEqual(['missing-open']);
    expect(workAvailability(p.work[0], NOW, 'kid')).toBe('open');
  });

  it('is still expired for a classmate without a pass', () => {
    const row = locked({ kid: NOW + 60_000 });
    const p = partitionLanding([row], checked(row, 'not-started'), NOW, 'pal');
    expect(p.expired.map((r) => r.state)).toEqual(['missing']);
  });

  it('moves a Scheduled close to the pass, for that student only', () => {
    const row = { ...locked({ kid: NOW + 60_000 }), closeIsDueLock: undefined };
    const p = partitionLanding([row], checked(row, 'not-started'), NOW, 'kid');
    expect(p.expired).toEqual([]);
    expect(p.work[0]?.assignment.closeAt).toBe(NOW + 60_000);
    const pal = partitionLanding(
      [row],
      checked(row, 'not-started'),
      NOW,
      'pal'
    );
    expect(pal.expired.map((r) => r.state)).toEqual(['missing']);
  });
});

describe('attempts left (retake rows)', () => {
  const retakeCheck = (row: AssignmentSummary, used: number): TurnInMap => ({
    [row.compositeId]: {
      turnIn: 'turned-in',
      lockedOut: false,
      resultsOverride: null,
      attemptsUsed: used,
    },
  });

  it('keeps a submitted row with attempts left in Assignments', () => {
    const row = a({ attemptLimit: 3 });
    const p = partitionLanding([row], retakeCheck(row, 1), NOW, null);
    expect(p.work).toEqual([
      { assignment: row, state: 'retake', attemptsLeft: 2 },
    ]);
    expect(p.done).toEqual([]);
  });

  it('moves to Completed once no attempts are left or it closes', () => {
    const capped = a({ sessionId: 'capped', attemptLimit: 2 });
    const closed = a({
      sessionId: 'closed',
      attemptLimit: 3,
      closeAt: NOW - DAY,
    });
    const ended = a({ sessionId: 'ended', attemptLimit: 3, channel: 'ended' });
    const checks = {
      ...retakeCheck(capped, 2),
      ...retakeCheck(closed, 1),
      ...retakeCheck(ended, 1),
    };
    const p = partitionLanding([capped, closed, ended], checks, NOW, null);
    expect(p.work).toEqual([]);
    expect(p.done.map((r) => r.state)).toEqual([
      'turned-in',
      'turned-in',
      'turned-in',
    ]);
  });

  it('counts unlimited attempts and skips work that allows one', () => {
    const unlimited = a({ sessionId: 'u', attemptLimit: null });
    const single = a({ sessionId: 's' });
    const blocked = a({ sessionId: 'b', attemptLimit: 3 });
    const checks: TurnInMap = {
      ...retakeCheck(unlimited, 4),
      ...retakeCheck(single, 1),
      [blocked.compositeId]: {
        turnIn: 'turned-in',
        lockedOut: false,
        resultsOverride: null,
        attemptsUsed: 1,
        retakeBlocked: true,
      },
    };
    const p = partitionLanding([unlimited, single, blocked], checks, NOW, null);
    expect(p.work.map((r) => [r.assignment.sessionId, r.attemptsLeft])).toEqual(
      [['u', 'unlimited']]
    );
  });

  it('sorts retake rows after open work and keeps their grade in Gradebook', () => {
    const retake = a({ sessionId: 'r', attemptLimit: 3, dueAt: NOW + DAY });
    const open = a({ sessionId: 'o', dueAt: NOW + 5 * DAY });
    const p = partitionLanding(
      [retake, open],
      retakeCheck(retake, 1),
      NOW,
      null
    );
    expect(p.work.map((r) => r.assignment.sessionId)).toEqual(['o', 'r']);
    const grade = {
      sessionId: 'r',
      kind: 'quiz',
      title: 'T',
      flags: [],
    } as unknown as StudentGradeRow;
    expect(gradebookItems(p, [grade]).map((i) => i.key)).toEqual(['quiz:r']);
    expect(
      upNextRows(p.work, NOW).shown.map((r) => r.assignment.sessionId)
    ).toEqual(['o', 'r']);
  });
});

describe('a new attempt left open', () => {
  const row = a({
    sessionId: 'r',
    gradingState: 'graded',
    attemptLimit: 3,
    dueAt: NOW - DAY,
  });
  const checks: TurnInMap = {
    [row.compositeId]: {
      turnIn: 'turned-in',
      lockedOut: false,
      resultsOverride: null,
      attemptsUsed: 1,
      attemptOpen: true,
    },
  };

  it('reads as in progress, offers no results link and keeps its grade', () => {
    const p = partitionLanding([row], checks, NOW, null);
    expect(p.work.map((r) => r.state)).toEqual(['in-progress']);
    expect(hasResultsReady(p.work[0], checks, NOW)).toBe(false);
    expect(resultsHref(p.work[0])).toBeNull();
    expect(recentResults(p, checks, NOW)).toEqual([]);
    expect(completedWithRetakes(p)).toEqual([]);
    expect(gradebookItems(p, []).map((i) => i.key)).toEqual(['quiz:r']);
  });

  it('leaves a first attempt in progress out of the gradebook', () => {
    const first: TurnInMap = {
      [row.compositeId]: {
        ...checks[row.compositeId],
        turnIn: 'in-progress',
        attemptsUsed: 0,
      },
    };
    const p = partitionLanding([{ ...row, dueAt: NOW + DAY }], first, NOW);
    expect(p.work.map((r) => r.state)).toEqual(['in-progress']);
    expect(gradebookItems(p, [])).toEqual([]);
  });
});

describe('published results shortcuts', () => {
  const retake = a({
    sessionId: 'r',
    gradingState: 'graded',
    attemptLimit: null,
    dueAt: NOW + 2 * DAY,
  });
  const done = a({
    sessionId: 'd',
    gradingState: 'graded',
    channel: 'ended',
    endedAt: NOW - DAY,
    resultsAt: NOW - DAY,
  });
  const old = a({
    sessionId: 'o',
    gradingState: 'graded',
    channel: 'ended',
    endedAt: NOW - 30 * DAY,
    resultsAt: NOW - 20 * DAY,
  });
  const hidden = a({ sessionId: 'h', channel: 'ended', endedAt: NOW - DAY });
  const checks: TurnInMap = {
    ...checked(retake, 'turned-in'),
    ...checked(done, 'turned-in'),
    ...checked(old, 'turned-in'),
    ...checked(hidden, 'turned-in'),
  };
  const p = partitionLanding([retake, done, old, hidden], checks, NOW);

  it('lists recent published results, newest first, with work that has attempts left', () => {
    expect(p.work.map((r) => r.state)).toEqual(['retake']);
    expect(
      recentResults(p, checks, NOW).map((r) => r.assignment.sessionId)
    ).toEqual(['r', 'd']);
    expect(
      recentResults(p, checks, NOW, false).map((r) => r.assignment.sessionId)
    ).toEqual(['d']);
  });

  it('never offers results the student is locked out of, or Writing not yet returned', () => {
    const locked: TurnInMap = {
      ...checks,
      [done.compositeId]: { ...checks[done.compositeId], lockedOut: true },
    };
    const doneRow = p.done.find((r) => r.assignment.sessionId === 'd');
    if (!doneRow) throw new Error('missing done row');
    expect(hasResultsReady(doneRow, checks, NOW)).toBe(true);
    expect(hasResultsReady(doneRow, locked, NOW)).toBe(false);
    const writing = {
      assignment: a({ kind: 'writing', compositeId: 'writing:w' }),
      state: 'turned-in' as const,
    };
    const wChecks: TurnInMap = {
      'writing:w': {
        turnIn: 'turned-in',
        lockedOut: false,
        resultsOverride: null,
      },
    };
    expect(hasResultsReady(writing, wChecks, NOW)).toBe(false);
    wChecks['writing:w'] = { ...wChecks['writing:w'], returned: true };
    expect(hasResultsReady(writing, wChecks, NOW)).toBe(true);
  });

  it('puts work with attempts left on the Completed tab', () => {
    expect(
      completedWithRetakes(p).map((r) => r.assignment.sessionId)
    ).toContain('r');
  });

  it('opens a quiz with attempts left in results-only mode, and never offers results that would start a new attempt', () => {
    const quiz = {
      assignment: a({ openHref: '/quiz?code=AB12' }),
      state: 'retake' as const,
    };
    expect(resultsHref(quiz)).toBe('/quiz?code=AB12&results=1');
    const app = {
      assignment: a({ kind: 'mini-app', openHref: '/miniapp/x' }),
      state: 'retake' as const,
    };
    expect(resultsHref(app)).toBeNull();
    expect(
      hasResultsReady(
        { ...app, assignment: { ...app.assignment, gradingState: 'graded' } },
        {},
        NOW
      )
    ).toBe(false);
  });

  it('hides a returned Writing copy whose results the teacher hid for this student', () => {
    const writing = {
      assignment: a({ kind: 'writing', compositeId: 'writing:w2' }),
      state: 'turned-in' as const,
    };
    const hiddenChecks: TurnInMap = {
      'writing:w2': {
        turnIn: 'turned-in',
        returned: true,
        lockedOut: false,
        resultsOverride: { mode: 'hidden' } as never,
      },
    };
    expect(hasResultsReady(writing, hiddenChecks, NOW)).toBe(false);
  });
});

describe('partitionLanding once the class is closed', () => {
  const gated = (closedAt: number | null) =>
    a({
      sessionId: 's1',
      attemptLimit: 3,
      periodGate: {
        accessMode: 'assessment',
        periodKeys: ['c1'],
        periodAccess: {
          c1: {
            state: 'closed',
            openAt: null,
            closeAt: null,
            closedAt,
            bellPeriodId: null,
            verified: true,
            label: 'P1',
          },
        },
        studentAccess: { back: NOW + DAY },
      },
    });

  it('lists submitted work as submitted, not as another attempt', () => {
    const row = gated(NOW - 1);
    const p = partitionLanding([row], checked(row, 'turned-in'), NOW, 's1');
    expect(p.done.map((r) => r.state)).toEqual(['turned-in']);
    expect(p.work).toEqual([]);
  });

  it('keeps the attempt for a student let back in, or a class not opened yet', () => {
    const closed = gated(NOW - 1);
    const letIn = partitionLanding(
      [closed],
      checked(closed, 'turned-in'),
      NOW,
      'back'
    );
    expect(letIn.work.map((r) => r.state)).toEqual(['retake']);
    const ready = gated(null);
    const waiting = partitionLanding(
      [ready],
      checked(ready, 'turned-in'),
      NOW,
      's1'
    );
    expect(waiting.work.map((r) => r.state)).toEqual(['retake']);
  });
});

describe('the teacher preview and the student page list the same work', () => {
  const mark = (over: Partial<GradebookMark>): GradebookMark => ({
    kind: 'quiz',
    sessionId: 's',
    studentUid: 'u',
    ownerUid: 't',
    editorUids: [],
    rosterIds: ['r'],
    override: null,
    comment: null,
    flags: [],
    suppressedAuto: [],
    publishOverride: null,
    updatedAt: 0,
    ...over,
  });
  interface Case {
    id: string;
    turnIn: 'turned-in' | 'in-progress' | 'not-started';
    dueAt: number;
    closeAt: number | null;
    mark?: Partial<GradebookMark>;
    shown: 'missing' | 'plain' | 'no';
  }
  const cases: Case[] = [
    {
      id: 'later',
      turnIn: 'not-started',
      dueAt: NOW + DAY,
      closeAt: NOW + 2 * DAY,
      shown: 'no',
    },
    {
      id: 'started',
      turnIn: 'in-progress',
      dueAt: NOW + DAY,
      closeAt: NOW + 2 * DAY,
      shown: 'no',
    },
    {
      id: 'late-open',
      turnIn: 'not-started',
      dueAt: NOW - DAY,
      closeAt: NOW + DAY,
      shown: 'no',
    },
    {
      id: 'closed',
      turnIn: 'not-started',
      dueAt: NOW - 2 * DAY,
      closeAt: NOW - DAY,
      shown: 'missing',
    },
    {
      id: 'flag-removed',
      turnIn: 'not-started',
      dueAt: NOW - 3 * DAY,
      closeAt: NOW - DAY,
      mark: { suppressedAuto: ['missing'] },
      shown: 'missing',
    },
    {
      id: 'given-score',
      turnIn: 'not-started',
      dueAt: NOW - 4 * DAY,
      closeAt: NOW - DAY,
      mark: { override: { points: 15, at: 1 } },
      shown: 'missing',
    },
    {
      id: 'excused',
      turnIn: 'not-started',
      dueAt: NOW - 5 * DAY,
      closeAt: NOW - DAY,
      mark: { flags: ['excused'] },
      shown: 'plain',
    },
    {
      id: 'submitted',
      turnIn: 'turned-in',
      dueAt: NOW - 6 * DAY,
      closeAt: NOW - DAY,
      shown: 'plain',
    },
  ];
  const rows = cases.map((c): GradeIndexRow => ({
    kind: 'video-activity',
    sessionId: c.id,
    studentUid: 'u',
    ownerUid: 't',
    editorUids: [],
    rosterIds: ['r'],
    classIds: ['c1'],
    title: `${c.id} - Dec 24, 7:14 AM`,
    studentTitle: c.id,
    rawPct: null,
    points: null,
    max: 25,
    state: c.turnIn === 'turned-in' ? 'awaiting-grade' : 'not-attempted',
    submittedAt: c.turnIn === 'turned-in' ? c.dueAt - 1 : null,
    dueAt: c.dueAt,
    openAt: null,
    closeAt: c.closeAt,
    createdAt: 0,
    attempts: [],
    targetEvidence: [],
    published: true,
    assigned: true,
    ...(c.turnIn === 'not-started' ? { unopened: true as const } : {}),
    updatedAt: 0,
  }));
  const grades = studentGradeRows(
    buildStudentGradesPreview({
      rows,
      marksBySession: Object.fromEntries(
        cases.flatMap((c) =>
          c.mark
            ? [
                [
                  c.id,
                  mark({
                    ...c.mark,
                    kind: 'video-activity',
                    sessionId: c.id,
                  }),
                ],
              ]
            : []
        )
      ),
      columnsBySession: {},
      settings: DEFAULT_GRADEBOOK_SETTINGS,
      scale: DEFAULT_PROFICIENCY_SCALE,
      now: NOW,
    })
  );
  const view = (items: ReturnType<typeof gradebookItems>) =>
    items.map((i) => ({
      id: i.sessionId,
      title: i.title,
      missing: i.missing,
      status: i.grade?.status ?? null,
      points: i.grade?.points ?? null,
    }));

  it('matches item for item', () => {
    const listed = cases.map((c) =>
      a({
        kind: 'video-activity',
        compositeId: `video-activity:${c.id}`,
        sessionId: c.id,
        title: c.id,
        dueAt: c.dueAt,
        closeAt: c.closeAt ?? undefined,
      })
    );
    const checks = Object.assign(
      {},
      ...listed.map((row, i) => checked(row, cases[i].turnIn))
    ) as TurnInMap;
    const real = view(
      gradebookItems(partitionLanding(listed, checks, NOW), grades)
    );
    const preview = view(
      gradebookItems(EMPTY_LANDING, grades, previewedWork(rows, NOW))
    );
    expect(preview).toEqual(real);
    expect(preview.map((i) => [i.id, i.missing])).toEqual(
      cases
        .filter((c) => c.shown !== 'no')
        .sort(
          (x, y) =>
            Number(y.shown === 'missing') - Number(x.shown === 'missing') ||
            y.dueAt - x.dueAt
        )
        .map((c) => [c.id, c.shown === 'missing'])
    );
  });
});

describe('a quiz follows the session pass and own Opens', () => {
  const HOUR = 3_600_000;
  const OPENS = NOW + 3 * HOUR;
  const classRow = (state: 'open' | 'closed') => ({
    state,
    openAt: null,
    closeAt: null,
    closedAt: state === 'closed' ? NOW - HOUR : null,
    bellPeriodId: null,
    verified: true,
    label: 'P1',
  });
  const quiz = (
    state: 'open' | 'closed',
    gate: Partial<NonNullable<AssignmentSummary['periodGate']>>,
    over: Partial<AssignmentSummary> = {}
  ) =>
    a({
      openAt: OPENS,
      runOpenAt: null,
      periodGate: {
        periodAccess: { c1: classRow(state) },
        periodKeys: ['c1'],
        ...gate,
      },
      ...over,
    });
  const mark = { studentOwnTimes: { u: { openAt: OPENS } } };
  const taken = { ownTimesTaken: { u: OPENS } };
  const shown = (row: AssignmentSummary) => {
    const [r] = partitionLanding([row], {}, NOW, 'u').work;
    return [
      r.state,
      workAvailability(r, NOW, 'u'),
      r.assignment.openAt,
    ] as const;
  };

  it('opens during a Let in and locks again after it', () => {
    const letIn = (until: number) =>
      quiz('closed', { ...mark, studentAccess: { u: until } });
    expect(shown(letIn(NOW + HOUR))).toEqual(['open', 'open', undefined]);
    expect(shown(letIn(NOW - 1))).toEqual(['upcoming', 'locked', OPENS]);
  });

  it('follows the class once the teacher clears the time', () => {
    expect(shown(quiz('open', taken))).toEqual(['open', 'open', undefined]);
    expect(shown(quiz('closed', taken))).toEqual(['open', 'locked', undefined]);
    expect(shown(quiz('open', { ...taken, ...mark }))[2]).toBe(OPENS);
    expect(shown(quiz('open', mark))).toEqual(['upcoming', 'locked', OPENS]);
  });

  it('shows the monitor time when it comes first', () => {
    const gate = {
      ...mark,
      studentAccess: { u: NOW + 2 * HOUR },
      studentAccessFrom: { u: NOW + HOUR },
    };
    expect(shown(quiz('closed', gate))[2]).toBe(NOW + HOUR);
  });

  it('waits for the whole quiz to open when only the Closes is their own', () => {
    const gate = {
      studentOwnTimes: { u: { withClass: true as const } },
      studentAccess: { u: OPENS + 2 * HOUR },
      studentAccessFrom: { u: OPENS + HOUR },
    };
    const row = quiz('closed', gate, { runOpenAt: OPENS });
    expect(shown(row)).toEqual(['upcoming', 'locked', OPENS]);
    const closed = { ...gate, studentAccessFrom: { u: NOW - HOUR } };
    const past = quiz('closed', closed, {
      openAt: undefined,
      closeAt: OPENS + 2 * HOUR,
    });
    expect(shown(past)).toEqual(['open', 'open', undefined]);
  });

  it('keeps the opening time of the whole quiz', () => {
    const run = quiz('open', {}, { runOpenAt: undefined });
    expect(shown(run)).toEqual(['upcoming', 'locked', OPENS]);
    expect(shown(quiz('open', taken, { runOpenAt: NOW + HOUR }))[2]).toBe(
      NOW + HOUR
    );
  });

  it('uses the close of the whole quiz once the own times are gone', () => {
    const own = { openAt: NOW - 3 * HOUR, closeAt: NOW - HOUR };
    const past = (
      gate: Parameters<typeof quiz>[1],
      over: Partial<AssignmentSummary> = {}
    ) => {
      const row = quiz('open', gate, {
        ...own,
        override: own,
        runCloseAt: null,
        dueAt: NOW - 2 * HOUR,
        ...over,
      });
      const p = partitionLanding([row], checked(row, 'not-started'), NOW, 'u');
      return [...p.work, ...p.expired].map((r) => [
        r.state,
        r.assignment.closeAt,
      ]);
    };
    const gone = { ownTimesTaken: { u: own.openAt } };
    expect(past(gone)).toEqual([['missing-open', undefined]]);
    expect(past(gone, { runCloseAt: NOW + HOUR })).toEqual([
      ['missing-open', NOW + HOUR],
    ]);
    const kept = [['missing', own.closeAt]];
    expect(past({})).toEqual(kept);
    expect(past({ ownTimesTaken: { u: own.openAt - HOUR } })).toEqual(kept);
    expect(past({ studentOwnTimes: { u: { openAt: own.openAt } } })).toEqual(
      kept
    );
    expect(
      past({
        studentAccess: { u: own.closeAt },
        studentAccessFrom: { u: own.openAt },
      })
    ).toEqual(kept);
    expect(past({}, { override: { closeAt: own.closeAt } })).toEqual(kept);
  });

  it('drops a removed Closes that had no Opens of its own', () => {
    const closeAt = NOW + 2 * HOUR;
    const seen = (
      gate: Parameters<typeof quiz>[1],
      openAt?: number
    ): number | undefined =>
      withPassWindow(
        quiz('open', gate, {
          openAt,
          closeAt,
          override: { closeAt },
          runCloseAt: NOW + HOUR,
        }),
        'u',
        NOW
      ).closeAt;
    const gone = { ownTimesTaken: { u: 0 } };
    expect(seen(gone)).toBe(NOW + HOUR);
    expect(seen(gone, NOW - HOUR)).toBe(NOW + HOUR);
    expect(seen({})).toBe(closeAt);
    expect(seen({ ownTimesTaken: { v: 0 } })).toBe(closeAt);
    const mark = { studentOwnTimes: { u: { withClass: true as const } } };
    expect(seen({ ...gone, ...mark })).toBe(closeAt);
  });

  it('knows the restored close is a locked due date', () => {
    const own = { openAt: NOW - 3 * HOUR, closeAt: NOW - HOUR };
    const row = withPointer(
      quiz(
        'closed',
        {
          ownTimesTaken: { u: own.openAt },
          studentAccess: { u: NOW + HOUR },
        },
        { openAt: undefined, closeAt: NOW - 2 * HOUR, closeIsDueLock: true }
      ),
      { classId: 'c1', ...own, override: own },
      new Set(['c1'])
    );
    expect(withPassWindow(row, 'other', NOW)).toMatchObject({
      closeAt: own.closeAt,
    });
    const after = withPassWindow(row, 'u', NOW);
    expect(after.closeAt).toBeUndefined();
    const ended = {
      ...row,
      periodGate: { ...row.periodGate, studentAccess: {} },
    } as AssignmentSummary;
    expect(withPassWindow(ended, 'u', NOW)).toMatchObject({
      closeAt: NOW - 2 * HOUR,
      closeIsDueLock: true,
    });
  });

  it.each([
    ['runs on student times', { studentTimes: true }],
    ['was assigned before the marks', {}],
    ['has no class for the student', { periodKeys: [] }],
  ])('keeps the own times of a quiz that %s', (_, gate) => {
    expect(shown(quiz('open', gate))).toEqual(['upcoming', 'locked', OPENS]);
    expect(shown(quiz('closed', gate))[2]).toBe(OPENS);
    const letIn = quiz('closed', { ...gate, studentAccess: { u: NOW + HOUR } });
    expect(shown(letIn)).toEqual(['open', 'open', undefined]);
    const own = { openAt: NOW - 3 * HOUR, closeAt: NOW - HOUR };
    const over = quiz('open', gate, {
      ...own,
      override: own,
      runCloseAt: null,
    });
    const p = partitionLanding([over], checked(over, 'not-started'), NOW, 'u');
    expect([...p.work, ...p.expired].map((r) => r.assignment.closeAt)).toEqual([
      own.closeAt,
    ]);
  });

  it('leaves the other kinds as they were', () => {
    const video = quiz('open', {}, { kind: 'video-activity' });
    expect(shown(video)).toEqual(['upcoming', 'locked', OPENS]);
  });
});
