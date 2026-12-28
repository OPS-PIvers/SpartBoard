import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { WidgetData } from '@/types';
import { PersonalSpotifyPanel } from '@/components/widgets/MusicWidget/PersonalSpotifyPanel';

const MESSAGE = "Spotify disconnect didn't reach the server: offline.";

vi.mock('@/context/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ updateWidget: vi.fn() }),
}));
vi.mock('@/hooks/useSpotifyAuth', () => ({
  useSpotifyAuth: () => {
    const [state, setState] = useState<object>({
      status: 'connected',
      profile: { displayName: 'Ms. Lee' },
    });
    return {
      state,
      isPremium: true,
      connect: vi.fn(),
      disconnect: () => {
        setState({ status: 'error', message: MESSAGE });
        return Promise.resolve({ ok: false, message: MESSAGE });
      },
    };
  },
}));

describe('PersonalSpotifyPanel disconnect failure', () => {
  it('shows the message once, with Disconnect and Try again', async () => {
    render(
      <PersonalSpotifyPanel
        widget={{ id: 'w1', type: 'music' } as unknown as WidgetData}
        t={(key) => key.split('.').pop() ?? key}
      />
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'spotifyDisconnect' })
    );
    expect(screen.getAllByText(MESSAGE)).toHaveLength(1);
    expect(screen.queryByText('spotifyConnectError')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'spotifyTryAgain' })
    ).toBeInTheDocument();
  });
});
