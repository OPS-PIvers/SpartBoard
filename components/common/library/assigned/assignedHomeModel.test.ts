import { describe, expect, it } from 'vitest';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import {
  activeRows,
  canDismiss,
  classLine,
  homeSteps,
  nextStep,
  toFinish,
  type HomeRow,
} from './assignedHomeModel';

const NOW = new Date(2026, 11, 3, 9, 30).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const cls = (
  key: string,
  over: Partial<AssignedClass> = {}
): AssignedClass => ({
  key,
  label: key,
  status: 'open',
  closedBy: null,
  closedAt: null,
  closesAt: null,
  opensAt: null,
  inSession: false,
  leftOpenSince: null,
  openPastBell: false,
  bellRangAt: null,
  started: 0,
  submitted: 0,
  total: null,
  toGrade: null,
  avgPct: null,
  ...over,
});
const leftOpen = {
  openPastBell: true,
  leftOpenSince: NOW - 2 * HOUR,
  bellRangAt: NOW - HOUR,
};

const row = (
  id: string,
  classes: AssignedClass[],
  over: Partial<AssignedStatus> = {},
  createdAt = NOW - 2 * HOUR
): HomeRow => ({
  id,
  assignment: { createdAt },
  status: {
    id,
    createdAt,
    bucket: 'active',
    legacyDone: false,
    movedToDone: false,
    singleLine: false,
    classes,
    grading: 'no-scores',
    line: { kind: 'grading-unknown' },
    action: { kind: 'results', classKey: null, classLabel: null },
    sortKey: { group: 0, at: 0 },
    countsKnown: true,
    ...over,
  },
});
const closed = (key: string, closedAt = NOW - HOUR) =>
  cls(key, { status: 'closed', closedAt });

describe('activeRows', () => {
  const ids = (rows: HomeRow[]) => activeRows(rows, NOW).map((r) => r.id);
  it('lists each assignment once, whatever its classes are doing', () => {
    const rows = [
      row('new', [cls('P1', { status: 'ready' }), closed('P2')]),
      row('done', [closed('P1'), closed('P2')]),
      row('live', [cls('P1'), cls('P2', { status: 'ready' })]),
      row('paused', [cls('P1', { status: 'paused' })]),
    ];
    expect(ids(rows)).toEqual(['live', 'paused', 'new']);
  });
  it('drops one never opened after 30 days, but keeps a scheduled one', () => {
    const old = NOW - 31 * DAY;
    expect(ids([row('a', [cls('P1', { status: 'ready' })], {}, old)])).toEqual(
      []
    );
    expect(
      ids([row('a', [cls('P1', { status: 'scheduled' })], {}, old)])
    ).toEqual(['a']);
  });
});

describe('toFinish', () => {
  const grade = { grading: 'needs-grading' } as const;
  const publish = { grading: 'scores-unpublished' } as const;
  it('asks for grading before publishing, and only once classes close', () => {
    expect(nextStep(row('a', [closed('P1')], grade).status)).toBe('grade');
    expect(nextStep(row('a', [closed('P1')], publish).status)).toBe('publish');
    expect(nextStep(row('a', [closed('P1'), cls('P2')], grade).status)).toBe(
      null
    );
    const waiting = [closed('P1'), cls('P2', { status: 'ready' })];
    expect(nextStep(row('a', waiting, grade).status)).toBe('grade');
    expect(nextStep(row('a', waiting, publish).status)).toBeNull();
  });
  it('waits to publish while students are scheduled', () => {
    const s = row('a', [closed('P1')], {
      ...publish,
      line: { kind: 'students-scheduled', students: [] },
    }).status;
    expect(nextStep(s)).toBeNull();
    expect(canDismiss(s)).toBe(false);
  });
  it('drops work older than 30 days or dismissed, newest first', () => {
    const rows = [
      row('old', [closed('P1', NOW - 31 * DAY)], publish, NOW - 40 * DAY),
      row('done', [closed('P1')], { ...publish, movedToDone: true }),
      row('a', [closed('P1', NOW - 2 * DAY)], publish, NOW - 3 * DAY),
      row('b', [closed('P1', NOW - DAY)], grade, NOW - 5 * DAY),
    ];
    expect(toFinish(rows, NOW).map((r) => r.id)).toEqual(['b', 'a']);
  });
  it('never repeats an assignment that is still active', () => {
    const waiting = [closed('P1'), cls('P2', { status: 'ready' })];
    expect(toFinish([row('a', waiting, grade)], NOW)).toEqual([]);
  });
});

describe('homeSteps', () => {
  const steps = (s: AssignedStatus, grades = true, publishes = true) =>
    homeSteps(s, { take: 'Take quiz', grades, publishes, count: 2 }).map(
      (x) => `${x.label}:${x.state}`
    );
  it('checks off each step in order', () => {
    const at = (g: AssignedStatus['grading'], c = closed('P1')) =>
      steps(row('a', [c], { grading: g }).status);
    expect(at('unknown', cls('P1'))[0]).toBe('Take quiz:current');
    expect(at('needs-grading')).toEqual([
      'Take quiz:done',
      'Grade:current',
      'Publish scores:later',
    ]);
    expect(at('scores-unpublished')[2]).toBe('Publish scores:current');
    expect(at('scores-published')).toEqual([
      'Take quiz:done',
      'Grade:done',
      'Publish scores:done',
    ]);
  });
  it('shows only the steps a type has', () => {
    const s = row('a', [closed('P1')]).status;
    expect(steps(s, false, false)).toEqual(['Take quiz:done']);
    const shared = row('a', [cls('P1')], {
      line: { kind: 'view-only', closed: false },
    }).status;
    expect(steps(shared)).toEqual(['Take quiz:current']);
  });
});

describe('words', () => {
  it('says Still open after the bell, and hides counts not loaded yet', () => {
    const c = cls('P1', { submitted: 3, total: 9 });
    expect(classLine(c, NOW, true).text).toBe('Open · 3 of 9 submitted');
    expect(classLine(c, NOW, false).text).toBe('Open');
    expect(classLine({ ...c, ...leftOpen }, NOW, true)).toEqual({
      text: 'Still open · 3 of 9 submitted',
      tone: 'attention',
    });
  });
});
