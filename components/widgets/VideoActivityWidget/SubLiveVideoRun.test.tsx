import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { VideoActivitySession } from '@/types';

const subscribeToSession = vi.fn();
const unsubscribeFromSession = vi.fn();
const hook: { liveSession: VideoActivitySession | null } = {
  liveSession: null,
};
vi.mock('@/hooks/useVideoActivitySession', () => ({
  useVideoActivitySessionTeacher: () => ({
    liveSession: hook.liveSession,
    responses: [],
    subscribeToSession,
    unsubscribeFromSession,
  }),
}));
const subControls = { start: vi.fn() };
vi.mock('@/hooks/useSubLiveControls', () => ({
  useSubLiveControls: () => subControls,
}));
const playerProps = vi.fn();
vi.mock('./components/VideoActivityLivePlayer', () => ({
  VideoActivityLivePlayer: (props: { session: VideoActivitySession }) => {
    playerProps(props);
    return <div data-testid="player">{props.session.id}</div>;
  },
}));

import { SubLiveVideoRun } from './SubLiveVideoRun';

beforeEach(() => {
  vi.clearAllMocks();
  hook.liveSession = null;
});

describe('SubLiveVideoRun', () => {
  it('listens to the run and waits for it to load', () => {
    const { unmount } = render(
      <SubLiveVideoRun sessionId="live-1" onBack={vi.fn()} />
    );
    expect(subscribeToSession).toHaveBeenCalledWith('live-1');
    expect(screen.getByText('Loading the video activity')).toBeInTheDocument();
    unmount();
    expect(unsubscribeFromSession).toHaveBeenCalled();
  });

  it('drives the board player through the sub controls', () => {
    hook.liveSession = { id: 'live-1' } as VideoActivitySession;
    render(<SubLiveVideoRun sessionId="live-1" onBack={vi.fn()} />);
    expect(screen.getByTestId('player')).toHaveTextContent('live-1');
    expect(playerProps).toHaveBeenCalledWith(
      expect.objectContaining({ controls: subControls })
    );
  });
});
