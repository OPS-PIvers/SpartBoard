import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { SubShareVideoActivityWidget } from './SubShareWidget';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import type { WidgetData } from '@/types';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

vi.mock('./components/VideoActivityPreview', () => ({
  VideoActivityPreview: ({ activity }: { activity: { title: string } }) => (
    <div data-testid="va-preview">{activity.title}</div>
  ),
}));

vi.mock('@/components/subs/SubLaunchPanel', () => ({
  SubLaunchPanel: ({
    kind,
    widgetId,
    itemId,
    onOpenLive,
  }: {
    kind: string;
    widgetId: string;
    itemId?: string | null;
    onOpenLive?: (sessionId: string) => void;
  }) => (
    <div data-testid="sub-launch" data-kind={kind} data-widget={widgetId}>
      {itemId}
      <button type="button" onClick={() => onOpenLive?.('live-1')}>
        Open live run
      </button>
    </div>
  ),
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

const widget = (config: Record<string, unknown>) =>
  ({ id: 'w1', type: 'video-activity', config }) as unknown as WidgetData;

const inShare = (
  loadKey: () => Promise<{ payload: unknown; denied: boolean }>
) =>
  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          load: () => Promise.resolve(null),
          loadKey,
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  };

const open = {
  selectedActivityId: 'va-1',
  selectedActivityTitle: 'Mitosis',
};

describe('SubShareVideoActivityWidget', () => {
  it('shows the activity the share carried, not a library', async () => {
    render(<SubShareVideoActivityWidget widget={widget(open)} />, {
      wrapper: inShare(() =>
        Promise.resolve({
          payload: { activity: { id: 'va-1', title: 'Mitosis' } },
          denied: false,
        })
      ),
    });

    expect(await screen.findByTestId('va-preview')).toHaveTextContent(
      'Mitosis'
    );
  });

  it('offers to launch the activity it is showing', async () => {
    render(<SubShareVideoActivityWidget widget={widget(open)} />, {
      wrapper: inShare(() =>
        Promise.resolve({
          payload: { activity: { id: 'va-1', title: 'Mitosis' } },
          denied: false,
        })
      ),
    });

    const panel = await screen.findByTestId('sub-launch');
    expect(panel).toHaveAttribute('data-kind', 'videoActivity');
    expect(panel).toHaveAttribute('data-widget', 'w1');
    expect(panel).toHaveTextContent('va-1');
  });

  it('swaps the preview for the live player and back', async () => {
    render(<SubShareVideoActivityWidget widget={widget(open)} />, {
      wrapper: inShare(() =>
        Promise.resolve({
          payload: { activity: { id: 'va-1', title: 'Mitosis' } },
          denied: false,
        })
      ),
    });

    fireEvent.click(
      await screen.findByRole('button', { name: 'Open live run' })
    );
    expect(screen.getByTestId('live-run')).toHaveTextContent('live-1');
    expect(screen.queryByTestId('va-preview')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Leave live run' }));
    expect(screen.getByTestId('va-preview')).toBeInTheDocument();
  });

  it('offers no launch when the activity did not come along', async () => {
    render(<SubShareVideoActivityWidget widget={widget(open)} />, {
      wrapper: inShare(() => Promise.resolve({ payload: null, denied: false })),
    });

    expect(await screen.findByText('No video activity')).toBeInTheDocument();
    expect(screen.queryByTestId('sub-launch')).not.toBeInTheDocument();
  });

  it('says so when the share does not name this reader', async () => {
    render(<SubShareVideoActivityWidget widget={widget(open)} />, {
      wrapper: inShare(() => Promise.resolve({ payload: null, denied: true })),
    });

    expect(await screen.findByText('Not shared with you')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Mitosis is only for the substitutes your teacher named on the share.'
      )
    ).toBeInTheDocument();
  });

  it('names the activity that did not come along', async () => {
    render(<SubShareVideoActivityWidget widget={widget(open)} />, {
      wrapper: inShare(() => Promise.resolve({ payload: null, denied: false })),
    });

    expect(await screen.findByText('No video activity')).toBeInTheDocument();
    expect(
      screen.getByText('Mitosis did not come along with the share.')
    ).toBeInTheDocument();
  });

  it('reads nothing when the widget had no activity open', () => {
    const loadKey = vi.fn();
    render(
      <SubShareVideoActivityWidget
        widget={widget({ selectedActivityId: null })}
      />,
      { wrapper: inShare(loadKey as never) }
    );

    expect(loadKey).not.toHaveBeenCalled();
    expect(screen.getByText('No video activity')).toBeInTheDocument();
  });
});
