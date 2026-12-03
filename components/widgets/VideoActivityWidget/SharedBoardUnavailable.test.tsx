import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardContext } from '@/context/DashboardContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { WidgetData } from '@/types';
import { VideoActivityWidget } from './Widget';

const shared = vi.hoisted(() => ({
  status: 'none',
}));

vi.mock('@/hooks/useSharedBoardItem', () => ({
  useSharedBoardItem: (_kind: string, ownerUid: string | null | undefined) =>
    // Off for the owner, as the real hook is.
    ownerUid === 'me'
      ? { status: 'off', item: null }
      : { status: shared.status, item: null },
  useSharedBoardItemPublisher: vi.fn(),
}));

const widget = {
  id: 'w1',
  type: 'video-activity',
  config: {
    view: 'monitor',
    selectedActivityId: 'va-1',
    selectedActivityTitle: 'Cell video',
    selectedActivityOwnerUid: 'host',
  },
} as unknown as WidgetData;

const renderWidget = (w: WidgetData = widget) =>
  render(
    <DashboardContext.Provider
      value={
        {
          activeDashboard: {
            linkedShareHostUid: 'host',
            linkedShareHostName: 'Ms. Rivera',
          },
        } as unknown as DashboardContextValue
      }
    >
      <VideoActivityWidget widget={w} />
    </DashboardContext.Provider>
  );

describe('VideoActivityWidget on a shared board', () => {
  beforeEach(() => {
    shared.status = 'none';
  });

  it("shows a notice, not the viewer's own library, when the colleague's copy is missing", () => {
    renderWidget();
    expect(
      screen.getByText(/isn't available on this board yet/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'It should appear here after Ms. Rivera next opens this board.'
      )
    ).toBeInTheDocument();
  });

  it('hands the viewer their own widget once the owner is stamped as them', () => {
    // The own widget needs auth, so reaching it throws here; the notice never renders.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      renderWidget({
        ...widget,
        config: { ...widget.config, selectedActivityOwnerUid: 'me' },
      })
    ).toThrow('useAuth must be used within AuthProvider');
    expect(screen.queryByText(/isn't available/)).not.toBeInTheDocument();
  });

  it("shows a loading state while the colleague's copy loads", () => {
    shared.status = 'pending';
    renderWidget();
    expect(screen.getByText('Loading video activity…')).toBeInTheDocument();
    expect(screen.queryByText(/isn't available/)).not.toBeInTheDocument();
  });
});
