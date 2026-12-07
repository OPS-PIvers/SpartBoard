// Library page > Video Activities: the widget's own library list; an activity opens as a page.
import React from 'react';
import { FilePlus2, Loader2, Upload } from 'lucide-react';
import type { VideoActivityData, VideoActivityMetadata } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import {
  useVideoActivity,
  type UseVideoActivityResult,
} from '@/hooks/useVideoActivity';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { useFolders } from '@/hooks/useFolders';
import { usePlcs } from '@/hooks/usePlcs';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { addToOpenAssignment } from '@/utils/openAssignmentClasses';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { logError } from '@/utils/logError';
import { tourAttr } from '@/config/tourAnchors';
import { VideoActivityManager } from '@/components/widgets/VideoActivityWidget/components/VideoActivityManager';
import { VideoActivityEditorModal } from '@/components/widgets/VideoActivityWidget/components/VideoActivityEditorModal';
import { Creator } from '@/components/widgets/VideoActivityWidget/components/Creator';
import { useVideoActivityDelete } from '@/components/widgets/VideoActivityWidget/useVideoActivityDelete';
import {
  DEFAULT_VIDEO_PLAYER_SETTINGS,
  announceVideoAssignment,
  assignVideoActivity,
} from '@/components/widgets/VideoActivityWidget/videoActivityAssign';
import { useLibraryPageItem } from './useLibraryPageItem';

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

/** `source` replaces the live library, for the dev page. */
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
  const { activities, loading, error, saveActivity, loadActivityData } =
    library;
  const {
    assignments,
    loading: assignmentsLoading,
    setAssignmentClasses,
  } = useVideoActivityAssignments(uid);
  const { createSession } = useVideoActivitySessionTeacher();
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

  if (open?.kind === 'import') {
    return (
      <div
        className="fixed inset-0 z-modal flex flex-col bg-white"
        role="dialog"
        aria-modal="true"
        aria-label="New Video Activity"
        style={{ containerType: 'size' }}
      >
        <Creator
          onBack={() => setOpen(null)}
          backLabel={BACK_LABEL}
          aiEnabled={canUseAi}
          audioTranscriptionEnabled={
            auth.isAdmin === true &&
            canAccessFeature('video-activity-audio-transcription')
          }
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
      </div>
    );
  }

  if (open) {
    const meta = open.kind === 'edit' ? open.meta : null;
    return (
      <div className="fixed inset-0 z-modal flex flex-col bg-white">
        <VideoActivityEditorModal
          isOpen
          activity={open.activity}
          asPage={{
            backLabel: BACK_LABEL,
            backAnchor: tourAttr('library-page.item-back'),
          }}
          // A synced activity publishes to its PLC on every save, so it keeps an explicit Save.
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
            // Adopt the saved record so later autosaves update the same Drive file.
            setOpen({ kind: 'edit', activity: open.activity, meta: saved });
            if (!meta) addToast('Activity created!', 'success');
            else if (meta.sync)
              addToast('Update published to your PLC.', 'success');
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4 md:px-6 md:pt-6">
        <h2 className="grow text-lg font-bold text-slate-800">
          Video Activities
        </h2>
        <button
          type="button"
          onClick={() => setOpen({ kind: 'import' })}
          {...tourAttr('library-page.video-activity-import')}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          <Upload className="h-4 w-4" aria-hidden />
          Import
        </button>
        <button
          type="button"
          onClick={() => setOpen({ kind: 'new', activity: blankActivity() })}
          {...tourAttr('library-page.video-activity-new')}
          className="flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-2 text-sm font-bold text-white hover:bg-brand-blue-dark"
        >
          <FilePlus2 className="h-4 w-4" aria-hidden />
          New activity
        </button>
      </div>
      <div
        className="min-h-0 flex-1 px-4 pb-4 pt-3 md:px-6 md:pb-6"
        style={{ containerType: 'size' }}
      >
        {!source && !user ? (
          <div className="grid h-full place-items-center">
            <Loader2
              className="h-8 w-8 animate-spin text-brand-blue-primary"
              aria-label="Loading"
            />
          </div>
        ) : (
          <div className="h-full overflow-hidden rounded-xl border border-slate-200">
            <VideoActivityManager
              libraryOnly
              userId={uid}
              assignmentMode={mode}
              activities={activities}
              loading={loading}
              error={error}
              onReorderActivities={uid ? library.reorderActivities : undefined}
              onNew={() => setOpen({ kind: 'new', activity: blankActivity() })}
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
                  },
                  meta,
                  rosterIds,
                  dueAt,
                  targeting,
                  sessionMode,
                  extras
                );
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
