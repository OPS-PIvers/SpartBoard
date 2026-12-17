import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePartSessions } from '@/components/professionalLearning/manage/usePartSessions';
import { newModule } from '@/config/professionalLearningModules';

const { publishPartSessions, readPartSessions } = vi.hoisted(() => ({
  publishPartSessions: vi.fn(() => Promise.resolve(1)),
  readPartSessions: vi.fn(() =>
    Promise.resolve(
      new Map([
        [
          'done',
          {
            kind: 'quiz',
            itemId: 'q1',
            sessionId: 's0',
            variant: '',
            code: 'X',
          },
        ],
      ])
    )
  ),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  publishPartSessions,
  readPartSessions,
}));
vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({
    quizzes: [{ id: 'q1', driveFileId: 'dq' }],
    loadQuizData: () => Promise.resolve({ id: 'q1', questions: [] }),
  }),
}));
vi.mock('@/hooks/useVideoActivity', () => ({
  useVideoActivity: () => ({ activities: [], loadActivityData: vi.fn() }),
}));
vi.mock('@/hooks/useGuidedLearning', () => ({
  useGuidedLearning: () => ({
    sets: [{ id: 'g1', driveFileId: 'dg' }],
    loadSetData: () => Promise.resolve({ id: 'g1', steps: [] }),
  }),
}));
vi.mock('@/hooks/useFlashcardSets', () => ({
  useFlashcardSets: () => ({ sets: [{ id: 'f1', cards: [] }] }),
}));
vi.mock('@/components/widgets/MiniApp/hooks/useMiniAppSync', () => ({
  useMiniAppSync: () => ({ library: [{ id: 'a1', html: '<p>' }] }),
}));

const base = newModule('m1', 'a@orono.k12.mn.us', 'A', 1);
const part = (id: string, kind: string, itemId: string, req = 'none') => ({
  id,
  kind,
  title: '',
  itemId,
  requirement: { kind: req },
});

describe('usePartSessions', () => {
  it('sends each new activity Part once and skips ones with a session', async () => {
    const { result } = renderHook(() => usePartSessions());
    await result.current({
      ...base,
      status: 'published',
      parts: [
        part('done', 'quiz', 'q1'),
        part('gl', 'guided-learning', 'g1', 'submit'),
        part('ma', 'mini-app', 'a1'),
        part('fc', 'flashcards', 'f1', 'submit'),
        part('read', 'link', ''),
      ] as typeof base.parts,
    });
    expect(publishPartSessions).toHaveBeenCalledTimes(1);
    expect(publishPartSessions).toHaveBeenCalledWith('m1', {
      gl: { id: 'g1', steps: [] },
      ma: { id: 'a1', html: '<p>' },
      fc: { id: 'f1', cards: [] },
    });
  });

  it('refuses an activity that is not in the Library', async () => {
    const { result } = renderHook(() => usePartSessions());
    await expect(
      result.current({
        ...base,
        status: 'published',
        parts: [part('v', 'video-activity', 'v9')] as typeof base.parts,
      })
    ).rejects.toThrow('activity-missing');
  });
});
