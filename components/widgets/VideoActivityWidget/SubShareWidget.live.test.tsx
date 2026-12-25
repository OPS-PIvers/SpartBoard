import '@testing-library/jest-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WidgetData } from '@/types';
import type { SubLaunchOptions } from '@/hooks/useSubLaunch';

vi.mock('./components/VideoActivityPreview', () => ({
  VideoActivityPreview: () => <div data-testid="va-preview" />,
}));
vi.mock('./SubLiveVideoRun', () => ({
  SubLiveVideoRun: ({
    sessionId,
    onBack,
    onEnded,
  }: {
    sessionId: string;
    onBack: () => void;
    onEnded: () => void;
  }) => (
    <div data-testid="live-run">
      {sessionId}
      <button type="button" onClick={onBack}>
        Leave live run
      </button>
      <button type="button" onClick={onEnded}>
        End from the player
      </button>
    </div>
  ),
}));
const launchCalls = vi.fn();
vi.mock('@/hooks/useSubLaunch', async () => {
  const { useState } = await import('react');
  return {
    useSubLaunch: () => {
      const [state, setState] = useState<{
        status: string;
        result: { sessionId: string } | null;
        live: boolean;
      }>({ status: 'idle', result: null, live: false });
      return {
        ...state,
        error: null,
        reset: vi.fn(),
        launch: (rosterIds: string[], options?: SubLaunchOptions) => {
          launchCalls(rosterIds, options);
          const result = { sessionId: 'live-1' };
          setState({
            status: 'launched',
            result,
            live: options?.live === true,
          });
          return Promise.resolve(result);
        },
      };
    },
  };
});
const control = vi.fn(() => Promise.resolve('ended'));
vi.mock('@/hooks/useSubControl', () => ({
  useSubControl: () => ({ state: 'active', busy: false, error: null, control }),
}));
vi.mock('@/hooks/useSubLaunchAsTeacherSettings', () => ({
  useSubLaunchAsTeacherSettings: () => ({ enabled: true }),
}));
const liveStatus = { liveLaunch: true, openSessionId: null as string | null };
const statusVersions: number[] = [];
vi.mock('@/hooks/useSubLiveStatus', () => ({
  useSubLiveStatus: (_id: unknown, _on: boolean, version = 0) => {
    statusVersions.push(version);
    return liveStatus;
  },
}));

import { SubShareVideoActivityWidget } from './SubShareWidget';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

const widget = {
  id: 'w1',
  type: 'video-activity',
  config: { selectedActivityId: 'va-1', selectedActivityTitle: 'Mitosis' },
} as unknown as WidgetData;

const show = () =>
  render(
    <SubShareContentContext.Provider
      value={subShareContextValue({
        rosters: [{ id: 'r1', name: 'Period 3', driveFileId: 'd1' }],
        loadKey: () =>
          Promise.resolve({
            payload: { activity: { id: 'va-1', title: 'Mitosis' } },
            denied: false,
          }),
      })}
    >
      <SubShareVideoActivityWidget widget={widget} />
    </SubShareContentContext.Provider>
  );

beforeEach(() => {
  vi.clearAllMocks();
  statusVersions.length = 0;
  liveStatus.liveLaunch = true;
  liveStatus.openSessionId = null;
});

describe('SubShareVideoActivityWidget live runs', () => {
  it('keeps the run after Back, with Open live mode and End', async () => {
    show();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Start live with Period 3' })
    );
    expect(launchCalls).toHaveBeenCalledWith(['r1'], { live: true });
    expect(screen.getByTestId('live-run')).toHaveTextContent('live-1');

    await userEvent.click(
      screen.getByRole('button', { name: 'Leave live run' })
    );

    expect(screen.queryByTestId('live-run')).not.toBeInTheDocument();
    expect(screen.getByTestId('va-preview')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Start live/ })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'End video activity' })
    ).toBeVisible();

    await userEvent.click(
      screen.getByRole('button', { name: 'Open live mode' })
    );
    expect(screen.getByTestId('live-run')).toHaveTextContent('live-1');
  });

  it('picks up an open live run after a reload', async () => {
    liveStatus.openSessionId = 'earlier-run';
    show();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Open live mode' })
    );

    expect(screen.getByTestId('live-run')).toHaveTextContent('earlier-run');
    expect(launchCalls).not.toHaveBeenCalled();
  });

  it('offers no Start live when the teacher does not have live launch', async () => {
    liveStatus.liveLaunch = false;
    show();

    expect(
      await screen.findByRole('button', {
        name: 'Start video activity with Period 3',
      })
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /Start live/ })
    ).not.toBeInTheDocument();
  });

  const startLive = async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: 'Start live with Period 3' })
    );
  };
  const expectFreshPanel = () => {
    expect(
      screen.queryByRole('button', { name: 'Open live mode' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start live with Period 3' })
    ).toBeVisible();
  };

  it('resets the panel once the panel ends the live run', async () => {
    show();
    await startLive();
    await userEvent.click(
      screen.getByRole('button', { name: 'Leave live run' })
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'End video activity' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'End it now' }));

    expect(control).toHaveBeenCalledWith('end');
    expectFreshPanel();
  });

  it('resets the panel once the player ends the live run', async () => {
    show();
    await startLive();
    await userEvent.click(
      screen.getByRole('button', { name: 'End from the player' })
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Leave live run' })
    );

    expectFreshPanel();
  });

  it('asks for the live status again when the player closes', async () => {
    show();
    await startLive();
    const before = Math.max(...statusVersions);
    await userEvent.click(
      screen.getByRole('button', { name: 'Leave live run' })
    );

    expect(Math.max(...statusVersions)).toBeGreaterThan(before);
  });
});
