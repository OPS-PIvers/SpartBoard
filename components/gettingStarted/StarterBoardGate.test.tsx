import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { Dashboard, DashboardTemplate } from '@/types';

const h = vi.hoisted(() => ({
  pending: true,
  flag: true,
  templates: [] as DashboardTemplate[],
  dashboards: [] as Dashboard[],
  create: vi.fn(() => Promise.resolve('new-board')),
  remove: vi.fn(() => Promise.resolve()),
  done: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  where: () => ({}),
  query: () => ({}),
  getDocs: () =>
    Promise.resolve({
      docs: h.templates.map((tpl) => ({ id: tpl.id, data: () => tpl })),
    }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    canAccessFeature: (id: string) => id === 'starter-board' && h.flag,
    selectedBuildings: ['middle'],
    userGradeLevels: ['6-8'],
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

const { StarterBoardGate } = await import('./StarterBoardGate');
const { requestStarterBoardPreview } = await import('@/utils/starterBoard');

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
});
