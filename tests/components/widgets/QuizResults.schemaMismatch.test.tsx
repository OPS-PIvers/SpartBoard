import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { QuizConfig, QuizData, QuizResponse } from '@/types';

const addToast = vi.fn();
const updateWidget = vi.fn();
const addWidget = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { widgets: [] },
    updateWidget,
    addWidget,
    addToast,
    rosters: [],
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessQuizMediaResponse: () => false,
    canAccessFeature: () => false,
    refreshGoogleToken: () => Promise.resolve(null),
    googleAccessToken: 'token-1',
    ensureGoogleScope: vi.fn().mockResolvedValue('token-1'),
    user: { uid: 'user-1' },
    orgId: null,
    isExternalUser: false,
  }),
}));
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({
    plcs: [],
    clearPlcSharedSheetUrl: vi.fn(),
    setPlcSharedSheetUrl: vi.fn(),
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    byAssignmentPseudonym: new Map(),
  }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useClickOutside', () => ({ useClickOutside: vi.fn() }));

const mockExportResultsToSheet = vi.fn();
vi.mock('@/utils/quizDriveService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/quizDriveService')>();
  class MockQuizDriveService {
    exportResultsToSheet = mockExportResultsToSheet;
    createPlcSheetAndShare = vi.fn();
    regeneratePlcSheet = vi.fn();
  }
  return {
    ...actual,
    QuizDriveService: MockQuizDriveService,
  };
});

import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';
import { PlcSheetSchemaMismatchError } from '@/utils/quizDriveService';

const PLC_SHEET_URL = 'https://docs.google.com/spreadsheets/d/plc-sheet';
const RECOVERY_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/recovery-sheet';

function makeQuiz(): QuizData {
  return {
    id: 'quiz-1',
    title: 'Sample Quiz',
    questions: [
      {
        id: 'q1',
        type: 'MC',
        text: 'Q1 — added in member copy',
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
        timeLimit: 30,
        points: 1,
      },
      {
        id: 'q2',
        type: 'MC',
        text: 'Q2',
        correctAnswer: 'c',
        incorrectAnswers: ['d'],
        timeLimit: 30,
        points: 1,
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeResponse(pin: string): QuizResponse {
  return {
    studentUid: `uid-${pin}`,
    pin,
    classPeriod: 'Period 1',
    answers: [{ questionId: 'q1', answer: 'a', timestamp: 100 }],
    status: 'completed',
    submittedAt: 200,
    tabSwitchWarnings: 0,
  } as unknown as QuizResponse;
}

function makePlcConfig(): QuizConfig {
  return {
    view: 'results',
    plcMode: true,
    teacherName: 'Teacher A',
  } as unknown as QuizConfig;
}

const EXISTING_HEADERS = [
  'Timestamp',
  'Teacher',
  'Class Period',
  'Student',
  'PIN',
  'Status',
  'Score (%)',
  'Points Earned',
  'Max Points',
  'Warnings',
  'Submitted At',
  'Q1 (1pt): Q1 (lead original wording)',
];
const EXPECTED_HEADERS = [
  'Timestamp',
  'Teacher',
  'Class Period',
  'Student',
  'PIN',
  'Status',
  'Score (%)',
  'Points Earned',
  'Max Points',
  'Warnings',
  'Submitted At',
  'Q1 (1pt): Q1 — added in member copy',
  'Q2 (1pt): Q2',
];

describe('QuizResults — PLC schema mismatch recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExportResultsToSheet.mockReset();
  });

  it('renders a column-specific diff in the export-error banner when PlcSheetSchemaMismatchError fires', async () => {
    mockExportResultsToSheet.mockRejectedValueOnce(
      new PlcSheetSchemaMismatchError(
        'This PLC sheet was created with an older schema and cannot be appended to safely.',
        EXISTING_HEADERS,
        EXPECTED_HEADERS
      )
    );

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('1111')]}
        config={makePlcConfig()}
        onBack={vi.fn()}
        plcSheetUrl={PLC_SHEET_URL}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /export to sheets/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/12 column.*your quiz produces 13/i)
      ).toBeInTheDocument();
    });
  });

  it('shows an "Export to my own sheet" recovery button when the schema mismatch banner is visible', async () => {
    mockExportResultsToSheet.mockRejectedValueOnce(
      new PlcSheetSchemaMismatchError(
        'Schema mismatch.',
        EXISTING_HEADERS,
        EXPECTED_HEADERS
      )
    );

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('1111')]}
        config={makePlcConfig()}
        onBack={vi.fn()}
        plcSheetUrl={PLC_SHEET_URL}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /export to sheets/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export to my own sheet/i })
      ).toBeInTheDocument();
    });
  });

  it('clicking the recovery button calls exportResultsToSheet with plcMode false and renders the resulting URL', async () => {
    mockExportResultsToSheet
      .mockRejectedValueOnce(
        new PlcSheetSchemaMismatchError(
          'Schema mismatch.',
          EXISTING_HEADERS,
          EXPECTED_HEADERS
        )
      )
      .mockResolvedValueOnce(RECOVERY_SHEET_URL);

    const onExportUrlSaved = vi.fn().mockResolvedValue(undefined);

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('1111'), makeResponse('2222')]}
        config={makePlcConfig()}
        onBack={vi.fn()}
        plcSheetUrl={PLC_SHEET_URL}
        onExportUrlSaved={onExportUrlSaved}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /export to sheets/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export to my own sheet/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /export to my own sheet/i })
    );

    await waitFor(() => {
      expect(mockExportResultsToSheet).toHaveBeenCalledTimes(2);
    });

    const recoveryCallOpts = mockExportResultsToSheet.mock.calls[1][3] as {
      plcMode: boolean;
      plcSheetUrl: string | undefined;
    };
    expect(recoveryCallOpts.plcMode).toBe(false);
    expect(recoveryCallOpts.plcSheetUrl).toBeUndefined();

    await waitFor(() => {
      const link = screen.getByRole('link', { name: /open my sheet/i });
      expect(link).toHaveAttribute('href', RECOVERY_SHEET_URL);
    });

    expect(
      screen.queryByRole('button', { name: /export to my own sheet/i })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/exported to your own sheet/i)).toBeInTheDocument();

    expect(onExportUrlSaved).not.toHaveBeenCalled();
  });
});
