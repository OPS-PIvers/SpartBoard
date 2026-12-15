import { describe, expect, it } from 'vitest';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import {
  classMain,
  classMenuKinds,
  classProgress,
  classTiming,
  defaultClass,
  matchesShow,
  orderClasses,
  type SplitClass,
} from './assignedSplitModel';

const NOW = new Date(2026, 11, 3, 9, 30).getTime();
const HOUR = 3_600_000;
const cls = (over: Partial<AssignedClass> = {}): AssignedClass => ({
  key: 'P2',
  label: 'Period 2',
  status: 'open',
  closedBy: null,
  closedAt: null,
  closesAt: null,
  opensAt: null,
  inSession: false,
  leftOpenSince: null,
  openPastBell: false,
  bellRangAt: null,
  started: 7,
  submitted: 3,
  total: 28,
  toGrade: null,
  avgPct: null,
  ...over,
});
const status = (
  classes: AssignedClass[],
  over: Partial<AssignedStatus> = {}
): AssignedStatus =>
  ({
    classes,
    singleLine: false,
    grading: 'none',
    bucket: 'active',
    ...over,
  }) as unknown as AssignedStatus;

describe('classMain', () => {
  it('gives each class one main button by its status', () => {
    expect(classMain(cls(), status([])).label).toBe('Monitor');
    expect(classMain(cls({ status: 'paused' }), status([])).label).toBe(
      'Resume'
    );
    expect(classMain(cls({ status: 'ready' }), status([])).label).toBe('Open');
    expect(classMain(cls({ status: 'scheduled' }), status([])).label).toBe(
      'Open now'
    );
    expect(classMain(cls({ status: 'closed' }), status([])).label).toBe(
      'Results'
    );
    expect(
      classMain(
        cls({ status: 'closed' }),
        status([], { grading: 'needs-grading' })
      ).kind
    ).toBe('grade');
  });

  it('fills only what needs the teacher now', () => {
    expect(classMain(cls(), status([])).tone).toBe('outline');
    expect(classMain(cls({ status: 'paused' }), status([])).tone).toBe('warn');
    expect(
      classMain(
        cls({ status: 'closed' }),
        status([], { grading: 'needs-grading' })
      ).tone
    ).toBe('primary');
  });

  it('makes Close the main button once the bell has rung', () => {
    const late = cls({ openPastBell: true });
    expect(classMain(late, status([]))).toMatchObject({
      label: 'Close',
      tone: 'warn',
    });
    expect(classMenuKinds(late)).toEqual(['monitor', 'pause']);
    expect(classMenuKinds(cls())).toEqual(['close', 'pause']);
  });
});

describe('class list', () => {
  const bell = (h: number): SplitClass['bell'] => ({
    openAt: new Date(2026, 11, 3, h).getTime(),
    closeAt: new Date(2026, 11, 3, h, 50).getTime(),
  });
  const list: SplitClass[] = [
    { id: 'c', label: 'Study Hall', bell: null },
    { id: 'b', label: 'Period 3', bell: bell(10) },
    { id: 'a', label: 'Period 1', bell: bell(8) },
    { id: 'n', label: 'Period 2', bell: bell(9) },
  ];

  it('orders by today’s bell, then by name', () => {
    expect(orderClasses(list).map((c) => c.id)).toEqual(['a', 'n', 'b', 'c']);
  });

  it('picks the class in session, else the next one', () => {
    const ordered = orderClasses(list);
    expect(defaultClass(ordered, NOW)).toBe('n');
    expect(defaultClass(ordered, NOW + HOUR / 2)).toBe('b');
    expect(classTiming(ordered[0], NOW)).toEqual({
      kind: 'ended',
      text: 'Ended',
    });
    expect(classTiming(ordered[1], NOW).kind).toBe('now');
  });

  it('filters by Show without reordering', () => {
    const open = status([cls()]);
    const grade = status([cls({ status: 'closed' })], {
      grading: 'needs-grading',
    });
    expect(matchesShow(open, 'open')).toBe(true);
    expect(matchesShow(grade, 'open')).toBe(false);
    expect(matchesShow(grade, 'grade')).toBe(true);
    expect(matchesShow(open, 'all')).toBe(true);
  });
});

describe('classProgress', () => {
  it('splits submitted, working and not started', () => {
    expect(classProgress(cls(), NOW)).toMatchObject({
      kind: 'bar',
      submitted: 3,
      working: 4,
      notStarted: 21,
    });
  });

  it('shows timing before a class opens', () => {
    expect(
      classProgress(cls({ status: 'scheduled', opensAt: NOW + HOUR }), NOW)
    ).toMatchObject({ kind: 'text' });
    expect(classProgress(cls({ status: 'ready' }), NOW)).toEqual({
      kind: 'none',
    });
  });

  it('carries grading for a closed class', () => {
    expect(
      classProgress(cls({ status: 'closed', toGrade: 2, avgPct: 81 }), NOW)
    ).toMatchObject({ closed: true, toGrade: 2, avgPct: 81 });
  });
});
