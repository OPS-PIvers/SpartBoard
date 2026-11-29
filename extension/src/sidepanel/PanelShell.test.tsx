import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelShell } from './PanelShell';

vi.mock('./SidePanel', () => ({ SidePanel: () => <p>Record pane</p> }));
vi.mock('./SendSection', () => ({
  useSendPanel: () => ({}),
  SendBar: () => null,
}));
vi.mock('./ToursTab', () => ({
  ToursTab: () => <p>Tours pane</p>,
  ManageToursButton: () => null,
}));
vi.mock('./FocusTab', () => ({
  FocusTab: () => <p>Focus pane</p>,
  sendFocus: () =>
    Promise.resolve({
      ok: true,
      value: { canStart: true, classes: [], sessions: [] },
    }),
}));

const send = vi.fn((msg: { type: string }) =>
  Promise.resolve(
    msg.type === 'tours/list'
      ? { ok: true, list: { at: 1, admin: true, tours: [] } }
      : { recordingTabId: null, pick: null }
  )
);

beforeEach(() => {
  send.mockClear();
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: {
      id: 'ext',
      sendMessage: send,
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  };
});
afterEach(() => {
  cleanup();
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe('PanelShell tabs', () => {
  it('moves between the visible tabs with the arrow keys, wrapping at the ends', async () => {
    render(<PanelShell />);
    const tab = (name: string) => screen.getByRole('tab', { name });
    await waitFor(() => expect(tab('Record')).toBeTruthy());
    expect(tab('Focus')).toBeTruthy();
    const tours = tab('Tours');
    expect(tours.getAttribute('tabindex')).toBe('0');
    expect(tab('Focus').getAttribute('tabindex')).toBe('-1');
    expect(screen.getByRole('tabpanel', { name: 'Tours' })).toBeTruthy();

    act(() => tours.focus());
    fireEvent.keyDown(tours, { key: 'ArrowRight' });
    expect(tab('Focus').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('Focus'));
    expect(screen.getByRole('tabpanel', { name: 'Focus' })).toBeTruthy();

    fireEvent.keyDown(tab('Focus'), { key: 'ArrowLeft' });
    fireEvent.keyDown(tab('Tours'), { key: 'ArrowLeft' });
    expect(tab('Record').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('Record'));
    expect(screen.getByRole('tabpanel', { name: 'Record' })).toBeTruthy();

    fireEvent.keyDown(tab('Record'), { key: 'Home' });
    expect(tab('Tours').getAttribute('aria-selected')).toBe('true');
  });

  it('opens the panel without letting Chrome ask to sign in', async () => {
    render(<PanelShell />);
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        type: 'tours/list',
        refresh: true,
        ask: false,
      })
    );
    expect(send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'tours/list', ask: true })
    );
  });
});
