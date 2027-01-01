import { expect, it, vi } from 'vitest';
import { updateWritingSession } from '@/hooks/useWritingAssignmentSessions';
import { WRITING_CLASS_WRITER } from './writingClassLifecycle';

vi.mock('@/hooks/useWritingAssignmentSessions', () => ({
  WRITING_RECORDS_COLLECTION: 'writing_assignment_records',
  updateWritingSession: vi.fn(() => Promise.resolve({ held: null })),
}));
vi.mock('@/utils/pointerWindowSync', () => ({}));

it('stamps the close on a Writing class so the last save still lands', async () => {
  await WRITING_CLASS_WRITER.closeClass('w1', 'c1', 500, false);
  expect(updateWritingSession).toHaveBeenCalledWith({
    sessionId: 'w1',
    periodAccess: { c1: { state: 'closed', closedAt: 500, pausedAt: 500 } },
    endIfAllClosed: true,
  });
});
