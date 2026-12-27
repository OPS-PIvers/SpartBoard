import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlashcardAssignment } from '@/types';
import { FlashcardAssignmentRow } from './FlashcardAssignmentRow';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ rosters: [], addToast: vi.fn() }),
}));
vi.mock('@/hooks/usePeriodAccess', () => ({
  usePeriodAccess: () => ({ startAll: vi.fn(), pauseAll: vi.fn() }),
}));
vi.mock('@/hooks/usePeriodRunner', () => ({
  usePeriodRunner: () => vi.fn(),
}));

const assignment = (extra: Partial<FlashcardAssignment>) =>
  ({
    id: 'f1',
    sessionId: 's1',
    setTitle: 'Spanish verbs',
    createdAt: 1,
    ...extra,
  }) as unknown as FlashcardAssignment;

const openRow = async (a: FlashcardAssignment, mode: 'active' | 'archive') => {
  const onMonitor = vi.fn();
  const onResults = vi.fn();
  const noop = vi.fn();
  render(
    <FlashcardAssignmentRow
      assignment={a}
      mode={mode}
      tourIndex={0}
      onMonitor={onMonitor}
      onResults={onResults}
      onPublishScores={noop}
      onUnpublishScores={noop}
      onEnd={noop}
      onReopen={noop}
      onDelete={noop}
    />
  );
  await userEvent.click(screen.getByRole('button', { name: 'Spanish verbs' }));
  return { onMonitor, onResults };
};

describe('FlashcardAssignmentRow row open', () => {
  it('opens Monitor on a live assignment', async () => {
    const { onMonitor, onResults } = await openRow(assignment({}), 'active');
    expect(onMonitor).toHaveBeenCalledTimes(1);
    expect(onResults).not.toHaveBeenCalled();
  });

  it('opens Results on a paused assignment', async () => {
    const { onMonitor, onResults } = await openRow(
      assignment({
        periodAccess: { p1: { state: 'closed' } },
      } as unknown as Partial<FlashcardAssignment>),
      'active'
    );
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onMonitor).not.toHaveBeenCalled();
  });

  it('opens Results on an ended assignment', async () => {
    const { onMonitor, onResults } = await openRow(assignment({}), 'archive');
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onMonitor).not.toHaveBeenCalled();
  });
});
