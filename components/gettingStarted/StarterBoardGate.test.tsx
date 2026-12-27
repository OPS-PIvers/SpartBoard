import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type React from 'react';
import type { Dashboard, DashboardTemplate } from '@/types';

const h = vi.hoisted(() => ({
  pending: true,
  flag: true,
  templates: [] as DashboardTemplate[],
  dashboards: [] as Dashboard[],
  create: vi.fn(() => Promise.resolve('new-board')),
  remove: vi.fn(() => Promise.resolve()),
  done: vi.fn(() => Promise.resolve()),
  loadFails: false,
  selectedBuildings: ['middle'] as string[],
  buildingIds: [] as string[],
  orgBuildingsLoaded: true,
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  where: () => ({}),
  query: () => ({}),
  getDocs: () =>
    h.loadFails
      ? Promise.reject(new Error('offline'))
      : Promise.resolve({
          docs: h.templates.map((tpl) => ({ id: tpl.id, data: () => tpl })),
        }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    canAccessFeature: (id: string) => id === 'starter-board' && h.flag,
    selectedBuildings: h.selectedBuildings,
    buildingIds: h.buildingIds,
    userGradeLevels: [],
    gradesTaught: null,
    orgBuildings: [],
    orgBuildingsLoaded: h.orgBuildingsLoaded,
    isAdmin: false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    dashboards: h.dashboards,
    createNewDashboard: h.create,
    deleteDashboard: h.remove,
  }),
}));
vi.mock('@/hooks/useFirstRun', () => ({
  useFirstRun: () => ({ starterBoardPending: h.pending }),
}));
vi.mock('@/utils/gettingStartedProgress', () => ({
  markStarterBoardDone: h.done,
}));
vi.mock('@/utils/logError', () => ({ logError: () => undefined }));

const { StarterBoardGate } = await import('./StarterBoardGate');
const { requestStarterBoardPreview } = await import('@/utils/starterBoard');
const { resetStarterBoardSettledForTests, useStarterBoardSettled } =
  await import('./starterBoardSettled');

const SettledProbe: React.FC = () => (
  <span data-testid="settled">{String(useStarterBoardSettled('u1'))}</span>
);

const tpl = (over: Partial<DashboardTemplate>): DashboardTemplate => ({
  id: 'id',
  name: 'Template',
  description: '',
  type: 'board',
  widgets: [],
  tags: [],
  targetGradeLevels: [],
  targetBuildings: [],
  enabled: true,
  accessLevel: 'public',
  createdAt: 1,
  updatedAt: 1,
  createdBy: 'admin@example.com',
  ...over,
});

const firstBoard: Dashboard = {
  id: 'first-board-u1',
  name: 'My First Board',
  background: 'bg-slate-900',
  widgets: [],
  createdAt: 1,
};

beforeEach(() => {
  h.pending = true;
  h.flag = true;
  h.templates = [
    tpl({ id: 'all', name: 'Everyone' }),
    tpl({ id: 'middle', name: 'Middle School', targetBuildings: ['middle'] }),
  ];
  h.dashboards = [firstBoard];
  h.create.mockClear();
  h.remove.mockClear();
  h.done.mockClear();
  h.loadFails = false;
  h.selectedBuildings = ['middle'];
  h.buildingIds = [];
  h.orgBuildingsLoaded = true;
  resetStarterBoardSettledForTests();
});

describe('StarterBoardGate', () => {
  it('selects the best match and one click swaps it in for the empty first board', async () => {
    render(<StarterBoardGate />);
    const best = await screen.findByTestId('starter-board-option-middle');
    expect(best).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Blank board')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('starter-board-start'));
    await waitFor(() => expect(h.done).toHaveBeenCalledWith('u1'));
    expect(h.create).toHaveBeenCalledWith(
      'Middle School',
      expect.objectContaining({ name: 'Middle School' })
    );
    expect(h.remove).toHaveBeenCalledWith('first-board-u1');
    expect(screen.queryByTestId('starter-board-start')).not.toBeInTheDocument();
  });

  it('Blank board keeps the first board and puts the offer away', async () => {
    render(<StarterBoardGate />);
    fireEvent.click(await screen.findByText('Blank board'));
    fireEvent.click(screen.getByTestId('starter-board-start'));
    await waitFor(() => expect(h.done).toHaveBeenCalledWith('u1'));
    expect(h.create).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('with no matching template the teacher keeps the blank board and sees nothing', async () => {
    h.templates = [tpl({ id: 'high', targetBuildings: ['high'] })];
    render(<StarterBoardGate />);
    await waitFor(() => expect(h.done).toHaveBeenCalledWith('u1'));
    expect(screen.queryByTestId('starter-board-start')).not.toBeInTheDocument();
  });

  it('never shows without the marker or the flag', async () => {
    h.pending = false;
    const { rerender } = render(<StarterBoardGate />);
    h.pending = true;
    h.flag = false;
    rerender(<StarterBoardGate />);
    await act(() => Promise.resolve());
    expect(screen.queryByTestId('starter-board-start')).not.toBeInTheDocument();
    expect(h.done).not.toHaveBeenCalled();
  });

  it('the admin preview creates a board but writes no marker and deletes nothing', async () => {
    h.pending = false;
    render(<StarterBoardGate />);
    act(() => requestStarterBoardPreview());
    fireEvent.click(await screen.findByTestId('starter-board-start'));
    await waitFor(() => expect(h.create).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        screen.queryByTestId('starter-board-start')
      ).not.toBeInTheDocument()
    );
    expect(h.done).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('matches a new teacher with no profile by the buildings on their account', async () => {
    h.selectedBuildings = [];
    h.buildingIds = ['orono-middle-school'];
    render(<StarterBoardGate />);
    expect(
      await screen.findByTestId('starter-board-option-middle')
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('waits for the building list before deciding nothing matches', async () => {
    h.templates = [tpl({ id: 'high', targetBuildings: ['high'] })];
    h.orgBuildingsLoaded = false;
    const { rerender } = render(<StarterBoardGate />);
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(h.done).not.toHaveBeenCalled();
    h.orgBuildingsLoaded = true;
    rerender(<StarterBoardGate />);
    await waitFor(() => expect(h.done).toHaveBeenCalledWith('u1'));
  });

  it('lets the welcome card show when the templates fail to load', async () => {
    h.loadFails = true;
    render(
      <>
        <StarterBoardGate />
        <SettledProbe />
      </>
    );
    await waitFor(() =>
      expect(screen.getByTestId('settled')).toHaveTextContent('true')
    );
    expect(h.done).not.toHaveBeenCalled();
    expect(screen.queryByTestId('starter-board-start')).not.toBeInTheDocument();
  });

  it('keeps the first board when the teacher changed it before Start finished', async () => {
    render(<StarterBoardGate />);
    const start = await screen.findByTestId('starter-board-start');
    h.create.mockImplementationOnce(() => {
      h.dashboards = [{ ...firstBoard, name: 'Room 12' }];
      return Promise.resolve('new-board');
    });
    fireEvent.click(start);
    await waitFor(() => expect(h.done).toHaveBeenCalledWith('u1'));
    expect(h.remove).not.toHaveBeenCalled();
  });
});
