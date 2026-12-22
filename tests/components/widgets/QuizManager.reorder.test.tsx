import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import {
  QuizManager,
  SORT_COMPARATORS,
} from '@/components/widgets/QuizWidget/components/QuizManager';
import type { QuizConfig, QuizMetadata } from '@/types';
import { groupQuizManagerProps } from '@/components/widgets/QuizWidget/components/groupQuizManagerProps';

vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({ plcs: [] }),
}));

vi.mock('@/hooks/usePlcQuizzes', () => ({
  usePlcQuizzes: () => ({ quizzes: [], loading: false, error: null }),
}));

vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    moveItem: vi.fn(),
  }),
}));

vi.mock('@/hooks/useSessionViewCount', () => ({
  useSessionViewCount: () => ({ count: 0 }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1', displayName: 'Test Teacher' },
    canAccessQuizMediaResponse: vi.fn(() => false),
    canAccessFeature: vi.fn(() => false),
  }),
}));

const BASE_CONFIG: QuizConfig = {
  view: 'manager',
  managerTab: 'library',
  plcMode: false,
  teacherName: '',
} as unknown as QuizConfig;

function makeQuizMeta(overrides: Partial<QuizMetadata> = {}): QuizMetadata {
  return {
    id: 'quiz-1',
    title: 'Chapter 5 Review',
    driveFileId: 'drive-1',
    questionCount: 5,
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

describe('QuizManager reorder — backward-compat (no order fields)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders quizzes in input order when no order field is set and default sort is active', async () => {
    const quizzes: QuizMetadata[] = [
      makeQuizMeta({ id: 'q1', title: 'Quiz A', updatedAt: 3000 }),
      makeQuizMeta({ id: 'q2', title: 'Quiz B', updatedAt: 2000 }),
      makeQuizMeta({ id: 'q3', title: 'Quiz C', updatedAt: 1000 }),
    ];

    render(
      <QuizManager
        {...groupQuizManagerProps({
          quizzes,
          loading: false,
          error: null,
          onNew: vi.fn(),
          onImport: vi.fn(),
          onEdit: vi.fn(),
          onPreview: vi.fn(),
          onAssign: vi.fn(),
          onResults: vi.fn(),
          onDelete: vi.fn(),
          onShare: vi.fn(),
          rosters: [],
          config: BASE_CONFIG,
          managerTab: 'library',
        })}
      />
    );

    const titles = await waitFor(() => {
      const els = screen.getAllByText(/Quiz [ABC]/);
      expect(els.length).toBeGreaterThanOrEqual(3);
      return els.map((el) => el.textContent);
    });

    const indexA = titles.findIndex((t) => t?.includes('Quiz A'));
    const indexB = titles.findIndex((t) => t?.includes('Quiz B'));
    const indexC = titles.findIndex((t) => t?.includes('Quiz C'));
    expect(indexA).toBeLessThan(indexB);
    expect(indexB).toBeLessThan(indexC);
  });
});

describe('QuizManager reorder — manual comparator', () => {
  const manualComparator = (a: QuizMetadata, b: QuizMetadata): number =>
    SORT_COMPARATORS.manual(a, b, 'asc');

  it('orders quizzes by order field ascending when manual sort is applied', () => {
    const quizzes: QuizMetadata[] = [
      makeQuizMeta({ id: 'q3', order: 2 }),
      makeQuizMeta({ id: 'q1', order: 0 }),
      makeQuizMeta({ id: 'q2', order: 1 }),
    ];

    const sorted = [...quizzes].sort(manualComparator);
    expect(sorted.map((q) => q.id)).toEqual(['q1', 'q2', 'q3']);
  });

  it('treats missing order as 0 (stable for quizzes never reordered)', () => {
    const quizzes: QuizMetadata[] = [
      makeQuizMeta({ id: 'qa' }), // order undefined → treated as 0
      makeQuizMeta({ id: 'qb', order: 1 }),
    ];

    const sorted = [...quizzes].sort(manualComparator);
    expect(sorted[0].id).toBe('qa');
    expect(sorted[1].id).toBe('qb');
  });
});

describe('QuizManager reorder — onReorderQuizzes callback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes onReorderQuizzes down so useSortableReorder can call it on commit', async () => {
    const onReorderQuizzes = vi.fn().mockResolvedValue(undefined);

    const quizzes: QuizMetadata[] = [
      makeQuizMeta({ id: 'q1', title: 'Quiz One' }),
      makeQuizMeta({ id: 'q2', title: 'Quiz Two' }),
    ];

    render(
      <QuizManager
        {...groupQuizManagerProps({
          quizzes,
          loading: false,
          error: null,
          onNew: vi.fn(),
          onImport: vi.fn(),
          onEdit: vi.fn(),
          onPreview: vi.fn(),
          onAssign: vi.fn(),
          onResults: vi.fn(),
          onDelete: vi.fn(),
          onShare: vi.fn(),
          rosters: [],
          config: BASE_CONFIG,
          managerTab: 'library',
          onReorderQuizzes,
        })}
      />
    );

    await screen.findByText('Quiz One');
    await screen.findByText('Quiz Two');

    expect(onReorderQuizzes).not.toHaveBeenCalled();
  });

  it('does not call onReorderQuizzes on mount — no writes for existing users', async () => {
    const onReorderQuizzes = vi.fn();

    render(
      <QuizManager
        {...groupQuizManagerProps({
          quizzes: [makeQuizMeta({ id: 'existing-quiz' })],
          loading: false,
          error: null,
          onNew: vi.fn(),
          onImport: vi.fn(),
          onEdit: vi.fn(),
          onPreview: vi.fn(),
          onAssign: vi.fn(),
          onResults: vi.fn(),
          onDelete: vi.fn(),
          onShare: vi.fn(),
          rosters: [],
          config: BASE_CONFIG,
          managerTab: 'library',
          onReorderQuizzes,
        })}
      />
    );

    await screen.findByText('Chapter 5 Review');

    expect(onReorderQuizzes).not.toHaveBeenCalled();
  });
});
