import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { WidgetData } from '@/types';
import {
  SubShareContentContext,
  type SubShareContentValue,
} from '@/context/SubShareContentContextValue';
import { FocusWidget } from './Widget';

const open = vi.fn();
vi.mock('firebase/functions', () => ({
  httpsCallable: () => (req: unknown) => open(req) as Promise<unknown>,
}));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget: vi.fn() }),
  useDashboardCanvasSelector: () => [],
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

describe('FocusWidget sub view when the check fails', () => {
  it('says the check failed, then recovers on Check again', async () => {
    open
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: { sessionId: null } });
    render(
      <SubShareContentContext.Provider
        value={{ shareId: 'sh1' } as SubShareContentValue}
      >
        <FocusWidget
          widget={
            {
              id: 'w1',
              type: 'focus',
              w: 400,
              h: 400,
              config: { classId: 'c1', className: 'Period 3' },
            } as unknown as WidgetData
          }
        />
      </SubShareContentContext.Provider>
    );
    expect(
      await screen.findByText("Couldn't check for a focus session")
    ).toBeInTheDocument();
    expect(
      screen.queryByText('No focus session running')
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(
      await screen.findByText('No focus session running')
    ).toBeInTheDocument();
  });
});
