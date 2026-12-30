import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Plc, PlcCommonAssessment } from '@/types';
import { PlcAssessmentList } from '@/components/plc/assessments/PlcAssessmentList';

const counter = vi.hoisted(() => ({ rows: 0 }));

vi.mock('@dnd-kit/sortable', async (importActual) => {
  const actual = await importActual<typeof import('@dnd-kit/sortable')>();
  return {
    ...actual,
    useSortable: (args: Parameters<typeof actual.useSortable>[0]) => {
      counter.rows += 1;
      return actual.useSortable(args);
    },
  };
});

vi.mock('react-i18next', () => {
  const translation = {
    i18n: { language: 'en' },
    t: (_k: string, o?: Record<string, unknown>) =>
      ((o?.defaultValue as string) ?? _k).replace(
        '{{title}}',
        o?.title as string
      ),
  };
  return { useTranslation: () => translation };
});

const state = vi.hoisted(() => ({
  boardWidgets: [] as { id: string; type: string }[],
  inLibrary: [] as string[],
}));
const addWidget = vi.fn();
const setPendingQuizReveal = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    addToast: vi.fn(),
    activeDashboard: { widgets: state.boardWidgets },
    addWidget,
    updateWidget: vi.fn(),
    bringToFront: vi.fn(),
    setPendingQuizReveal,
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-alice' },
    canAccessFeature: () => false,
    getAssignmentMode: () => 'submissions',
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showPrompt: vi.fn() }),
}));
vi.mock('@/hooks/usePaperAnswerSheetsGate', () => ({
  usePaperAnswerSheetsGate: () => false,
}));
vi.mock('@/hooks/useSyncedQuizGroups', () => {
  const result = { groups: new Map(), loading: false };
  return { useSyncedQuizGroupsByIds: () => result };
});
vi.mock('@/components/plc/PlcNewQuizAssignmentModal', () => ({
  PlcNewQuizAssignmentModal: () => <div data-testid="library-assign-modal" />,
}));

const ASSESSMENT_COUNT = 200;
const assessments: PlcCommonAssessment[] = Array.from(
  { length: ASSESSMENT_COUNT },
  (_, i) => ({
    id: `a-${i}`,
    title: `Assessment ${String(i).padStart(3, '0')}`,
    kind: 'quiz',
    syncGroupId: `g-${i}`,
    status: 'active',
    createdBy: 'uid-alice',
    createdAt: 1000 + i,
    updatedAt: 2000 + i,
  })
);

vi.mock('@/context/usePlcContext', () => {
  const empty = { data: [], loading: false, error: null, enabled: true };
  const members: never[] = [];
  return {
    useCanEditPlcContent: () => true,
    usePlcActions: () => ({
      updateAssessment: vi.fn(),
      archiveQuiz: vi.fn(),
      restoreQuiz: vi.fn(),
    }),
    usePlcAggregatesData: () => empty,
    usePlcAssessmentsData: () => slice,
    usePlcMembers: () => members,
  };
});
const slice = {
  data: assessments,
  loading: false,
  error: null,
  enabled: true,
};
vi.mock('@/hooks/usePlcQuizzes', () => {
  const result = { quizzes: [], loading: false, error: null };
  return { usePlcQuizzes: () => result };
});
vi.mock('@/hooks/usePlcVideoActivities', () => {
  const result = { videoActivities: [] };
  return { usePlcVideoActivities: () => result };
});
vi.mock('@/hooks/usePlcFolders', () => {
  const result = {
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    reorderSiblings: vi.fn(),
    moveItem: vi.fn(),
    moveEntry: vi.fn(),
    reorderEntries: vi.fn(),
  };
  return { usePlcFolders: () => result };
});
vi.mock('@/hooks/usePlcQuizActions', () => ({
  usePlcQuizActions: () => ({
    importQuiz: vi.fn(),
    assignQuiz: vi.fn(),
    editQuiz: vi.fn(),
    openVersionHistory: vi.fn(),
    openSharePicker: vi.fn(),
    busy: false,
    isDriveConnected: true,
    isInLibrary: (groupId: string) => state.inLibrary.includes(groupId),
    modals: null,
  }),
}));

const plc: Plc = {
  id: 'plc-1',
  name: 'English 9',
  leadUid: 'uid-alice',
  members: {},
  memberUids: ['uid-alice'],
  memberEmails: {},
  createdAt: 1000,
  updatedAt: 2000,
};

describe(
  'PlcAssessmentList row renders with 200 assessments',
  { timeout: 60_000 },
  () => {
    beforeEach(() => {
      state.boardWidgets = [];
      state.inLibrary = [];
      addWidget.mockClear();
      setPendingQuizReveal.mockClear();
    });

    it('renders no row when a dialog opens or the board changes', () => {
      const onClose = vi.fn();
      const view = render(
        <PlcAssessmentList plc={plc} onCloseDashboard={onClose} />
      );
      expect(screen.getAllByTestId('assessment-row')).toHaveLength(
        ASSESSMENT_COUNT
      );
      counter.rows = 0;

      fireEvent.click(
        screen.getByRole('button', { name: 'Assign from my library' })
      );
      expect(screen.getByTestId('library-assign-modal')).toBeInTheDocument();
      state.boardWidgets = [{ id: 'w1', type: 'clock' }];
      view.rerender(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);

      expect(counter.rows).toBe(0);
    });

    it('keeps row actions on the latest board', () => {
      state.inLibrary = ['g-0'];
      const view = render(
        <PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />
      );
      state.boardWidgets = [{ id: 'quiz-1', type: 'quiz' }];
      const onClose = vi.fn();
      view.rerender(<PlcAssessmentList plc={plc} onCloseDashboard={onClose} />);
      const row = screen
        .getByText('Assessment 000')
        .closest('li') as HTMLElement;
      fireEvent.click(
        within(row).getAllByRole('button', {
          name: 'Show in my Quiz library',
        })[0]
      );
      expect(setPendingQuizReveal).toHaveBeenCalledWith({
        syncGroupId: 'g-0',
        target: 'library',
        widgetId: 'quiz-1',
      });
      expect(addWidget).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  }
);
