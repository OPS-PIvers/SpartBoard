import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpecialistScheduleConfig } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { SpecialistScheduleWidget } from './SpecialistScheduleWidget';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: () => false,
    selectedBuildings: [],
    featurePermissions: [],
  }),
}));

const config: Partial<SpecialistScheduleConfig> = {
  cycleDays: [1, 2, 3, 4, 5, 6].map((dayNumber) => ({
    dayNumber,
    items: [
      { id: 'music', startTime: '09:00', endTime: '09:30', task: 'Music' },
    ],
  })),
  recurringItems: [
    {
      id: 'lunch',
      startTime: '12:00',
      endTime: '12:30',
      task: 'Lunch',
      type: 'daily',
    },
  ],
};

const show = (value = config, options = {}) =>
  renderOnBoard<Partial<SpecialistScheduleConfig>>(
    SpecialistScheduleWidget,
    { type: 'specialist-schedule', config: value },
    options
  );
const done = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Specialist Schedule edited on the widget', () => {
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-04T08:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it.each([{ selected: false }, { flag: false }, { readOnly: true }])(
    'shows no edit controls with %j',
    (options) => {
      show(config, options);
      expect(screen.queryByRole('button', { name: /Edit item/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Add item/i })).toBeNull();
    }
  );

  it('edits a daily item where it lives', () => {
    const board = show();
    fireEvent.click(screen.getByRole('button', { name: /Edit item: Lunch/i }));
    expect(screen.getByText('Shows on: Every day')).toBeVisible();
    type(/Activity/, 'Lunch B');
    done();
    expect(board.config().recurringItems).toEqual([
      expect.objectContaining({ id: 'lunch', task: 'Lunch B', type: 'daily' }),
    ]);
    expect(board.config().cycleDays).toEqual(config.cycleDays);
  });

  it('adds a weekly item by default when there is no school', () => {
    const board = show();
    fireEvent.click(screen.getByRole('button', { name: /Add item/i }));
    type(/Activity/, 'Club');
    type('Start time', '14:00');
    done();
    expect(board.config().recurringItems?.at(-1)).toMatchObject({
      task: 'Club',
      type: 'weekly',
      dayOfWeek: 6,
    });
  });

  it('asks for a start time before it adds an item', () => {
    const board = show();
    fireEvent.click(screen.getByRole('button', { name: /Add item/i }));
    type(/Activity/, 'Club');
    done();
    expect(screen.getByText('Enter a start time.')).toBeVisible();
    expect(board.updateWidget).not.toHaveBeenCalled();
  });
});
