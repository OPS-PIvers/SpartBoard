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
  }: {
    sessionId: string;
    onBack: () => void;
  }) => (
    <div data-testid="live-run">
      {sessionId}
      <button type="button" onClick={onBack}>
        Leave live run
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
const control = vi.fn();
vi.mock('@/hooks/useSubControl', () => ({
  useSubControl: () => ({ state: 'active', busy: false, error: null, control }),
}));
vi.mock('@/hooks/useSubLaunchAsTeacherSettings', () => ({
  useSubLaunchAsTeacherSettings: () => ({ enabled: true }),
}));
const liveStatus = { liveLaunch: true, openSessionId: null as string | null };
vi.mock('@/hooks/useSubLiveStatus', () => ({
  useSubLiveStatus: () => liveStatus,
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
});
