import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduleConfig, ScheduleItem } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { ScheduleWidget } from './ScheduleWidget';
import { insertByTime, replaceByTime } from './useScheduleFaceEdit';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: () => false,
    selectedBuildings: [],
    featurePermissions: [],
  }),
}));
vi.mock('@/hooks/useFeaturePermissions', () => ({
  useFeaturePermissions: () => ({
    subscribeToPermission: () => () => undefined,
  }),
}));

const MONDAY = new Date('2026-04-06T07:00:00');

const item = (
  id: string,
  startTime: string,
  extra: Partial<ScheduleItem> = {}
): ScheduleItem => ({
  id,
  task: id,
  startTime,
  endTime: '',
  mode: 'clock',
  ...extra,
});

const weekdays: ScheduleConfig['schedules'] = [
  {
    id: 's1',
    name: 'Mon and Wed',
    days: [3, 1],
    items: [
      item('Math', '09:00'),
      item('Art', '10:00'),
      item('Old trip', '11:00', { oneOffDate: '2026-04-01' }),
    ],
  },
  { id: 's2', name: 'Tue', days: [2], items: [item('Gym', '09:00')] },
];

const show = (config: Partial<ScheduleConfig>, options = {}) =>
  renderOnBoard<Partial<ScheduleConfig>>(
    ScheduleWidget,
    { type: 'schedule', config },
    options
  );
const done = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Schedule edited on the widget', () => {
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(MONDAY);
  });
  afterEach(() => vi.useRealTimers());

  it.each([{ selected: false }, { flag: false }, { readOnly: true }])(
    'shows no edit controls with %j',
    (options) => {
      show({ schedules: weekdays }, options);
      expect(screen.getByText('Math')).toBeVisible();
      expect(screen.queryByRole('button', { name: /Edit event/ })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Add event' })).toBeNull();
    }
  );

  it("edits today's schedule and names the days it runs", () => {
    const board = show({ schedules: weekdays });
    fireEvent.click(screen.getByRole('button', { name: 'Edit event: Math' }));
    expect(screen.getByText('Shows on: Monday, Wednesday')).toBeVisible();
    type('Event name', 'Algebra');
    done();
    const [first, second] = board.config().schedules ?? [];
    expect(first.items.map((i) => i.task)).toEqual(['Algebra', 'Art']);
    expect(second).toBe(weekdays?.[1]);
  });

  it('adds an event for today only, in time order', () => {
    const board = show({ schedules: weekdays });
    fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
    type('Event name', 'Assembly');
    type('Start time', '09:30');
    fireEvent.click(screen.getByRole('checkbox'));
    done();
    const items = board.config().schedules?.[0].items ?? [];
    expect(items.map((i) => i.task)).toEqual(['Math', 'Assembly', 'Art']);
    expect(items[1].oneOffDate).toBe('2026-04-06');
  });

  it('edits items saved without an id in an old schedule', () => {
    const legacy = [
      { task: 'Bell work', time: '08:00' },
      { task: 'Reading', time: '09:00' },
    ] as unknown as ScheduleItem[];
    const board = show({ items: legacy });
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit event: Reading' })
    );
    type('Start time', '09:15');
    done();
    expect(board.config().items?.[1]).toMatchObject({
      task: 'Reading',
      time: '09:15',
      startTime: '09:15',
    });
  });

  it('restores a deleted event in its place', () => {
    const board = show({ schedules: weekdays });
    fireEvent.click(screen.getByRole('button', { name: 'Edit event: Math' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(board.config().schedules?.[0].items.map((i) => i.id)).toEqual([
      'Art',
    ]);
    board.undo();
    expect(board.config().schedules?.[0].items.map((i) => i.id)).toEqual([
      'Math',
      'Art',
    ]);
  });

  it('offers no Add on a day with no schedule', () => {
    show({
      schedules: weekdays?.map((s, i) => ({ ...s, days: [i + 2] })),
    });
    expect(screen.queryByRole('button', { name: 'Add event' })).toBeNull();
  });
});

describe('event order', () => {
  const a = { ...item('a', '09:00'), id: 'a' };
  const b = { ...item('b', '10:00'), id: 'b' };
  const c = { ...item('c', '11:00'), id: 'c' };

  it('keeps a hand-ordered list as it is', () => {
    const late = { ...a, startTime: '12:00' };
    expect(replaceByTime([b, a, c], late).map((i) => i.id)).toEqual([
      'b',
      'a',
      'c',
    ]);
    expect(insertByTime([c, a], b).map((i) => i.id)).toEqual(['c', 'a', 'b']);
  });

  it('moves an event whose start time changed', () => {
    const late = { ...a, startTime: '10:30' };
    expect(replaceByTime([a, b, c], late).map((i) => i.id)).toEqual([
      'b',
      'a',
      'c',
    ]);
  });
});
