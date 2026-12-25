import { describe, expect, it } from 'vitest';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import {
  assignedDateLabel,
  homeLine,
  nextStep,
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

const text = (classes: AssignedClass[], over: Partial<AssignedStatus> = {}) =>
  homeLine(row('a', classes, over).status, NOW).text;
const ready = (key: string) => cls(key, { status: 'ready' });
const grade: Partial<AssignedStatus> = {
  grading: 'needs-grading',
  line: { kind: 'needs-grading', count: 12 },
};
const publish: Partial<AssignedStatus> = { grading: 'scores-unpublished' };

describe('nextStep', () => {
  const step = (classes: AssignedClass[], over: Partial<AssignedStatus>) =>
    nextStep(row('a', classes, over).status);
  it('asks for grading before publishing, and only once classes close', () => {
    expect(step([closed('P1')], grade)).toBe('grade');
    expect(step([closed('P1')], publish)).toBe('publish');
    expect(step([closed('P1'), cls('P2')], grade)).toBeNull();
    expect(step([closed('P1'), ready('P2')], grade)).toBe('grade');
    expect(step([closed('P1'), ready('P2')], publish)).toBeNull();
  });
  it('waits to publish while students are scheduled', () => {
    expect(
      step([closed('P1')], {
        ...publish,
        line: { kind: 'students-scheduled', students: [] },
      })
    ).toBeNull();
  });
});

describe('homeLine', () => {
  it('says where an assignment is open or paused', () => {
    expect(text([closed('Period 1'), cls('Period 2')])).toBe(
      'Open in Period 2'
    );
    expect(text([cls('Period 1'), cls('Period 2'), ready('Period 5')])).toBe(
      'Open in Periods 1 and 2'
    );
    expect(text([cls('A'), cls('B'), cls('C'), cls('D')])).toBe(
      'Open in 4 classes'
    );
    expect(text([cls('')])).toBe('Open');
    expect(text([cls('Period 2', { status: 'paused' }), ready('X')])).toBe(
      'Paused in Period 2'
    );
  });
  it('flags a class left open past its bell first', () => {
    const line = homeLine(
      row('a', [cls('Period 1', leftOpen), cls('Period 2')]).status,
      NOW
    );
    expect(line).toEqual({
      text: 'Still open in Period 1',
      tone: 'attention',
    });
  });
  it('says what is left once classes close', () => {
    expect(text([closed('P1')], grade)).toBe('12 students to grade');
    expect(text([closed('P1')], publish)).toBe('Scores not published');
    expect(text([closed('P1')], { grading: 'scores-published' })).toBe(
      'Scores published'
    );
    expect(text([closed('P1')], { ...grade, movedToDone: true })).toBe(
      'Closed'
    );
  });
  it('says what has not opened yet', () => {
    expect(text([ready('P1'), ready('P2')])).toBe('Not opened');
    expect(text([closed('Period 1'), ready('Period 2')])).toBe(
      'Not opened in Period 2'
    );
    const at = NOW + 2 * HOUR;
    const timed = cls('Period 3', { status: 'scheduled', opensAt: at });
    expect(text([timed])).toMatch(/^Opens /);
    expect(text([timed, ready('Period 4')])).toMatch(/^Period 3 opens /);
  });
  it('covers paper, shared links and scheduled students', () => {
    expect(text([cls('P1', { submitted: 3 })], { onPaper: true })).toBe(
      'On paper · 3 submitted'
    );
    expect(
      text([cls('P1')], { line: { kind: 'view-only', closed: false } })
    ).toBe('Link shared');
    expect(
      text([closed('P1')], { line: { kind: 'view-only', closed: true } })
    ).toBe('Closed');
  });
});

describe('assignedDateLabel', () => {
  it('names today and yesterday, then the date', () => {
    expect(assignedDateLabel(NOW - HOUR, NOW)).toBe('Today');
    expect(assignedDateLabel(NOW - DAY, NOW)).toBe('Yesterday');
    expect(assignedDateLabel(NOW - 5 * DAY, NOW)).toMatch(/28/);
  });
});
