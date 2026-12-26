import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidePanel } from './SidePanel';

vi.mock('./unsent', () => ({
  loadUnsent: () => Promise.resolve({ steps: [], fix: null }),
  saveUnsent: () => Promise.resolve(true),
}));

type Listener = (msg: unknown, sender: unknown) => void;
interface Msg {
  type: string;
  jobId?: string;
}

const listeners: Listener[] = [];
const saves: Msg[] = [];
let failNext = false;
let failure: string | null = null;

beforeEach(() => {
  listeners.length = 0;
  saves.length = 0;
  failNext = false;
  failure = null;
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: {
      id: 'ext',
      connect: () => ({
        onDisconnect: { addListener: vi.fn() },
        disconnect: vi.fn(),
      }),
      onMessage: {
        addListener: (fn: Listener) => listeners.push(fn),
        removeListener: vi.fn(),
      },
      sendMessage: (msg: Msg) => {
        if (msg.type === 'rec/status')
          return Promise.resolve({
            recordingTabId: null,
            pick: null,
            tours: [],
            unsaved: 0,
            profile: 'staff',
          });
        if (msg.type !== 'rec/intakeSave') return Promise.resolve(true);
        saves.push(msg);
        const fail = failNext;
        failNext = saves.length === 1;
        return Promise.resolve(fail ? failure : 'job-1');
      },
    },
    storage: { local: { get: () => Promise.resolve({}), set: vi.fn() } },
    tabs: { query: () => Promise.resolve([{ id: 1, title: 'Grades' }]) },
  };
});
afterEach(() => {
  cleanup();
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe('SidePanel saving a long recording', () => {
  it('adds the remaining steps to the same tour on the second Save', async () => {
    render(<SidePanel />);
    await screen.findByText('Record a web tour');
    act(() => {
      for (let i = 0; i < 12; i++)
        listeners[0](
          {
            type: 'rec/captured',
            capture: {
              id: `s${i}`,
              urlPattern: 'https://docs.google.com/*',
              action: 'click',
              locator: { name: `Button ${i}` },
              viewport: { w: 1000, h: 800 },
              screenshot: null,
            },
          },
          { id: 'ext' }
        );
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send 12 steps' })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await screen.findByText("Steps couldn't be sent. Try again.");
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(3));
    expect(saves.map((s) => s.jobId)).toEqual([undefined, 'job-1', 'job-1']);
  });

  it('starts fresh on the next Save when the job is gone', async () => {
    failure = '';
    render(<SidePanel />);
    await screen.findByText('Record a web tour');
    act(() => {
      for (let i = 0; i < 12; i++)
        listeners[0](
          {
            type: 'rec/captured',
            capture: {
              id: `s${i}`,
              urlPattern: 'https://docs.google.com/*',
              action: 'click',
              locator: { name: `Button ${i}` },
              viewport: { w: 1000, h: 800 },
              screenshot: null,
            },
          },
          { id: 'ext' }
        );
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send 12 steps' })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    await screen.findByText("Steps couldn't be sent. Try again.");
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(3));
    expect(saves.map((s) => s.jobId)).toEqual([undefined, 'job-1', undefined]);
  });
});
