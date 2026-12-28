import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PlcVideoActivitiesBody } from '@/components/plc/bodies/PlcVideoActivitiesBody';
import type { Plc } from '@/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'teacher-1' } }),
}));

const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));

vi.mock('@/hooks/usePlcVideoActivities', () => ({
  usePlcVideoActivities: () => ({
    videoActivities: [
      {
        id: 'plc-video-1',
        syncGroupId: 'sync-video',
        title: 'Cell Cycle Video',
        sharedBy: 'peer-1',
        sharedByName: 'Teacher Two',
        questionCount: 0,
        updatedAt: 1,
      },
    ],
    loading: false,
    unshareVideoActivityFromPlc: vi.fn(),
    restoreVideoActivityInPlc: vi.fn(),
  }),
}));

vi.mock('@/hooks/usePlcLibraryActions', () => ({
  usePlcLibraryActions: () => ({ unshare: vi.fn(), busyId: null }),
}));
vi.mock('@/hooks/usePlcTrash', () => ({
  usePlcSoftDelete: () => ({ softDelete: vi.fn() }),
}));
vi.mock('@/hooks/usePlcAutoPullSync', () => ({
  usePlcAutoPullSync: () => ({ conflicts: [], resolveConflict: vi.fn() }),
}));
vi.mock('@/utils/plc', () => ({
  canEditPlcContent: () => true,
  getPlcMemberEmail: () => '',
}));

const saveActivity = vi.fn();
const deleteActivity = vi.fn();
const attachSyncLinkage = vi.fn();
vi.mock('@/hooks/useVideoActivity', () => ({
  SyncedVideoActivityVersionConflictError: class extends Error {},
  useVideoActivity: () => ({
    activities: [],
    saveActivity,
    deleteActivity,
    attachSyncLinkage,
    detachSyncLinkage: vi.fn(),
    loadActivityData: vi.fn(),
    pullSyncedVideoActivity: vi.fn(),
    isDriveConnected: true,
  }),
}));

const callJoinPlcVideoActivitySyncGroup = vi.fn();
const callLeaveSyncedVideoActivityGroup = vi.fn();
vi.mock('@/hooks/useSyncedVideoActivityGroups', () => ({
  callJoinPlcVideoActivitySyncGroup: (...args: unknown[]): Promise<unknown> =>
    callJoinPlcVideoActivitySyncGroup(...args) as Promise<unknown>,
  callLeaveSyncedVideoActivityGroup: (...args: unknown[]): Promise<unknown> =>
    callLeaveSyncedVideoActivityGroup(...args) as Promise<unknown>,
  pullSyncedVideoActivityContent: () =>
    Promise.resolve({
      title: 'Cell Cycle Video',
      youtubeUrl: 'https://youtu.be/abc',
      questions: [],
      version: 1,
    }),
  useSyncedVideoActivityGroupsByIds: () => ({ groups: new Map() }),
}));
vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  callDetachPlcSyncLinkage: vi.fn(),
}));
vi.mock('@/hooks/videoActivityPlcShare', () => ({
  shareVideoActivityWithPlc: vi.fn(),
}));
vi.mock(
  '@/components/widgets/VideoActivityWidget/components/VideoActivityEditorModal',
  () => ({ VideoActivityEditorModal: () => null })
);
vi.mock('@/components/plc/versions/PlcVersionHistoryPanel', () => ({
  PlcVersionHistoryPanel: () => null,
}));
vi.mock('@/components/plc/sync/PlcSyncConflictPrompt', () => ({
  PlcSyncConflictPrompt: () => null,
}));
vi.mock('@/components/plc/PlcVideoActivityImportModal', () => ({
  PlcVideoActivityImportModal: ({
    onPick,
  }: {
    onPick: (mode: 'sync') => void;
  }) => <button onClick={() => onPick('sync')}>PickSync</button>,
}));

const plc = { id: 'plc-1', name: 'Test PLC' } as unknown as Plc;

const flows = [
  {
    flow: 'import',
    start: () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Add to my library/i })
      );
      fireEvent.click(screen.getByText('PickSync'));
    },
  },
  {
    flow: 'edit',
    start: () => {
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    },
  },
];

describe.each(flows)('PlcVideoActivitiesBody $flow rollback', ({ start }) => {
  beforeEach(() => {
    vi.resetAllMocks();
    saveActivity.mockResolvedValue({ id: 'va-new', driveFileId: 'drive-new' });
    deleteActivity.mockResolvedValue(undefined);
    attachSyncLinkage.mockRejectedValue(new Error('link failed'));
    callLeaveSyncedVideoActivityGroup.mockResolvedValue(undefined);
  });

  it.each([
    { alreadyJoined: false, leaves: 1 },
    { alreadyJoined: true, leaves: 0 },
  ])(
    'leaves the group only when this attempt joined it (alreadyJoined $alreadyJoined)',
    async ({ alreadyJoined, leaves }) => {
      callJoinPlcVideoActivitySyncGroup.mockResolvedValue({
        groupId: 'sync-video',
        version: 1,
        alreadyJoined,
      });
      render(<PlcVideoActivitiesBody plc={plc} />);
      start();

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith('link failed', 'error')
      );
      expect(deleteActivity).toHaveBeenCalledWith('va-new', 'drive-new');
      expect(callLeaveSyncedVideoActivityGroup).toHaveBeenCalledTimes(leaves);
    }
  );
});
