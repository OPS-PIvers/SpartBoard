import React, { useState } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ManageToursButton, ToursTab } from './ToursTab';
import type { TourListReply } from '../tourList';
import type { SavedPosition } from '../playback/savedPosition';

const send = vi.fn<(msg: { type: string }) => Promise<unknown>>();
const activated: (() => void)[] = [];
const stored: ((changes: Record<string, unknown>) => void)[] = [];
let saved: Record<string, SavedPosition> = {};
let pageUrl = 'https://grades.example.org/home';

const reply: TourListReply = {
  ok: true,
  list: {
    at: 1,
    admin: false,
    tours: [
      {
        id: 't1',
        title: 'Post a grade',
        host: 'grades.example.org',
        steps: 2,
        version: 1,
      },
    ],
  },
};

const steps = {
  ok: true,
  tour: {
    title: 'Post a grade',
    host: 'grades.example.org',
    steps: [
      {
        id: 'a',
        title: 'Open the gradebook',
        text: 'Pick your course.',
        onlyIfAppears: false,
        observe: false,
        picture: null,
      },
    ],
    pictures: {},
  },
};

const Shell: React.FC = () => {
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <ToursTab
      reply={reply}
      onRetry={vi.fn()}
      viewing={viewing}
      onView={setViewing}
    />
  );
};

beforeEach(() => {
  send.mockReset();
  send.mockImplementation((msg) =>
    Promise.resolve(
      msg.type === 'tours/steps'
        ? steps
        : msg.type === 'tours/saved'
          ? { ok: true, saved }
          : { ok: true }
    )
  );
  activated.length = 0;
  stored.length = 0;
  saved = {};
  pageUrl = 'https://grades.example.org/home';
  const noEvent = { addListener: vi.fn(), removeListener: vi.fn() };
  const onActivated = {
    addListener: (fn: () => void) => activated.push(fn),
    removeListener: vi.fn(),
  };
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: { sendMessage: send },
    storage: {
      onChanged: {
        addListener: (fn: (typeof stored)[number]) => stored.push(fn),
        removeListener: vi.fn(),
      },
    },
    tabs: {
      query: () => Promise.resolve([{ id: 7, url: pageUrl, active: true }]),
      onActivated,
      onUpdated: noEvent,
    },
  };
});
afterEach(() => {
  cleanup();
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe('ToursTab', () => {
  it('starts the tour from inside its steps and stays on the steps', async () => {
    render(<Shell />);
    fireEvent.click(
      screen.getByRole('button', { name: 'View steps of Post a grade' })
    );
    expect(await screen.findByText('Open the gradebook')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start tour' }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith({
        type: 'tours/start',
        setId: 't1',
        tabId: 7,
      })
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Start tour' })).toBeTruthy()
    );
    expect(screen.getByText('Open the gradebook')).toBeTruthy();
    expect(screen.queryByText('Tours for grades.example.org')).toBeNull();
  });

  it('keeps the steps open while the teacher moves to another page', async () => {
    render(<Shell />);
    fireEvent.click(
      screen.getByRole('button', { name: 'View steps of Post a grade' })
    );
    expect(await screen.findByText('Open the gradebook')).toBeTruthy();
    pageUrl = 'https://other.example.org/page';
    activated.forEach((fn) => fn());
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(screen.getByText('Open the gradebook')).toBeTruthy();
    expect(screen.queryByText('Tours for other.example.org')).toBeNull();
  });

  it('goes back to all tours', async () => {
    render(<Shell />);
    fireEvent.click(
      screen.getByRole('button', { name: 'View steps of Post a grade' })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'All tours' }));
    expect(
      screen.getByRole('button', { name: 'Start Post a grade' })
    ).toBeTruthy();
  });

  it('says why a start failed, without leaving the steps', async () => {
    send.mockImplementation((msg) =>
      Promise.resolve(
        msg.type === 'tours/steps' ? steps : { ok: false, why: 'offline' }
      )
    );
    render(<Shell />);
    fireEvent.click(
      screen.getByRole('button', { name: 'View steps of Post a grade' })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Start tour' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Open the gradebook')).toBeTruthy();
  });
});

describe('ToursTab resume', () => {
  const position = {
    index: 8,
    steps: 14,
    page: 'https://grades.example.org/course/*',
    first: 6,
  };
  const started = () =>
    send.mock.calls.map(([m]) => m).filter((m) => m.type === 'tours/start');

  it('names the step it will start at and sends the step the teacher stopped at', async () => {
    saved = { t1: position };
    render(<Shell />);
    const resume = await screen.findByRole('button', {
      name: 'Resume Post a grade at step 7',
    });
    expect(screen.getByText('2 steps · Stopped at step 9')).toBeTruthy();
    fireEvent.click(resume);
    await waitFor(() =>
      expect(started()).toEqual([
        { type: 'tours/start', setId: 't1', tabId: 7, stepIndex: 8 },
      ])
    );
  });

  it("names the exact step when the tab is on that step's page", async () => {
    saved = { t1: position };
    pageUrl = 'https://grades.example.org/course/3';
    render(<Shell />);
    expect(
      await screen.findByRole('button', {
        name: 'Resume Post a grade at step 9',
      })
    ).toBeTruthy();
  });

  it('offers Start over beside Resume in the steps', async () => {
    saved = { t1: position };
    render(<Shell />);
    fireEvent.click(
      screen.getByRole('button', { name: 'View steps of Post a grade' })
    );
    expect(
      await screen.findByRole('button', { name: 'Resume at step 7' })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() =>
      expect(started()).toEqual([
        { type: 'tours/start', setId: 't1', tabId: 7 },
      ])
    );
  });

  it('shows Resume as soon as a tour stops while the panel is open', async () => {
    render(<Shell />);
    expect(
      await screen.findByRole('button', { name: 'Start Post a grade' })
    ).toBeTruthy();
    saved = { t1: position };
    stored.forEach((fn) => fn({ 'wt:resume:t1': {} }));
    expect(await screen.findByText('Resume')).toBeTruthy();
  });
});

describe('ToursTab errors', () => {
  const failed = (why: 'signed-out' | 'wrong-profile' | 'needs-update') => {
    const onRetry = vi.fn();
    render(
      <ToursTab
        reply={{ ok: false, why }}
        onRetry={onRetry}
        viewing={null}
        onView={vi.fn()}
      />
    );
    return onRetry;
  };

  it('offers Sign in when signed out', () => {
    const onRetry = failed('signed-out');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('names the wrong profile and offers no button', () => {
    failed('wrong-profile');
    expect(screen.getByText(/Switch profiles/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('checks for an update when asked', async () => {
    send.mockImplementation(() => Promise.resolve({ status: 'none' }));
    failed('needs-update');
    fireEvent.click(screen.getByRole('button', { name: 'Update now' }));
    expect(await screen.findByText('Already up to date.')).toBeTruthy();
    expect(send).toHaveBeenCalledWith({ type: 'tours/update' });
  });
});

describe('ToursTab search', () => {
  it('clears the search', () => {
    render(<Shell />);
    const box = screen.getByRole('searchbox', { name: 'Search tours' });
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(
      screen.queryByRole('button', { name: 'Start Post a grade' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(
      screen.getByRole('button', { name: 'Start Post a grade' })
    ).toBeTruthy();
  });
});

describe('ManageToursButton', () => {
  it('opens the Web tours page for admins only', () => {
    const create = vi.fn(() => Promise.resolve({}));
    (
      globalThis as { chrome: { tabs: { create?: unknown } } }
    ).chrome.tabs.create = create;
    const { unmount } = render(<ManageToursButton reply={reply} />);
    expect(screen.queryByRole('button', { name: 'Manage tours' })).toBeNull();
    unmount();
    render(<ManageToursButton reply={{ ok: false, why: 'offline' }} />);
    expect(screen.queryByRole('button', { name: 'Manage tours' })).toBeNull();
    cleanup();
    render(
      <ManageToursButton
        reply={
          reply.ok ? { ...reply, list: { ...reply.list, admin: true } } : reply
        }
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Manage tours' }));
    expect(create).toHaveBeenCalledWith({
      url: 'https://spartboard.web.app/web-tours',
    });
  });
});
