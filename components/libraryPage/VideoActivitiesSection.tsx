import React, { useState } from 'react';

import type { VideoActivityData, VideoActivityMetadata } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useVideoActivityPlcSync } from '@/hooks/useVideoActivityPlcSync';
import { useDashboard } from '@/context/useDashboard';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import {
  useVideoActivity,
  type UseVideoActivityResult,
} from '@/hooks/useVideoActivity';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { useVideoActivityGradedResponses } from '@/hooks/useVideoActivityGradedResponses';
import { useFolders } from '@/hooks/useFolders';
import { usePlcs } from '@/hooks/usePlcs';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { addToOpenAssignment } from '@/utils/openAssignmentClasses';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { logError } from '@/utils/logError';
import { videoActivityCopyLink } from '@/utils/libraryCopyLink';
import { VideoActivityManager } from '@/components/widgets/VideoActivityWidget/components/VideoActivityManager';
import { VideoActivityLivePlayer } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLivePlayer';
import { markVideoRunClosed } from '@/components/widgets/VideoActivityWidget/videoActivityLifecycle';
import { VideoActivityEditorModal } from '@/components/widgets/VideoActivityWidget/components/VideoActivityEditorModal';
import { Creator } from '@/components/widgets/VideoActivityWidget/components/Creator';
import { useVideoActivityDelete } from '@/components/widgets/VideoActivityWidget/useVideoActivityDelete';
import {
  announceVideoAssignment,
  assignVideoActivity,
} from '@/components/widgets/VideoActivityWidget/videoActivityAssign';
import { useLibraryPageItem } from './useLibraryPageItem';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { Spinner } from '@/components/common/Spinner';
import { FullPageDialog } from '@/components/common/FullPageDialog';
import { DEFAULT_VIDEO_PLAYER_SETTINGS } from '@/components/widgets/VideoActivityWidget/defaultPlayerSettings';

const BACK_LABEL = 'Back to Video Activities';

type OpenItem =
  | { kind: 'edit'; activity: VideoActivityData; meta: VideoActivityMetadata }
  | { kind: 'new'; activity: VideoActivityData }
  | { kind: 'import' };

const blankActivity = (): VideoActivityData => {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: '',
    youtubeUrl: '',
    questions: [],
    createdAt: now,
    updatedAt: now,
  };
};

export const VideoActivitiesSection: React.FC<{
  source?: UseVideoActivityResult;
}> = ({ source }) => {
  const auth = useAuth();
  const { user, canAccessFeature, getAssignmentMode } = auth;
  const joinCodeAllowed = canShowJoinCode(auth);
  const { addToast, rosters, updateRoster } = useDashboard();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const uid = source ? undefined : user?.uid;
  const live = useVideoActivity(uid);
  const library = source ?? live;
  const plcSync = useVideoActivityPlcSync(live);
  const { activities, loading, error, saveActivity, loadActivityData } =
    library;
  const {
    assignments,
    loading: assignmentsLoading,
    setAssignmentClasses,
    deactivateAssignment,
  } = useVideoActivityAssignments(uid);
  const {
    createSession,
    liveSession,
    responses: rawResponses,
    subscribeToSession,
    unsubscribeFromSession,
  } = useVideoActivitySessionTeacher();
  const liveResponses = useVideoActivityGradedResponses(
    liveSession?.id,
    rawResponses
  );
  const [liveRunId, setLiveRunId] = useState<string | null>(null);
  const closeLiveRun = () => {
    unsubscribeFromSession();
    setLiveRunId(null);
  };
  const { folders, moveItem } = useFolders(uid, 'video_activity');
  const { plcs } = usePlcs();
  const mode = getAssignmentMode('videoActivity');
  const canUseAi =
    canAccessFeature('gemini-functions') &&
    canAccessFeature('video-activity-ai');
  const activityDelete = useVideoActivityDelete(
    library.deleteActivity,
    addToast
  );
  const activityDuplicate = useLibraryDuplicate({
    duplicate: library.duplicateActivity,
    addToast,
  });
  const [open, setOpen] = useLibraryPageItem<OpenItem>();

  const edit = async (meta: VideoActivityMetadata) => {
    try {
      setOpen({
        kind: 'edit',
        activity: await loadActivityData(meta.driveFileId),
        meta,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : "Couldn't open that activity.",
        'error'
      );
    }
  };

  if (liveRunId) {
    const runSession = liveSession?.id === liveRunId ? liveSession : null;
    return (
      <FullPageDialog
        className="fixed inset-0 z-modal flex flex-col bg-white"
        aria-label="Live video activity"
        style={{ containerType: 'size' }}
      >
        {runSession ? (
          <VideoActivityLivePlayer
            session={runSession}
            responses={liveResponses}
            onEnd={async () => {
              await deactivateAssignment(liveRunId);
              if (user?.uid) {
                try {
                  await markVideoRunClosed(user.uid, liveRunId);
                } catch (err) {
                  logError('VideoActivitiesSection.closeMark', err, {
                    assignmentId: liveRunId,
                  });
                }
              }
              addToast('Session ended.', 'success');
              closeLiveRun();
            }}
            onBack={closeLiveRun}
          />
        ) : (
          <div className="grid h-full place-items-center">
            <Spinner size="lg" tone="brand" label="Loading" />
          </div>
        )}
      </FullPageDialog>
    );
  }

  if (open?.kind === 'import') {
    return (
      <FullPageDialog
        className="fixed inset-0 z-modal flex flex-col bg-white"
        aria-label="New Video Activity"
        style={{ containerType: 'size' }}
      >
        <Creator
          onBack={() => setOpen(null)}
          backLabel={BACK_LABEL}
          aiEnabled={canUseAi}
          createTemplateSheet={library.createTemplateSheet}
          onSave={async (activity) => {
            try {
              await saveActivity(activity);
              addToast('Activity saved to Drive!', 'success');
              setOpen(null);
            } catch (err) {
              addToast(
                err instanceof Error ? err.message : 'Save failed',
                'error'
              );
            }
          }}
        />
      </FullPageDialog>
    );
  }

  if (open) {
    const meta = open.kind === 'edit' ? open.meta : null;
    return (
      <FullPageDialog
        className="fixed inset-0 z-modal flex flex-col bg-white"
        aria-labelledby="editor-modal-shell-title"
      >
        <VideoActivityEditorModal
          isOpen
          activity={open.activity}
          asPage={{ backLabel: BACK_LABEL }}
          autosave={!meta?.sync}
          folders={meta ? folders : undefined}
          folderId={meta?.folderId ?? null}
          behavior={meta ? getVideoActivityBehavior(meta) : undefined}
          onFolderChange={
            meta
              ? async (folderId) => {
                  try {
                    await moveItem(meta.id, folderId);
                    addToast('Folder updated.', 'success');
                  } catch (err) {
                    addToast(
                      err instanceof Error
                        ? err.message
                        : 'Failed to update folder',
                      'error'
                    );
                  }
                }
              : undefined
          }
          onClose={() => setOpen(null)}
          onSave={async (updated, behavior) => {
            const saved = await saveActivity(
              updated,
              meta?.driveFileId,
              behavior
            );
            setOpen({ kind: 'edit', activity: open.activity, meta: saved });
            if (!meta) addToast('Activity created!', 'success');
            else if (meta.sync)
              addToast('Update published to your PLC.', 'success');
          }}
        />
      </FullPageDialog>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="relative min-h-0 flex-1"
        style={{ containerType: 'size' }}
      >
        {!source && !user ? (
          <LibraryListLoading>
            <div className="grid h-full place-items-center">
              <Spinner size="lg" tone="brand" label="Loading" />
            </div>
          </LibraryListLoading>
        ) : (
          <div className="h-full">
            <VideoActivityManager
              libraryOnly
              userId={uid}
              assignmentMode={mode}
              activities={activities}
              loading={loading}
              error={error}
              onReorderActivities={uid ? library.reorderActivities : undefined}
              onNew={() => setOpen({ kind: 'new', activity: blankActivity() })}
              copyLink={
                uid && canAccessFeature('library-copy-links')
                  ? videoActivityCopyLink(uid, loadActivityData, addToast)
                  : undefined
              }
              onImport={() => setOpen({ kind: 'import' })}
              onEdit={(meta) => void edit(meta)}
              onDelete={activityDelete.deleteOne}
              onBulkDelete={activityDelete.deleteMany}
              folderDeleteActions={activityDelete.folderActions(activities)}
              onDuplicate={(meta) => void activityDuplicate.duplicate(meta)}
              isDuplicating={activityDuplicate.isDuplicating}
              rosters={rosters}
              periodAccess={assignPeriodCtx}
              plcs={plcs}
              boardPlayerSettings={DEFAULT_VIDEO_PLAYER_SETTINGS}
              onAssign={async (
                meta,
                rosterIds,
                dueAt,
                targeting,
                sessionMode,
                extras
              ) => {
                if (!user) throw new Error('Not authenticated.');
                const sessionId = await assignVideoActivity(
                  {
                    user,
                    createSession,
                    loadActivityData,
                    rosters,
                    assignPeriodCtx,
                    vaAssignmentMode: mode,
                    defaultSessionSettings: DEFAULT_VIDEO_PLAYER_SETTINGS,
                    addToast,
                    plcSync: source ? undefined : plcSync,
                  },
                  meta,
                  rosterIds,
                  dueAt,
                  targeting,
                  sessionMode,
                  extras
                );
                if (sessionMode === 'teacher') {
                  subscribeToSession(sessionId);
                  setLiveRunId(sessionId);
                  return sessionId;
                }
                await announceVideoAssignment(
                  sessionId,
                  mode,
                  joinCodeAllowed,
                  addToast
                );
                return sessionId;
              }}
              onAddClassesToAssignment={(assignmentId, addRosterIds) =>
                addToOpenAssignment({
                  assignments,
                  assignmentId,
                  rosters,
                  addRosterIds,
                  save: (a, change) => setAssignmentClasses(a.id, change),
                  toast: addToast,
                  onError: (err) =>
                    logError('VideoActivitiesSection.addClasses', err, {
                      assignmentId,
                    }),
                })
              }
              assignments={assignments}
              assignmentsLoading={assignmentsLoading}
              onError={(message) => addToast(message, 'error')}
            />
          </div>
        )}
      </div>
    </div>
  );
};
