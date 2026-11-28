/**
 * Tests for PlcNewVideoActivityAssignmentModal on the assign stepper.
 *
 * Mocking strategy:
 *   - useVideoActivity: activities list with one item carrying a behavior.
 *     loadActivityData returns fake data.
 *   - useVideoActivityAssignments: createAssignment spy.
 *   - useAuth, useDashboard: stubs.
 *   - Heavy side-effects (Drive sheet, syncedVideoActivityGroups,
 *     attachSyncLinkage) mocked.
 *   - PlcSharePickerModal mocked as a sentinel that immediately calls onPick.
 */

import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
} from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { PlcNewVideoActivityAssignmentModal } from '@/components/plc/PlcNewVideoActivityAssignmentModal';
import type { Plc, ClassRoster, VideoActivityMetadata } from '@/types';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

const mockCreateAssignment = vi.fn();
const mockLoadActivityData = vi.fn();
const mockAttachSyncLinkage = vi.fn();
const mockDetachSyncLinkage = vi.fn();
const mockAddToast = vi.fn();

const fakeActivity: VideoActivityMetadata = {
  id: 'va-1',
  title: 'Cell Division',
  youtubeUrl: 'https://youtube.com/watch?v=abc',
  driveFileId: 'drive-1',
  questionCount: 5,
  createdAt: 1000,
  updatedAt: 2000,
  behavior: {
    sessionMode: 'auto',
    sessionOptions: {
      tabWarningsEnabled: false,
      showResultToStudent: true,
      showCorrectAnswerToStudent: false,
      showCorrectOnBoard: false,
      shuffleQuestions: false,
      shuffleAnswerOptions: true,
      rewindOnIncorrectSeconds: 10,
      pointPenaltyOnIncorrect: 0,
      scoreVisibility: 'score-only',
    },
    attemptLimit: 2,
  },
};

vi.mock('@/hooks/useVideoActivity', () => ({
  useVideoActivity: vi.fn(() => ({
    activities: [fakeActivity],
    loadActivityData: mockLoadActivityData,
    attachSyncLinkage: mockAttachSyncLinkage,
    detachSyncLinkage: mockDetachSyncLinkage,
    isDriveConnected: true,
    saveActivity: vi.fn(),
    deleteActivity: vi.fn(),
  })),
}));

vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: vi.fn(() => ({
    createAssignment: mockCreateAssignment,
  })),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: {
      uid: 'uid-teacher',
      displayName: 'Ms. Smith',
      email: 'smith@school.edu',
    },
    googleAccessToken: null,
    // Path B: sheet auto-create now gates on ensureGoogleScope. Resolve null to
    // preserve the "no token → skip sheet creation" behavior these tests assert.
    ensureGoogleScope: vi.fn().mockResolvedValue(null),
    canAccessFeature: () => false,
  })),
}));

let mockLastVa: unknown = null;
const mockSaveLastVa = vi.fn();
vi.mock('@/hooks/useLastVideoAssignSettings', () => ({
  useLastVideoAssignSettings: () => ({
    lastUsed: mockLastVa,
    loaded: true,
    save: mockSaveLastVa,
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: vi.fn(() => ({
    addToast: mockAddToast,
    rosters: [] as ClassRoster[],
  })),
}));

vi.mock('@/hooks/useSyncedVideoActivityGroups', () => ({
  createSyncedVideoActivityGroup: vi.fn().mockResolvedValue(undefined),
  callLeaveSyncedVideoActivityGroup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/utils/quizDriveService', () => ({
  QuizDriveService: vi.fn().mockImplementation(() => ({
    createPlcSheetAndShare: vi.fn().mockResolvedValue({ url: '' }),
  })),
}));

vi.mock('@/utils/resolveAssignmentTargets', () => ({
  deriveSessionTargetsFromRosters: vi.fn().mockReturnValue({
    classIds: [],
    rosterIds: [],
    periodNames: [],
    classPeriodByClassId: {},
  }),
}));

vi.mock('@/utils/plc', () => ({
  getPlcMemberEmails: vi.fn().mockReturnValue([]),
  getPlcTeammateEmails: vi.fn().mockReturnValue([]),
}));

vi.mock('@/utils/logError', () => ({
  logError: vi.fn(),
}));

// Mock PlcSharePickerModal so the "pick" step is skipped — immediately
// calls onPick with the first activity's id so we always land in the
// configure step.
vi.mock('@/components/plc/PlcSharePickerModal', () => ({
  PlcSharePickerModal: vi.fn(
    ({
      onPick,
    }: {
      onPick: (id: string) => Promise<void>;
      onClose: () => void;
      title?: string;
      subtitle?: string;
      prompt?: string;
      emptyMessage?: string;
      items?: { id: string; title: string; metaLine?: string }[];
    }) => (
      <button data-testid="pick-activity-btn" onClick={() => onPick('va-1')}>
        Pick va-1
      </button>
    )
  ),
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const fakePlc: Plc = {
  id: 'plc-42',
  name: 'Grade 6 Science',
  leadUid: 'uid-a',
  members: {},
  memberUids: ['uid-a', 'uid-b'],
  memberEmails: {
    'uid-a': 'alice@school.edu',
    'uid-b': 'bob@school.edu',
  },
  createdAt: 1000,
  updatedAt: 2000,
};

// ---------------------------------------------------------------------------
// Helper: render and advance past the picker step
// ---------------------------------------------------------------------------

async function renderAndPickActivity(props?: {
  onCreated?: (info: { assignmentId: string; activityTitle: string }) => void;
  onClose?: () => void;
}) {
  const onClose = props?.onClose ?? vi.fn();
  const onCreated = props?.onCreated;

  render(
    <PlcNewVideoActivityAssignmentModal
      plc={fakePlc}
      onClose={onClose}
      onCreated={onCreated}
    />
  );

  // Click the picker sentinel to advance to configure step.
  fireEvent.click(screen.getByTestId('pick-activity-btn'));

  // Give React a tick to update state.
  await act(async () => {
    await Promise.resolve();
  });

  return { onClose };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PlcNewVideoActivityAssignmentModal — assign stepper', () => {
  beforeEach(() => {
    mockCreateAssignment.mockReset();
    mockCreateAssignment.mockResolvedValue({ id: 'asg-1' });
    mockLoadActivityData.mockResolvedValue({
      id: 'va-1',
      title: 'Cell Division',
      youtubeUrl: 'https://youtube.com/watch?v=abc',
      questions: [],
    });
    mockAddToast.mockClear();
    mockAttachSyncLinkage.mockClear();
  });

  it('shows Classes, When and a fixed Sharing step with no name field', async () => {
    await renderAndPickActivity();
    expect(screen.getByRole('button', { name: /^1Classes/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^2When/ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /^7SharingShared with Grade 6/ })
    ).toBeTruthy();
    expect(screen.queryByPlaceholderText(/assignment name/i)).toBeNull();
  });

  it('creates it open with its window in the create batch', async () => {
    await renderAndPickActivity();
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));
    await waitFor(() => expect(mockCreateAssignment).toHaveBeenCalled());
    const call = mockCreateAssignment.mock.calls[0] as unknown[];
    const settings = call[1] as { className: string; plc: { id: string } };
    expect(call[2]).toBe('active');
    expect(settings.className).toBe('Cell Division');
    expect(settings.plc).toMatchObject({ id: 'plc-42' });
    const window = call[7] as Record<string, unknown>;
    expect(typeof window.openAt).toBe('number');
    expect(typeof window.closeAt).toBe('number');
  });

  it('reports the error when creating fails', async () => {
    mockCreateAssignment.mockRejectedValueOnce(new Error('offline'));
    await renderAndPickActivity();
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));
    await waitFor(() =>
      expect(mockAddToast).toHaveBeenCalledWith('offline', 'error')
    );
  });

  it('unlinks the activity and leaves the new sync group when creating fails', async () => {
    const {
      createSyncedVideoActivityGroup,
      callLeaveSyncedVideoActivityGroup,
    } = await import('@/hooks/useSyncedVideoActivityGroups');
    vi.mocked(createSyncedVideoActivityGroup).mockClear();
    vi.mocked(callLeaveSyncedVideoActivityGroup).mockClear();
    mockAttachSyncLinkage.mockResolvedValue(undefined);
    mockDetachSyncLinkage.mockReset();
    mockDetachSyncLinkage.mockResolvedValue(undefined);
    mockCreateAssignment.mockRejectedValueOnce(new Error('offline'));
    await renderAndPickActivity();
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));
    await waitFor(() =>
      expect(callLeaveSyncedVideoActivityGroup).toHaveBeenCalled()
    );
    const groupId = vi.mocked(createSyncedVideoActivityGroup).mock.calls[0][0]
      .groupId;
    expect(mockDetachSyncLinkage).toHaveBeenCalledWith('va-1', groupId);
    expect(callLeaveSyncedVideoActivityGroup).toHaveBeenCalledWith(groupId);
    expect(mockDetachSyncLinkage.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(callLeaveSyncedVideoActivityGroup).mock.invocationCallOrder[0]
    );
  });

  it('keeps the new sync group once the assignment exists', async () => {
    mockAttachSyncLinkage.mockResolvedValue(undefined);
    mockDetachSyncLinkage.mockReset();
    await renderAndPickActivity();
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));
    await waitFor(() => expect(mockCreateAssignment).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockAddToast).toHaveBeenCalledWith(
        'Assignment created.',
        'success'
      )
    );
    expect(mockDetachSyncLinkage).not.toHaveBeenCalled();
  });

  it("sources sessionOptions/attemptLimit from the picked activity's behavior on submit", async () => {
    await renderAndPickActivity();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));

    await waitFor(() => {
      expect(mockCreateAssignment).toHaveBeenCalledTimes(1);
    });

    // VA createAssignment: (activityRef, settings, initialStatus, ...)
    const [, settings] = mockCreateAssignment.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];

    // Must use behavior from fakeActivity.behavior
    const sessionOptions = settings.sessionOptions as Record<string, unknown>;
    expect(sessionOptions.attemptLimit).toBe(2);
    expect(sessionOptions.showResultToStudent).toBe(true);
    expect(sessionOptions.rewindOnIncorrectSeconds).toBe(10);
  });

  it('passes plc linkage (id + name) into settings on submit', async () => {
    await renderAndPickActivity();

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));

    await waitFor(() => {
      expect(mockCreateAssignment).toHaveBeenCalledTimes(1);
    });

    const [, settings] = mockCreateAssignment.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(settings.plc).toBeDefined();
    expect((settings.plc as Record<string, unknown>).id).toBe(fakePlc.id);
    expect((settings.plc as Record<string, unknown>).name).toBe(fakePlc.name);
  });

  it('calls onClose after successful submit', async () => {
    const onClose = vi.fn();
    await renderAndPickActivity({ onClose });

    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});

describe('PlcNewVideoActivityAssignmentModal — rule steps', () => {
  beforeEach(() => {
    mockLastVa = null;
    mockSaveLastVa.mockClear();
    mockCreateAssignment.mockReset();
    mockCreateAssignment.mockResolvedValue({ id: 'asg-1' });
    mockLoadActivityData.mockResolvedValue({
      id: 'va-1',
      title: 'Cell Division',
      youtubeUrl: 'https://youtube.com/watch?v=abc',
      questions: [],
    });
  });
  it('adds the rule steps before Sharing', async () => {
    await renderAndPickActivity();
    expect(
      screen.getByRole('button', { name: /^3Attempts and order/ })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /^4Video/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^5Integrity/ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /^6What students see/ })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /^7Sharing/ })).toBeTruthy();
  });

  it("prefills from the activity's behavior and stamps the session rules", async () => {
    await renderAndPickActivity();
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));
    await waitFor(() => expect(mockCreateAssignment).toHaveBeenCalledTimes(1));
    const [, settings] = mockCreateAssignment.mock.calls[0] as [
      unknown,
      {
        sessionOptions: Record<string, unknown>;
        sessionSettings: Record<string, unknown>;
      },
    ];
    expect(settings.sessionOptions.attemptLimit).toBe(2);
    expect(settings.sessionOptions.answerRulesSet).toBe(true);
    // Saved answer rows never took effect, so they start at today's behavior.
    expect(settings.sessionOptions.showCorrectAnswerToStudent).toBe(true);
    expect(settings.sessionSettings).toEqual({
      autoPlay: false,
      requireCorrectAnswer: true,
      allowSkipping: false,
    });
    expect(mockSaveLastVa).toHaveBeenCalledOnce();
  });

  it('prefers the last-used rules', async () => {
    mockLastVa = {
      behavior: {
        sessionMode: 'student',
        sessionOptions: { tabWarningsEnabled: false },
        attemptLimit: 3,
      },
      player: {
        autoPlay: true,
        requireCorrectAnswer: false,
        allowSkipping: true,
      },
    };
    await renderAndPickActivity();
    fireEvent.click(screen.getByRole('button', { name: /^Assign$/ }));
    await waitFor(() => expect(mockCreateAssignment).toHaveBeenCalledTimes(1));
    const [, settings] = mockCreateAssignment.mock.calls[0] as [
      unknown,
      {
        sessionOptions: Record<string, unknown>;
        sessionSettings: Record<string, unknown>;
      },
    ];
    expect(settings.sessionOptions.attemptLimit).toBe(3);
    expect(settings.sessionOptions.tabWarningsEnabled).toBe(false);
    expect(settings.sessionSettings.allowSkipping).toBe(true);
  });
});
