import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';

interface Hoisted {
  pending: boolean;
  starterPending: boolean;
  starterFlag: boolean;
  canRun: boolean;
  running: boolean;
  next: { setId: string; itemId: string } | null;
  start: ReturnType<typeof vi.fn>;
  dismiss: ReturnType<typeof vi.fn>;
  navigate: ReturnType<typeof vi.fn>;
}
const h = vi.hoisted((): Hoisted => ({
  pending: true,
  starterPending: false,
  starterFlag: false,
  canRun: true,
  running: false,
  next: { setId: 'set-profile', itemId: 'item-profile' },
  start: vi.fn(),
  dismiss: vi.fn(() => Promise.resolve()),
  navigate: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    canAccessFeature: (id: string) => id === 'starter-board' && h.starterFlag,
  }),
}));
vi.mock('@/hooks/useFirstRun', () => ({
  useFirstRun: () => ({
    welcomePending: h.pending,
    starterBoardPending: h.starterPending,
    quiet: true,
    firstRun: true,
  }),
}));
vi.mock('@/components/tours/useCanRunLiveTour', () => ({
  useCanRunLiveTour: () => h.canRun,
}));
vi.mock('@/components/tours/tourState', () => ({
  requestStartTour: h.start,
  useTourRunning: () => h.running,
}));
const preload = vi.hoisted(() => vi.fn());
vi.mock('@/components/tours/liveTourRunnerLoader', () => ({
  preloadLiveTourRunner: preload,
}));
vi.mock('@/components/sparty/useShowSparty', () => ({
  useShowSparty: () => false,
}));
vi.mock('@/hooks/useGettingStarted', () => ({
  useGettingStarted: () => ({ loading: false, nextEssential: h.next }),
}));
vi.mock('@/hooks/useHelpResources', () => ({
  incrementHelpOpenCount: () => Promise.resolve(),
}));
vi.mock('@/utils/gettingStartedProgress', () => ({
  dismissWelcome: h.dismiss,
}));
vi.mock('@/utils/plcPath', () => ({ spaNavigate: h.navigate }));

const { GettingStartedWelcome } = await import('./GettingStartedWelcome');
const { resetStarterBoardSettledForTests, settleStarterBoard } =
  await import('./starterBoardSettled');

beforeEach(() => {
  h.pending = true;
  h.starterPending = false;
  h.starterFlag = false;
  resetStarterBoardSettledForTests();
  h.canRun = true;
  h.running = false;
  h.next = { setId: 'set-profile', itemId: 'item-profile' };
  h.start.mockClear();
  h.dismiss.mockClear();
  h.navigate.mockClear();
  preload.mockClear();
});

describe('GettingStartedWelcome', () => {
  it('fetches the tour player only once the welcome is on screen', () => {
    h.pending = false;
    const { rerender } = render(<GettingStartedWelcome />);
    expect(preload).not.toHaveBeenCalled();
    h.pending = true;
    rerender(<GettingStartedWelcome key="shown" />);
    expect(preload).toHaveBeenCalledTimes(1);
  });

  it('Start runs the first Essentials tour, chained, and puts the welcome away', () => {
    render(<GettingStartedWelcome />);
    fireEvent.click(screen.getByTestId('getting-started-welcome-start'));
    expect(h.start).toHaveBeenCalledWith({
      setId: 'set-profile',
      chain: 'getting-started',
    });
    expect(h.dismiss).toHaveBeenCalledWith('u1');
    expect(
      screen.queryByTestId('getting-started-welcome-start')
    ).not.toBeInTheDocument();
  });

  it('Start opens the page when no tours are curated yet', () => {
    h.next = null;
    render(<GettingStartedWelcome />);
    fireEvent.click(screen.getByTestId('getting-started-welcome-start'));
    expect(h.start).not.toHaveBeenCalled();
    expect(h.navigate).toHaveBeenCalledWith('/getting-started');
  });

  it('Later puts it away without starting anything', () => {
    render(<GettingStartedWelcome />);
    fireEvent.click(screen.getByTestId('getting-started-welcome-later'));
    expect(h.dismiss).toHaveBeenCalledWith('u1');
    expect(h.start).not.toHaveBeenCalled();
  });

  it('waits while the starter board is still offered', () => {
    h.starterPending = true;
    h.starterFlag = true;
    const { rerender } = render(<GettingStartedWelcome />);
    expect(screen.queryByText('Welcome to SpartBoard')).not.toBeInTheDocument();
    h.starterFlag = false;
    rerender(<GettingStartedWelcome />);
    expect(screen.getByText('Welcome to SpartBoard')).toBeInTheDocument();
  });

  it('shows once the starter board has nothing to offer this session', () => {
    h.starterPending = true;
    h.starterFlag = true;
    render(<GettingStartedWelcome />);
    expect(screen.queryByText('Welcome to SpartBoard')).not.toBeInTheDocument();
    act(() => settleStarterBoard('u1'));
    expect(screen.getByText('Welcome to SpartBoard')).toBeInTheDocument();
  });

  it('waits on a phone, during a tour, and once answered', () => {
    h.canRun = false;
    const { rerender } = render(<GettingStartedWelcome />);
    expect(screen.queryByText('Welcome to SpartBoard')).not.toBeInTheDocument();
    h.canRun = true;
    h.running = true;
    rerender(<GettingStartedWelcome />);
    expect(screen.queryByText('Welcome to SpartBoard')).not.toBeInTheDocument();
    h.running = false;
    h.pending = false;
    rerender(<GettingStartedWelcome />);
    expect(screen.queryByText('Welcome to SpartBoard')).not.toBeInTheDocument();
  });
});
