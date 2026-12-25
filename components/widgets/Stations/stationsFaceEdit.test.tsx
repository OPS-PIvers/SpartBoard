import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StationsConfig, WidgetData } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { StationsWidget } from './Widget';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false }),
}));
vi.mock('@/hooks/useRosterGroupsIntegrationSettings', () => ({
  useRosterGroupsIntegrationSettings: () => ({ enabled: false }),
}));

const STATIONS: StationsConfig['stations'] = [
  { id: 'b', title: 'Writing', color: '#222222', order: 1, maxStudents: 4 },
  { id: 'a', title: 'Reading', color: '#111111', order: 0 },
];

const show = (
  stations = STATIONS,
  options = {},
  extra: Pick<Partial<WidgetData>, 'isLocked'> = {}
) =>
  renderOnBoard<Partial<StationsConfig>>(
    StationsWidget,
    {
      type: 'stations',
      config: { rosterMode: 'custom', stations, assignments: { Ann: 'a' } },
      ...extra,
    },
    options
  );

const done = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));

describe('Stations edited on the widget', () => {
  it('shows edit controls only while selected', () => {
    show(STATIONS, { selected: false });
    expect(screen.queryByRole('button', { name: /Edit station/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add station' })).toBeNull();
  });

  it.each([
    ['locked', {}, { isLocked: true }],
    ['view-only', { readOnly: true }, {}],
    ['switched off', { flag: false }, {}],
  ])('adds nothing to an empty widget when %s', (_name, options, extra) => {
    show([], options, extra);
    expect(screen.queryByRole('button', { name: 'Add station' })).toBeNull();
    expect(screen.getByText('Flip to add your first station.')).toBeVisible();
  });

  it('adds the first station without selecting the widget', () => {
    const board = show([], { selected: false });
    fireEvent.click(screen.getByRole('button', { name: 'Add station' }));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Listening' },
    });
    fireEvent.change(screen.getByLabelText('Max students'), {
      target: { value: '3' },
    });
    done();
    expect(board.config().stations).toEqual([
      expect.objectContaining({ title: 'Listening', order: 0, maxStudents: 3 }),
    ]);
  });

  it('edits one station and clears its limit', () => {
    const board = show();
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit station: Writing' })
    );
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Drafting' },
    });
    fireEvent.change(screen.getByLabelText('Max students'), {
      target: { value: '' },
    });
    done();
    expect(board.config().stations).toEqual([
      { id: 'a', title: 'Reading', color: '#111111', order: 0 },
      { id: 'b', title: 'Drafting', color: '#222222', order: 1 },
    ]);
  });

  it('puts a deleted station back in place with its students', () => {
    const board = show();
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit station: Reading' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(board.config().stations?.map((s) => s.id)).toEqual(['b']);
    board.undo();
    expect(board.config().stations?.map((s) => s.id)).toEqual(['a', 'b']);
    expect(board.config().assignments).toEqual({ Ann: 'a' });
  });
});
