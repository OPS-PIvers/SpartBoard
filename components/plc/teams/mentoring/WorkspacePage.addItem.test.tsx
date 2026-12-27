import type { ContextType } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DashboardContext } from '@/context/DashboardContextValue';
import { TeamsMentoringDevHarness } from './dev/TeamsMentoringDevHarness';

vi.mock('@/hooks/useMentoring', async (original) => ({
  ...(await original<typeof import('@/hooks/useMentoring')>()),
  addWorkspaceActionItem: () => Promise.reject(new Error('refused')),
}));

it('keeps the typed action item and says so when it could not be saved', async () => {
  window.history.replaceState(null, '', '/?screen=workspace&role=member');
  const addToast = vi.fn();
  render(
    <DashboardContext.Provider
      value={{ addToast } as unknown as ContextType<typeof DashboardContext>}
    >
      <TeamsMentoringDevHarness />
    </DashboardContext.Provider>
  );
  const add = screen
    .getAllByRole('button')
    .find((b) => b.dataset.tour === 'teams.workspace.add-action-item');
  fireEvent.click(add as HTMLElement);
  const input = screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Action items',
  });
  fireEvent.change(input, { target: { value: 'Visit a class' } });
  fireEvent.submit(input.closest('form') as HTMLFormElement);
  await waitFor(() =>
    expect(addToast).toHaveBeenCalledWith(
      "Couldn't save your changes. Please try again.",
      'error'
    )
  );
  expect(input.value).toBe('Visit a class');
  window.history.replaceState(null, '', '/');
});
