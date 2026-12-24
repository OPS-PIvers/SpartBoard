import { describe, it, expect, vi } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import '@/i18n';

import { QuizManager } from '@/components/widgets/QuizWidget/components/QuizManager';
import type { ClassRoster, QuizConfig, QuizMetadata, QuizData } from '@/types';
import { pinAssignClock } from '@/tests/helpers/pinAssignClock';
import { groupQuizManagerProps } from '@/components/widgets/QuizWidget/components/groupQuizManagerProps';

pinAssignClock();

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

vi.mock('@/hooks/useLastQuizAssignSettings', () => ({
  useLastQuizAssignSettings: (_uid: string, enabled: boolean) => ({
    lastUsed: enabled
      ? {
          sessionMode: 'student',
          sessionOptions: { blockCopyPaste: true, streakBonusEnabled: true },
          attemptLimit: 5,
        }
      : null,
    loaded: true,
    save: vi.fn(),
  }),
}));

const ROSTERS: ClassRoster[] = [
  {
    id: 'r1',
    name: 'Period 1',
    students: [],
    source: 'manual',
  } as unknown as ClassRoster,
  {
    id: 'r2',
    name: 'Period 2',
    source: 'manual',
    defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
    students: [
      {
        id: 's1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        pin: '01',
        classLinkSourcedId: 'SID-1',
      },
    ],
  } as unknown as ClassRoster,
];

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

vi.mock('@/hooks/useLastAssignSettings', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useLastAssignSettings')>()),
  useLastAssignSettings: () => ({
    lastUsed: null,
    loaded: true,
    save: vi.fn(),
  }),
}));

describe('QuizManager assign quiz data', () => {
  const renderManager = (
    onLoadQuizData: (q: QuizMetadata) => Promise<QuizData>
  ) =>
    render(
      <QuizManager
        {...groupQuizManagerProps({
          quizzes: [makeQuizMeta()],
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
          onLoadQuizData,
          rosters: ROSTERS,
          config: BASE_CONFIG,
          managerTab: 'library',
        })}
      />
    );

  const openAssign = async () => {
    fireEvent.click(await screen.findByRole('button', { name: /^assign$/i }));
    return screen.findByRole('dialog', { name: /chapter 5 review/i });
  };

  it('loads the quiz again each time the assign stepper reopens for it', async () => {
    const quizData = {
      id: 'quiz-1',
      title: 'Chapter 5 Review',
      questions: [],
    } as unknown as QuizData;
    const onLoadQuizData = vi.fn(() => Promise.resolve(quizData));
    renderManager(onLoadQuizData);

    const dialog = await openAssign();
    await waitFor(() => expect(onLoadQuizData).toHaveBeenCalledTimes(1));
    expect(onLoadQuizData).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'quiz-1' })
    );

    fireEvent.click(
      within(dialog).getByRole('button', { name: /close|cancel/i })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /chapter 5 review/i })
      ).not.toBeInTheDocument()
    );

    await openAssign();
    await waitFor(() => expect(onLoadQuizData).toHaveBeenCalledTimes(2));
    expect(onLoadQuizData).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'quiz-1' })
    );
  });
});
