import { describe, expect, it } from 'vitest';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import {
  classMain,
  classMenuKinds,
  classTiming,
  defaultClass,
  orderClasses,
  splitRank,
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
  submitted: 3,
  total: 28,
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

  it('makes Close the main button once the bell has rung', () => {
    const late = cls({ openPastBell: true });
    expect(classMain(late, status([])).label).toBe('Close Period 2');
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

  it('ranks open work first and finished work last', () => {
    expect(splitRank(status([cls()]))).toBe(0);
    expect(
      splitRank(
        status([cls({ status: 'closed' })], {
          grading: 'needs-grading',
        })
      )
    ).toBe(1);
    expect(splitRank(status([cls({ status: 'scheduled' })]))).toBe(2);
    expect(splitRank(status([cls({ status: 'closed' })]))).toBe(3);
  });
});
