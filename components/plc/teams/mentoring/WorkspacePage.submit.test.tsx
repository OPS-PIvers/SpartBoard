import type { ContextType } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DashboardContext } from '@/context/DashboardContextValue';
import { TeamsMentoringDevHarness } from './dev/TeamsMentoringDevHarness';

vi.mock('@/hooks/useMentoring', async (original) => ({
  ...(await original<typeof import('@/hooks/useMentoring')>()),
  submitMentoringTask: () => Promise.reject(new Error('offline')),
}));

it('says so when a task could not be submitted', async () => {
  window.history.replaceState(null, '', '/?screen=workspace&role=member');
  const addToast = vi.fn();
  render(
    <DashboardContext.Provider
      value={{ addToast } as unknown as ContextType<typeof DashboardContext>}
    >
      <TeamsMentoringDevHarness />
    </DashboardContext.Provider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
  await waitFor(() =>
    expect(addToast).toHaveBeenCalledWith(
      'The task was not submitted. Try again.',
      'error'
    )
  );
  window.history.replaceState(null, '', '/');
});
