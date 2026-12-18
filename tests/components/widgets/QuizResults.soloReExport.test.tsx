import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { QuizConfig, QuizData, QuizResponse } from '@/types';

const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { widgets: [] },
    updateWidget: vi.fn(),
    addWidget: vi.fn(),
    addToast,
    rosters: [],
  }),
}));
const { ensureGoogleScopeMock } = vi.hoisted(() => ({
  ensureGoogleScopeMock: vi.fn().mockResolvedValue('token-1'),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessQuizMediaResponse: () => false,
    canAccessFeature: () => false,
    refreshGoogleToken: () => Promise.resolve(null),
    googleAccessToken: 'token-1',
    ensureGoogleScope: ensureGoogleScopeMock,
    user: { uid: 'teacher-self' },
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

function makeQuiz(): QuizData {
  return {
    id: 'quiz-1',
    title: 'Sample Quiz',
    questions: [
      {
        id: 'q1',
        type: 'MC',
        text: 'Q1',
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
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

function soloConfig(): QuizConfig {
  return {
    view: 'results',
    plcMode: false,
    teacherName: 'Teacher Self',
  } as unknown as QuizConfig;
}

describe('QuizResults — solo Re-Export Sheet button', () => {
  beforeEach(() => {
    addToast.mockClear();
    mockExportResultsToSheet.mockClear();
    ensureGoogleScopeMock.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not render the Re-Export button before the first export (initialExportUrl is null)', () => {
    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={soloConfig()}
        onBack={vi.fn()}
        initialExportUrl={null}
      />
    );

    expect(
      screen.queryByRole('button', {
        name: /re-export sheet \(creates a new sheet\)/i,
      })
    ).toBeNull();
  });

  it('renders the Re-Export button when solo mode has an initialExportUrl', () => {
    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={soloConfig()}
        onBack={vi.fn()}
        initialExportUrl="https://docs.google.com/spreadsheets/d/OLD/edit"
      />
    );

    expect(
      screen.getByRole('button', {
        name: /re-export sheet \(creates a new sheet\)/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /open sheet/i })
    ).toBeInTheDocument();
  });

  it('Open Sheet links to the export URL in a new tab', () => {
    const exportUrl = 'https://docs.google.com/spreadsheets/d/OLD/edit';

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={soloConfig()}
        onBack={vi.fn()}
        initialExportUrl={exportUrl}
      />
    );

    const link = screen.getByRole('link', { name: /open sheet/i });
    expect(link).toHaveAttribute('href', exportUrl);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('clicking Re-Export calls exportResultsToSheet with plcMode false and shows a re-export toast', async () => {
    mockExportResultsToSheet.mockResolvedValue(
      'https://docs.google.com/spreadsheets/d/NEW/edit'
    );
    const onExportUrlSaved = vi.fn().mockResolvedValue(undefined);
    const onExportedResponseIdsSaved = vi.fn().mockResolvedValue(undefined);

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={soloConfig()}
        onBack={vi.fn()}
        initialExportUrl="https://docs.google.com/spreadsheets/d/OLD/edit"
        onExportUrlSaved={onExportUrlSaved}
        onExportedResponseIdsSaved={onExportedResponseIdsSaved}
      />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /re-export sheet \(creates a new sheet\)/i,
      })
    );

    await waitFor(() => {
      expect(mockExportResultsToSheet).toHaveBeenCalledTimes(1);
    });

    const callArgs = mockExportResultsToSheet.mock.calls[0];
    expect(callArgs[3]).toMatchObject({ plcMode: false });
    expect(ensureGoogleScopeMock).toHaveBeenCalledWith('drive.file', {
      interactive: true,
    });

    await waitFor(() => {
      expect(addToast).toHaveBeenCalledWith(
        expect.stringMatching(/re-exported.*previous sheet remains/i),
        'success'
      );
    });
    expect(onExportUrlSaved).toHaveBeenCalledWith(
      'https://docs.google.com/spreadsheets/d/NEW/edit'
    );
  });

  it('does NOT fire the re-export toast when this is the first export (no previousExportUrl)', async () => {
    mockExportResultsToSheet.mockResolvedValue(
      'https://docs.google.com/spreadsheets/d/FIRST/edit'
    );
    const onExportUrlSaved = vi.fn().mockResolvedValue(undefined);

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={soloConfig()}
        onBack={vi.fn()}
        initialExportUrl={null}
        onExportUrlSaved={onExportUrlSaved}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /export to sheets/i }));

    await waitFor(() => {
      expect(mockExportResultsToSheet).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(onExportUrlSaved).toHaveBeenCalled();
    });

    const reExportCalls = addToast.mock.calls.filter(([msg]) =>
      typeof msg === 'string' ? /re-exported/i.test(msg) : false
    );
    expect(reExportCalls).toHaveLength(0);
  });

  it('surfaces an error toast and keeps the previous URL when re-export rejects', async () => {
    mockExportResultsToSheet.mockRejectedValue(new Error('Drive 500'));
    const onExportUrlSaved = vi.fn().mockResolvedValue(undefined);

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={soloConfig()}
        onBack={vi.fn()}
        initialExportUrl="https://docs.google.com/spreadsheets/d/OLD/edit"
        onExportUrlSaved={onExportUrlSaved}
      />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /re-export sheet \(creates a new sheet\)/i,
      })
    );

    await waitFor(() => {
      const errorCalls = addToast.mock.calls.filter(
        ([, kind]) => kind === 'error'
      );
      expect(errorCalls.length).toBeGreaterThanOrEqual(1);
    });

    expect(onExportUrlSaved).not.toHaveBeenCalled();
    const successCalls = addToast.mock.calls.filter(
      ([, kind]) => kind === 'success'
    );
    expect(successCalls).toHaveLength(0);
  });
});

describe('QuizResults — PLC assignment with no shared sheet', () => {
  beforeEach(() => {
    addToast.mockClear();
    mockExportResultsToSheet.mockClear();
    ensureGoogleScopeMock.mockClear();
  });

  it('exports to the teacher personal sheet instead of erroring', async () => {
    mockExportResultsToSheet.mockResolvedValue(
      'https://docs.google.com/spreadsheets/d/MINE/edit'
    );
    const config = {
      ...soloConfig(),
      plcMode: true,
      plcSheetUrl: '',
    } as QuizConfig;

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={config}
        onBack={vi.fn()}
        initialExportUrl={null}
        plcSheetUrl={null}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /export to sheets/i }));

    await waitFor(() => {
      expect(mockExportResultsToSheet).toHaveBeenCalledTimes(1);
    });
    expect(mockExportResultsToSheet.mock.calls[0][3]).toMatchObject({
      plcMode: false,
    });
    expect(ensureGoogleScopeMock).toHaveBeenCalledWith('drive.file', {
      interactive: true,
    });
    expect(addToast).not.toHaveBeenCalledWith(expect.anything(), 'error');
    expect(
      await screen.findByRole('link', { name: /open sheet/i })
    ).toHaveAttribute(
      'href',
      'https://docs.google.com/spreadsheets/d/MINE/edit'
    );
  });

  it('never exports to a sheet named only by widget config', async () => {
    mockExportResultsToSheet.mockResolvedValue(
      'https://docs.google.com/spreadsheets/d/MINE/edit'
    );
    const config = {
      ...soloConfig(),
      plcMode: true,
      plcSheetUrl: 'https://docs.google.com/spreadsheets/d/FOREIGN/edit',
    } as QuizConfig;

    render(
      <QuizResults
        quiz={makeQuiz()}
        responses={[makeResponse('01')]}
        config={config}
        onBack={vi.fn()}
        initialExportUrl={null}
        plcSheetUrl={null}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /export to sheets/i }));

    await waitFor(() => {
      expect(mockExportResultsToSheet).toHaveBeenCalledTimes(1);
    });
    expect(mockExportResultsToSheet.mock.calls[0][3]).toMatchObject({
      plcMode: false,
      plcSheetUrl: undefined,
    });
  });
});
