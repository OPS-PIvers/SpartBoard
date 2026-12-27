import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CountdownConfig } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { CountdownWidget } from './Widget';
import { formatStoredDate } from './utils';

const show = (config: Partial<CountdownConfig> = {}, options = {}) =>
  renderOnBoard<Partial<CountdownConfig>>(
    CountdownWidget,
    {
      type: 'countdown',
      config: {
        title: 'Field Trip',
        startDate: '2026-04-03T12:00:00.000Z',
        eventDate: '2026-04-06T12:00:00.000Z',
        viewMode: 'number',
        ...config,
      },
    },
    options
  );

const openTitle = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Edit title/ }));
  return screen.getByRole('textbox', { name: 'Event title' });
};

describe('Countdown edited on the widget', () => {
  it.each([{ selected: false }, { flag: false }, { readOnly: true }])(
    'is plain text with %j',
    (options) => {
      show({}, options);
      expect(screen.getByText('Field Trip')).toBeVisible();
      expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
    }
  );

  it.each(['number', 'grid'] as const)(
    'saves the title typed in the %s view',
    (viewMode) => {
      const board = show({ viewMode });
      const box = openTitle();
      fireEvent.change(box, { target: { value: 'Concert' } });
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(board.config().title).toBe('Concert');
    }
  );

  it('keeps a title being typed when the widget loses its selection', () => {
    const board = show();
    const box = openTitle();
    fireEvent.change(box, { target: { value: 'Concert' } });
    board.setSelected(false);
    fireEvent.blur(screen.getByRole('textbox', { name: 'Event title' }));
    expect(board.config().title).toBe('Concert');
  });

  it('drops the typed title on Escape', () => {
    const board = show();
    const box = openTitle();
    fireEvent.change(box, { target: { value: 'Concert' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(board.updateWidget).not.toHaveBeenCalled();
    expect(screen.getByText('Field Trip')).toBeVisible();
  });

  it('changes only the date that was edited', () => {
    const board = show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit countdown' }));
    fireEvent.change(screen.getByLabelText('Event date'), {
      target: { value: '2026-05-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(formatStoredDate(board.config().eventDate)).toBe('2026-05-01');
    expect(board.config().startDate).toBe('2026-04-03T12:00:00.000Z');
  });
});
