import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import { QuizManager } from '@/components/widgets/QuizWidget/components/QuizManager';
import type { QuestionBankMetadata, QuizConfig } from '@/types';
import type { BankSource } from '@/hooks/useBankSources';
import type { QuizManagerFlatProps } from '@/components/widgets/QuizWidget/components/quizManagerProps';
import { groupQuizManagerProps } from '@/components/widgets/QuizWidget/components/groupQuizManagerProps';

vi.mock('@/hooks/useLibraryPlacements', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/hooks/useLibraryPlacements')>();
  const placements = {
    byKey: new Map(),
    loading: false,
    place: vi.fn(),
    unplace: vi.fn(),
  };
  return { ...actual, useLibraryPlacements: () => placements };
});

vi.mock('@/components/common/library/lastLibraryLocation', () => ({
  readLastLibraryLocation: () => Promise.resolve(null),
  saveLastLibraryLocation: vi.fn(),
  resetLastLibraryLocationCache: vi.fn(),
}));

vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({ plcs: [{ id: 'plc-1', name: 'Grade 7 Science' }] }),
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

vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({ rubrics: [] }),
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

const CONFIG = {
  view: 'manager',
  managerTab: 'banks',
  plcMode: false,
  teacherName: '',
} as unknown as QuizConfig;

const BANK: QuestionBankMetadata = {
  id: 'bank-1',
  title: 'Cells Bank',
  driveFileId: 'drive-bank-1',
  questionCount: 12,
  targetIds: ['t1', 't2', 't3'],
  targetCounts: { t1: 4, t2: 4, t3: 4 },
  sync: { groupId: 'g1', plcIds: ['plc-1'] },
  createdAt: 1000,
  updatedAt: 2000,
};

const SHARED: BankSource = {
  key: 'g9',
  kind: 'plc',
  bankId: 'their-bank',
  syncGroupId: 'g9',
  title: 'Genetics Bank',
  questionCount: 30,
  targetIds: [],
  targetCounts: {},
  plcId: 'plc-1',
  plcName: 'Grade 7 Science',
  sharedByName: 'Pat Teacher',
};

function renderBanks(overrides: Partial<QuizManagerFlatProps> = {}) {
  const onNewBank = vi.fn();
  const onEditBank = vi.fn();
  render(
    <QuizManager
      {...groupQuizManagerProps({
        userId: 'teacher-1',
        quizzes: [],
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
        config: CONFIG,
        managerTab: 'banks',
        banks: [BANK],
        sharedBankSources: [SHARED],
        onNewBank,
        onEditBank,
        ...overrides,
      })}
    />
  );
  return { onNewBank, onEditBank };
}

describe('QuizManager — Banks tab', () => {
  it('renders bank cards', () => {
    renderBanks();
    expect(screen.getByText('Cells Bank')).toBeInTheDocument();
    expect(
      screen.getByText(/12 questions · 3 targets · updated/)
    ).toBeInTheDocument();
  });

  it('routes the header action to onNewBank', () => {
    const { onNewBank } = renderBanks();
    fireEvent.click(screen.getAllByRole('button', { name: /^New/ })[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: /Create bank/ }));
    expect(onNewBank).toHaveBeenCalledTimes(1);
  });

  it('hides the Banks tab when no banks prop is provided', () => {
    renderBanks({ banks: undefined, managerTab: 'library' });
    expect(screen.queryByRole('tab', { name: /Banks/ })).toBeNull();
  });
});

describe('QuizManager — selecting banks in the library', () => {
  const QUIZ = {
    id: 'quiz-1',
    title: 'Cells Quiz',
    driveFileId: 'drive-quiz-1',
    questionCount: 5,
    createdAt: 1000,
    updatedAt: 2000,
  } as QuizManagerFlatProps['quizzes'][number];

  it('gives bank rows a checkbox and shares picked quizzes and banks together', () => {
    const onBulkShareWithPlc = vi.fn();
    renderBanks({
      managerTab: 'library',
      config: { ...CONFIG, managerTab: 'library' },
      quizzes: [QUIZ],
      onBulkShareWithPlc,
    });
    fireEvent.click(screen.getByTitle('Enter selection mode'));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Cells Bank' })
    );
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Cells Quiz' })
    );
    fireEvent.click(screen.getByRole('button', { name: /Share with PLC/ }));
    expect(onBulkShareWithPlc).toHaveBeenCalledWith([QUIZ], [BANK]);
  });

  it('counts a picked bank in the selection bar', () => {
    renderBanks({
      managerTab: 'library',
      config: { ...CONFIG, managerTab: 'library' },

      onBulkDeleteBanks: vi.fn().mockResolvedValue(true),
    });
    fireEvent.click(screen.getByTitle('Enter selection mode'));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Cells Bank' })
    );
    expect(screen.getByText(/1 selected/i)).toBeInTheDocument();
  });

  it('shares picked banks from the Question banks view too', () => {
    const onBulkShareWithPlc = vi.fn();
    renderBanks({ onBulkShareWithPlc });
    fireEvent.click(screen.getByTitle('Enter selection mode'));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Cells Bank' })
    );
    fireEvent.click(screen.getByRole('button', { name: /Share with PLC/ }));
    expect(onBulkShareWithPlc).toHaveBeenCalledWith([], [BANK]);
  });

  it('keeps only the banks picked when their delete is cancelled after the quizzes go', async () => {
    const onBulkDelete = vi.fn().mockResolvedValue(true);
    const onBulkDeleteBanks = vi.fn().mockResolvedValue(false);
    renderBanks({
      managerTab: 'library',
      config: { ...CONFIG, managerTab: 'library' },
      quizzes: [QUIZ],
      onBulkDelete,
      onBulkDeleteBanks,
    });
    fireEvent.click(screen.getByTitle('Enter selection mode'));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Cells Bank' })
    );
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Cells Quiz' })
    );
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }));
    expect(await screen.findByText(/1 selected/i)).toBeInTheDocument();
    expect(onBulkDelete).toHaveBeenCalledWith([QUIZ]);
    expect(onBulkDeleteBanks).toHaveBeenCalledWith([BANK]);
    expect(
      screen.getByRole('checkbox', { name: 'Deselect Cells Bank' })
    ).toBeInTheDocument();
  });
});
