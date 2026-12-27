import { createContext, useContext } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dashboard, SequenceConnection, WidgetData } from '@/types';

type Page = {
  dashboards: Dashboard[];
  activeDashboard: Dashboard;
  applyConnectionChanges: ReturnType<typeof vi.fn>;
  addToast: ReturnType<typeof vi.fn>;
  rosters: [];
};

type ClaimStore = {
  claims: Record<string, number>;
  calls: { widgetId: string; value: number }[];
  timesOut: boolean;
};

const store = vi.hoisted((): ClaimStore => ({
  claims: {},
  calls: [],
  timesOut: false,
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => useContext(PageContext),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    featurePermissions: [],
    selectedBuildings: [],
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/hooks/useRosterGroupsIntegrationSettings', () => ({
  useRosterGroupsIntegrationSettingsState: () => ({
    settings: { enabled: false },
    loaded: true,
  }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/utils/boardTriggerClaim', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/boardTriggerClaim')>();
  return {
    ...actual,
    claimBoardTrigger: vi.fn(
      async (_boardId: string, widgetId: string, value: number) => {
        store.calls.push({ widgetId, value });
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (store.timesOut) return true;
        const next = actual.nextTriggerClaims(
          store.claims,
          new Set(['t1', 't2']),
          widgetId,
          value
        );
        if (!next) return false;
        store.claims = next;
        return true;
      }
    ),
  };
});

import { ConnectionsRunner } from './ConnectionsRunner';
import {
  CONNECTION_DEVICE_ID,
  reportHandAction,
} from '@/utils/connectionSignals';

const PageContext = createContext<Page | null>(null);
const Provider = PageContext.Provider;

const timer = (id: string, running: boolean, startTime: number | null) =>
  ({
    id,
    type: 'time-tool',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: false,
    config: {
      mode: 'timer',
      duration: 120,
      elapsedTime: 120,
      isRunning: running,
      startTime,
    },
  }) as unknown as WidgetData;

const sequence: SequenceConnection = {
  id: 'seq',
  kind: 'sequence',
  repeat: 'once',
  steps: [
    { id: 's1', actions: [{ widgetId: 't1', action: 'restart' }] },
    { id: 's2', actions: [{ widgetId: 't2', action: 'restart' }] },
  ],
  run: null,
};

const board = (
  running: boolean,
  startTime: number | null,
  run: SequenceConnection['run'] = null,
  loose = false
): Dashboard =>
  ({
    id: 'board-1',
    name: 'Board',
    background: '',
    widgets: [
      timer('t1', running && !loose, startTime),
      timer('t2', false, null),
      timer('t3', running && loose, startTime),
    ],
    connections: [{ ...sequence, run }],
  }) as unknown as Dashboard;

const makePage = (b: Dashboard): Page => ({
  dashboards: [b],
  activeDashboard: b,
  applyConnectionChanges: vi.fn(),
  addToast: vi.fn(),
  rosters: [],
});

const renderPage = (page: Page) => {
  const view = render(
    <Provider value={page}>
      <ConnectionsRunner />
    </Provider>
  );
  return {
    ...view,
    show: (b: Dashboard) => {
      page.dashboards = [b];
      page.activeDashboard = b;
      view.rerender(
        <Provider value={{ ...page }}>
          <ConnectionsRunner />
        </Provider>
      );
    },
  };
};

const joinsOf = (page: Page) =>
  page.applyConnectionChanges.mock.calls.filter(([, , connections]) =>
    (connections as SequenceConnection[]).some((c) => !!c.run)
  ).length;

let testClock = 0;

beforeEach(() => {
  vi.useFakeTimers();
  testClock += 1_000_000;
  vi.setSystemTime(testClock);
  store.claims = {};
  store.calls = [];
  store.timesOut = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ConnectionsRunner remote Timer start', () => {
  it('joins a no-Run remote start on only one of two visible pages', async () => {
    const pageA = makePage(board(false, null));
    const pageB = makePage(board(false, null));
    const a = renderPage(pageA);
    const b = renderPage(pageB);

    const startTime = Date.now();
    act(() => {
      a.show(board(true, startTime));
      b.show(board(true, startTime));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(store.calls).toEqual([
      { widgetId: 't1', value: startTime },
      { widgetId: 't1', value: startTime },
    ]);
    expect(joinsOf(pageA) + joinsOf(pageB)).toBe(1);
  });

  it('joins a single page start once the claim lands, with no wait before it', async () => {
    const page = makePage(board(false, null));
    const view = renderPage(page);

    const startTime = Date.now();
    act(() => view.show(board(true, startTime)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(store.calls).toEqual([{ widgetId: 't1', value: startTime }]);
    expect(joinsOf(page)).toBe(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(joinsOf(page)).toBe(1);
  });

  it('lets the page that started the Timer by hand keep the claim', async () => {
    const startTime = Date.now();
    const handPage = makePage(board(true, startTime));
    const hand = renderPage(handPage);
    act(() => reportHandAction('t1', 'start'));
    expect(joinsOf(handPage)).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    hand.unmount();

    const otherPage = makePage(board(false, null));
    const other = renderPage(otherPage);
    act(() => other.show(board(true, startTime)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(joinsOf(otherPage)).toBe(0);
  });

  it('joins at once on the page carrying the Run and still claims the start', async () => {
    const run = {
      deviceId: CONNECTION_DEVICE_ID,
      stepIndex: 1,
      stepStartedAt: Date.now() - 1000,
      loops: 0,
    };
    const page = makePage(board(false, null, run));
    const view = renderPage(page);

    const startTime = Date.now();
    act(() => view.show(board(true, startTime, run)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(joinsOf(page)).toBe(1);
    expect(store.calls).toEqual([{ widgetId: 't1', value: startTime }]);
  });

  it('makes no claim for a Timer outside every Sequence', async () => {
    const page = makePage(board(false, null, null, true));
    const view = renderPage(page);

    act(() => view.show(board(true, Date.now(), null, true)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(store.calls).toEqual([]);
    expect(joinsOf(page)).toBe(0);
  });

  it('skips a late join after a timed-out claim once a Run holds that step', async () => {
    store.timesOut = true;
    const page = makePage(board(false, null));
    const view = renderPage(page);

    const startTime = Date.now();
    act(() => view.show(board(true, startTime)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(store.calls).toHaveLength(1);

    const otherRun = {
      deviceId: 'other-page',
      stepIndex: 0,
      stepStartedAt: startTime,
      loops: 0,
    };
    act(() => view.show(board(true, startTime, otherRun)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(joinsOf(page)).toBe(0);
  });
});
