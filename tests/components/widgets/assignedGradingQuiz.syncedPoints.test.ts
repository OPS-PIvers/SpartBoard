import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import {
  gradingSourceOf,
  useGradingQuizzes,
} from '@/components/widgets/QuizWidget/components/assignedGradingQuiz';
import type { QuizAssignment, QuizData, QuizMetadata } from '@/types';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

it('keeps the synced points when the assigned copy cannot be read', async () => {
  const assignment = {
    id: 'a1',
    quizId: 'quiz1',
    frozenDriveFileId: 'frozen',
    syncedPoints: { version: 2, at: 5, points: { w1: 10 } },
  } as unknown as QuizAssignment;
  const meta = { id: 'quiz1', driveFileId: 'library' } as QuizMetadata;
  const source = gradingSourceOf(assignment, meta);
  const sources = [source];
  const loaders = {
    loadQuizFile: ({ driveFileId }: QuizMetadata) =>
      driveFileId === 'frozen'
        ? Promise.reject(new Error('gone'))
        : Promise.resolve({
            questions: [{ id: 'w1', type: 'free-response', points: 4 }],
          } as unknown as QuizData),
  };
  const { result } = renderHook(() => useGradingQuizzes(sources, loaders));
  await waitFor(() =>
    expect(result.current[source.key]?.questions[0].points).toBe(10)
  );
});
