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
};

const store = vi.hoisted((): ClaimStore => ({ claims: {}, calls: [] }));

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
import { reportHandAction } from '@/utils/connectionSignals';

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

const board = (running: boolean, startTime: number | null): Dashboard =>
  ({
    id: 'board-1',
    name: 'Board',
    background: '',
    widgets: [timer('t1', running, startTime), timer('t2', false, null)],
    connections: [sequence],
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

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  store.claims = {};
  store.calls = [];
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
});
