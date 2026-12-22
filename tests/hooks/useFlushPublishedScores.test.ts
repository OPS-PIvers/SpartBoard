import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFlushPublishedScores } from '@/hooks/useFlushPublishedScores';
import {
  syncPublishedResponses,
  type PublishedScoreSource,
} from '@/hooks/quizAssignments/publishedScoreSync';

vi.mock('@/hooks/quizAssignments/publishedScoreSync', () => ({
  syncPublishedResponses: vi.fn(() => Promise.resolve(1)),
}));

interface Row {
  _responseKey?: string;
  points: number;
}

const source = {
  sessionsCollection: 'video_activity_sessions',
} as unknown as PublishedScoreSource<Row>;
const loadSource = () => Promise.resolve(source);
const rows = (ada: number): Row[] => [
  { _responseKey: 'ada', points: ada },
  { _responseKey: 'bo', points: 1 },
];
interface Props {
  id: string | undefined;
  responses: Row[];
}
const first: Props = { id: 'a1', responses: rows(2) };
const mount = () =>
  renderHook(
    (p: Props) =>
      useFlushPublishedScores({
        assignmentId: p.id,
        responses: p.responses,
        loadSource,
      }),
    { initialProps: first }
  );

describe('useFlushPublishedScores', () => {
  beforeEach(() => {
    vi.mocked(syncPublishedResponses).mockClear();
  });

  it('syncs a re-marked response when the widget closes at once', async () => {
    const view = mount();
    view.rerender({ id: 'a1', responses: rows(3) });
    await act(async () => {
      view.unmount();
      await Promise.resolve();
    });
    expect(syncPublishedResponses).toHaveBeenCalledWith('a1', source, ['ada']);
  });

  it('syncs when the assignment stops being watched', async () => {
    const view = mount();
    view.rerender({ id: 'a1', responses: rows(3) });
    await act(async () => {
      view.rerender({ id: undefined, responses: [] });
      await Promise.resolve();
    });
    expect(syncPublishedResponses).toHaveBeenCalledWith('a1', source, ['ada']);
  });

  it('writes nothing when no response changed', async () => {
    const view = mount();
    await act(async () => {
      view.unmount();
      await Promise.resolve();
    });
    expect(syncPublishedResponses).not.toHaveBeenCalled();
  });
});
