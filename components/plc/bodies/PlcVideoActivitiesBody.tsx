import { Button } from '@/components/common/Button';
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Cloud,
  Download,
  ExternalLink,
  Film,
  History,
  Pencil,
  Plus,
  Trash2,
  Users2,
} from 'lucide-react';
import type {
  Plc,
  VideoActivityBehaviorSettings,
  VideoActivityData,
  VideoActivityMetadata,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { usePlcVideoActivities } from '@/hooks/usePlcVideoActivities';
import { usePlcLibraryActions } from '@/hooks/usePlcLibraryActions';
import { usePlcSoftDelete } from '@/hooks/usePlcTrash';
import {
  SyncedVideoActivityVersionConflictError,
  useVideoActivity,
} from '@/hooks/useVideoActivity';
import type { SharedVideoActivityImportMode } from '@/hooks/useVideoActivityAssignments';
import {
  callJoinPlcVideoActivitySyncGroup,
  callLeaveSyncedVideoActivityGroup,
  pullSyncedVideoActivityContent,
  useSyncedVideoActivityGroupsByIds,
} from '@/hooks/useSyncedVideoActivityGroups';
import { syncedPlayback } from '@/utils/videoActivityClip';
import { callDetachPlcSyncLinkage } from '@/hooks/useSyncedQuizGroups';
import { usePlcAutoPullSync } from '@/hooks/usePlcAutoPullSync';
import { logError } from '@/utils/logError';
import { shareVideoActivityWithPlc } from '@/hooks/videoActivityPlcShare';
import { canEditPlcContent, getPlcMemberEmail } from '@/utils/plc';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { PlcVersionHistoryPanel } from '@/components/plc/versions/PlcVersionHistoryPanel';
import { PlcViewerReadOnlyBadge } from '@/components/plc/viewer/PlcViewerReadOnlyBadge';
import { PlcSyncConflictPrompt } from '@/components/plc/sync/PlcSyncConflictPrompt';
import { PlcVideoActivityImportModal } from '../PlcVideoActivityImportModal';
import {
  PlcSharePickerModal,
  type PlcSharePickerItem,
} from '../PlcSharePickerModal';
import { VideoActivityEditorModal } from '@/components/widgets/VideoActivityWidget/components/VideoActivityEditorModal';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

interface PlcVideoActivitiesBodyProps {
  plc: Plc;
}

interface ImportTarget {
  plcVideoActivityId: string;
  syncGroupId: string;
  title: string;
  sharedByName: string;
}

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export const PlcVideoActivitiesBody: React.FC<PlcVideoActivitiesBodyProps> = ({
  plc,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { addToast } = useDashboard();
  const {
    videoActivities: plcEntries,
    loading,
    unshareVideoActivityFromPlc,
    restoreVideoActivityInPlc,
  } = usePlcVideoActivities(plc.id);
  const { softDelete } = usePlcSoftDelete(plc.id);
  const {
    activities: personalActivities,
    saveActivity,
    deleteActivity,
    attachSyncLinkage,
    detachSyncLinkage,
    loadActivityData,
    pullSyncedVideoActivity,
    isDriveConnected,
  } = useVideoActivity(user?.uid);

  const [importTarget, setImportTarget] = useState<ImportTarget | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    activity: VideoActivityData;
    meta: VideoActivityMetadata;
  } | null>(null);
  const [savingReplicaId, setSavingReplicaId] = useState<string | null>(null);
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const [versionTarget, setVersionTarget] = useState<{
    syncGroupId: string;
    title: string;
  } | null>(null);

  const canEdit = useMemo(
    () => (user ? canEditPlcContent(plc, user.uid) : false),
    [plc, user]
  );

  const personalBySyncGroup = useMemo(() => {
    const map = new Map<string, VideoActivityMetadata>();
    for (const a of personalActivities) {
      if (a.sync?.groupId) map.set(a.sync.groupId, a);
    }
    return map;
  }, [personalActivities]);

  const plcSyncGroupIds = useMemo(
    () => new Set(plcEntries.map((a) => a.syncGroupId)),
    [plcEntries]
  );

  const syncedReplicas = useMemo(
    () =>
      personalActivities.filter(
        (a) => a.sync?.groupId && plcSyncGroupIds.has(a.sync.groupId)
      ),
    [personalActivities, plcSyncGroupIds]
  );
  const syncedReplicaGroupIds = useMemo(
    () =>
      syncedReplicas
        .map((a) => a.sync?.groupId)
        .filter((id): id is string => !!id),
    [syncedReplicas]
  );
  const { groups: canonicalGroups } = useSyncedVideoActivityGroupsByIds(
    syncedReplicaGroupIds
  );
  const dirtyReplicaId = editing?.meta.id ?? null;
  const { conflicts, resolveConflict } =
    usePlcAutoPullSync<VideoActivityMetadata>({
      replicas: syncedReplicas,
      canonicalGroups,
      dirtyReplicaId,
      suspendedReplicaId: savingReplicaId,
      enabled: canEdit && isDriveConnected,
      pull: pullSyncedVideoActivity,
      acknowledgeVersion: (replica, canonicalVersion) => {
        if (!replica.sync) return Promise.resolve();
        return attachSyncLinkage(replica.id, {
          groupId: replica.sync.groupId,
          lastSyncedVersion: canonicalVersion,
        });
      },
      onAutoPulled: (replica) =>
        addToast(
          t('plcDashboard.sync.autoPulled', {
            title: replica.title,
            defaultValue:
              '"{{title}}" updated to your teammate’s latest version.',
          }),
          'info'
        ),
      onAutoPullError: (replica) =>
        addToast(
          t('plcDashboard.sync.autoPullFailed', {
            title: replica.title,
            defaultValue:
              'Couldn’t pull the latest version of "{{title}}". We’ll retry on the next update.',
          }),
          'error'
        ),
      onConflictPulled: (replica) =>
        addToast(
          t('plcDashboard.sync.pulledTheirs', {
            title: replica.title,
            defaultValue:
              'Pulled your teammate’s version of "{{title}}". Your unsaved edits were discarded.',
          }),
          'info'
        ),
      onConflictKept: (replica) =>
        addToast(
          t('plcDashboard.sync.keptMine', {
            title: replica.title,
            defaultValue:
              'Kept your edits to "{{title}}". You can publish them to share with your team.',
          }),
          'info'
        ),
      onError: (replica, err) =>
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.sync.resolveFailed', {
                title: replica.title,
                defaultValue:
                  'Couldn’t resolve the sync conflict for "{{title}}". Try again.',
              }),
          'error'
        ),
    });

  const sharePickerItems = useMemo<PlcSharePickerItem[]>(
    () =>
      personalActivities
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((meta) => ({
          id: meta.id,
          title: meta.title,
          metaLine: t('plcDashboard.videoActivities.sharePicker.itemMeta', {
            count: meta.questionCount,
            date: formatDate(meta.updatedAt),
            defaultValue: '{{count}} question · {{date}}',
            defaultValue_other: '{{count}} questions · {{date}}',
          }),
          alreadyShared: meta.sync?.groupId
            ? plcSyncGroupIds.has(meta.sync.groupId)
            : false,
        })),
    [personalActivities, plcSyncGroupIds, t]
  );

  const handleImport = useCallback(
    async (target: ImportTarget, mode: SharedVideoActivityImportMode) => {
      if (!user) return;
      if (!isDriveConnected) {
        addToast(
          t('plcDashboard.videoActivities.groupDriveRequired', {
            defaultValue:
              'Connect Google Drive in your account to import team video activities.',
          }),
          'error'
        );
        return;
      }

      if (mode === 'sync' && personalBySyncGroup.has(target.syncGroupId)) {
        setImportTarget(null);
        addToast(
          t('plcDashboard.videoActivities.alreadySynced', {
            title: target.title,
            defaultValue: '"{{title}}" is already synced to your library.',
          }),
          'info'
        );
        return;
      }

      setImportTarget(null);
      setBusyRowId(target.plcVideoActivityId);
      let savedMeta: Awaited<ReturnType<typeof saveActivity>> | null = null;
      let joinedGroupId: string | null = null;
      try {
        const canonical = await pullSyncedVideoActivityContent(
          target.syncGroupId
        );
        const now = Date.now();
        const fresh: VideoActivityData = {
          id: crypto.randomUUID(),
          title: canonical.title,
          youtubeUrl: canonical.youtubeUrl,
          questions: canonical.questions,
          ...syncedPlayback(canonical),
          createdAt: now,
          updatedAt: now,
        };
        savedMeta = await saveActivity(fresh);
        if (mode === 'sync') {
          const joinResult = await callJoinPlcVideoActivitySyncGroup(
            plc.id,
            target.plcVideoActivityId
          );
          joinedGroupId = joinResult.groupId;
          const liveVersion = Math.max(canonical.version, joinResult.version);
          await attachSyncLinkage(savedMeta.id, {
            groupId: target.syncGroupId,
            lastSyncedVersion: liveVersion,
          });
          addToast(
            t('plcDashboard.videoActivities.importedSync', {
              title: target.title,
              defaultValue: '"{{title}}" added to your library (synced).',
            }),
            'success'
          );
        } else {
          addToast(
            t('plcDashboard.videoActivities.importedCopy', {
              title: target.title,
              defaultValue: '"{{title}}" copied to your library.',
            }),
            'success'
          );
        }
      } catch (err) {
        logError('PlcVideoActivitiesBody.import', err, {
          plcId: plc.id,
          plcVideoActivityId: target.plcVideoActivityId,
          mode,
        });
        if (joinedGroupId) {
          try {
            await callLeaveSyncedVideoActivityGroup(joinedGroupId);
          } catch (leaveErr) {
            logError('PlcVideoActivitiesBody.import.rollbackLeave', leaveErr, {
              plcId: plc.id,
              groupId: joinedGroupId,
            });
          }
        }
        if (savedMeta) {
          try {
            await deleteActivity(savedMeta.id, savedMeta.driveFileId);
          } catch (rollbackErr) {
            logError(
              'PlcVideoActivitiesBody.import.rollbackActivity',
              rollbackErr,
              {
                plcId: plc.id,
                activityId: savedMeta.id,
                driveFileId: savedMeta.driveFileId,
              }
            );
          }
        }
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.videoActivities.importFailed', {
                defaultValue: 'Failed to import video activity.',
              }),
          'error'
        );
      } finally {
        setBusyRowId(null);
      }
    },
    [
      addToast,
      attachSyncLinkage,
      deleteActivity,
      isDriveConnected,
      personalBySyncGroup,
      plc.id,
      saveActivity,
      t,
      user,
    ]
  );

  const handleEdit = useCallback(
    async (target: ImportTarget) => {
      if (!user) return;
      if (!isDriveConnected) {
        addToast(
          t('plcDashboard.videoActivities.groupDriveRequiredForEdit', {
            defaultValue:
              'Connect Google Drive in your account to edit team video activities.',
          }),
          'error'
        );
        return;
      }

      setBusyRowId(target.plcVideoActivityId);
      let savedMeta: Awaited<ReturnType<typeof saveActivity>> | null = null;
      let joinedGroupId: string | null = null;
      let autoImported = false;
      try {
        let personalMeta: VideoActivityMetadata | undefined =
          personalBySyncGroup.get(target.syncGroupId);
        if (!personalMeta) {
          autoImported = true;
          const canonical = await pullSyncedVideoActivityContent(
            target.syncGroupId
          );
          const now = Date.now();
          const fresh: VideoActivityData = {
            id: crypto.randomUUID(),
            title: canonical.title,
            youtubeUrl: canonical.youtubeUrl,
            questions: canonical.questions,
            ...syncedPlayback(canonical),
            createdAt: now,
            updatedAt: now,
          };
          savedMeta = await saveActivity(fresh);
          const joinResult = await callJoinPlcVideoActivitySyncGroup(
            plc.id,
            target.plcVideoActivityId
          );
          joinedGroupId = joinResult.groupId;
          const liveVersion = Math.max(canonical.version, joinResult.version);
          await attachSyncLinkage(savedMeta.id, {
            groupId: target.syncGroupId,
            lastSyncedVersion: liveVersion,
          });
          personalMeta = {
            ...savedMeta,
            sync: {
              groupId: target.syncGroupId,
              lastSyncedVersion: liveVersion,
            },
          };
        }

        const activityData = await loadActivityData(personalMeta.driveFileId);
        setEditing({
          activity: activityData,
          meta: personalMeta,
        });
        if (autoImported) {
          addToast(
            t('plcDashboard.videoActivities.editAutoImported', {
              title: target.title,
              defaultValue:
                '"{{title}}" added to your library. Opening the editor.',
            }),
            'info'
          );
        }
      } catch (err) {
        logError('PlcVideoActivitiesBody.edit', err, {
          plcId: plc.id,
          plcVideoActivityId: target.plcVideoActivityId,
        });
        if (joinedGroupId) {
          try {
            await callLeaveSyncedVideoActivityGroup(joinedGroupId);
          } catch (leaveErr) {
            logError('PlcVideoActivitiesBody.edit.rollbackLeave', leaveErr, {
              plcId: plc.id,
              groupId: joinedGroupId,
            });
          }
        }
        if (savedMeta) {
          try {
            await deleteActivity(savedMeta.id, savedMeta.driveFileId);
          } catch (rollbackErr) {
            logError(
              'PlcVideoActivitiesBody.edit.rollbackActivity',
              rollbackErr,
              {
                plcId: plc.id,
                activityId: savedMeta.id,
                driveFileId: savedMeta.driveFileId,
              }
            );
          }
        }
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.videoActivities.editFailed', {
                defaultValue: 'Failed to open editor.',
              }),
          'error'
        );
      } finally {
        setBusyRowId(null);
      }
    },
    [
      addToast,
      attachSyncLinkage,
      deleteActivity,
      isDriveConnected,
      loadActivityData,
      personalBySyncGroup,
      plc.id,
      saveActivity,
      t,
      user,
    ]
  );

  const handleSaveEdit = useCallback(
    async (
      updated: VideoActivityData,
      behavior: VideoActivityBehaviorSettings
    ) => {
      if (!editing) return;
      setSavingReplicaId(editing.meta.id);
      try {
        await saveActivity(updated, editing.meta.driveFileId, behavior);
        addToast(
          t('plcDashboard.videoActivities.editSaved', {
            defaultValue:
              'Video activity saved. Teammates get the update automatically.',
          }),
          'success'
        );
      } catch (err) {
        if (err instanceof SyncedVideoActivityVersionConflictError) {
          try {
            await pullSyncedVideoActivity(editing.meta);
          } catch (pullErr) {
            logError(
              'PlcVideoActivitiesBody.handleSaveEdit.autoPull',
              pullErr,
              {
                plcId: plc.id,
                activityId: editing.meta.id,
                syncGroupId: editing.meta.sync?.groupId ?? null,
              }
            );
          }
          setEditing(null);
          addToast(
            t('plcDashboard.videoActivities.editConflict', {
              defaultValue:
                'Another teacher published an update to this video activity. We pulled their changes; your unsaved edits were not saved. Reopen the activity to re-apply.',
            }),
            'warning'
          );
          return;
        }
        throw err;
      } finally {
        setSavingReplicaId(null);
      }
    },
    [addToast, editing, plc.id, pullSyncedVideoActivity, saveActivity, t]
  );

  const handleShareFromPicker = useCallback(
    async (personalActivityId: string): Promise<void> => {
      try {
        if (!user) throw new Error('Not authenticated.');
        const meta = personalActivities.find(
          (a) => a.id === personalActivityId
        );
        if (!meta) {
          throw new Error('Video activity no longer in your library.');
        }
        if (meta.sync?.groupId && plcSyncGroupIds.has(meta.sync.groupId)) {
          addToast(
            t(
              'plcDashboard.videoActivities.sharePicker.groupAlreadySharedToast',
              {
                title: meta.title,
                defaultValue: '"{{title}}" is already shared with this group.',
              }
            ),
            'info'
          );
          setSharePickerOpen(false);
          return;
        }

        const data = await loadActivityData(meta.driveFileId);
        await shareVideoActivityWithPlc({
          uid: user.uid,
          plcId: plc.id,
          meta,
          data,
          sharedByName: user.displayName ?? '',
          sharedByEmail:
            getPlcMemberEmail(plc, user.uid) ??
            (user.email ? user.email.toLowerCase() : ''),
          attachSyncLinkage,
          detachSyncLinkage,
          logScope: 'PlcVideoActivitiesBody.shareFromPicker',
        });

        addToast(
          t('plcDashboard.videoActivities.sharePicker.groupSharedToast', {
            title: meta.title,
            defaultValue: '"{{title}}" shared with this group.',
          }),
          'success'
        );
        setSharePickerOpen(false);
      } catch (err) {
        logError('PlcVideoActivitiesBody.shareFromPicker', err, {
          plcId: plc.id,
          personalActivityId,
        });
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.videoActivities.sharePicker.groupShareFailed', {
                defaultValue: 'Failed to share video activity with this team.',
              }),
          'error'
        );
      }
    },
    [
      addToast,
      attachSyncLinkage,
      detachSyncLinkage,
      loadActivityData,
      personalActivities,
      plc,
      plcSyncGroupIds,
      t,
      user,
    ]
  );

  const unshareWithUndo = useCallback(
    async (plcVideoActivityId: string, title: string): Promise<void> => {
      await softDelete({
        type: 'videoActivity',
        id: plcVideoActivityId,
        title,
        runDelete: async () => {
          await unshareVideoActivityFromPlc(plcVideoActivityId);
          try {
            await callDetachPlcSyncLinkage(
              plc.id,
              'video-activity',
              plcVideoActivityId
            );
          } catch (detachErr) {
            logError('PlcVideoActivitiesBody.unshare.detach', detachErr, {
              plcId: plc.id,
              plcVideoActivityId,
            });
          }
        },
        runRestore: async () => {
          await restoreVideoActivityInPlc(plcVideoActivityId);
          try {
            await callJoinPlcVideoActivitySyncGroup(plc.id, plcVideoActivityId);
          } catch (rejoinErr) {
            logError('PlcVideoActivitiesBody.unshare.rejoin', rejoinErr, {
              plcId: plc.id,
              plcVideoActivityId,
            });
          }
        },
      });
    },
    [plc.id, softDelete, unshareVideoActivityFromPlc, restoreVideoActivityInPlc]
  );

  const { unshare: handleUnshare, busyId: unshareBusyId } =
    usePlcLibraryActions({
      plcId: plc.id,
      kind: 'videoActivity',
      unshareFn: unshareWithUndo,
    });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[200px] text-slate-400">
        <Spinner size="md" />
      </div>
    );
  }

  const shareCta = !canEdit ? null : (
    <Button
      {...tourAttr('plc-video.share')}
      type="button"
      onClick={() => setSharePickerOpen(true)}
      disabled={!isDriveConnected || personalActivities.length === 0}
      title={
        !isDriveConnected
          ? t('plcDashboard.videoActivities.shareCta.driveDisconnected', {
              defaultValue: 'Connect Google Drive to share a video activity.',
            })
          : personalActivities.length === 0
            ? t('plcDashboard.videoActivities.shareCta.noActivities', {
                defaultValue: 'No personal video activities to share yet.',
              })
            : t('plcDashboard.videoActivities.shareCta.groupTooltip', {
                defaultValue:
                  'Pick a video activity from your personal library to share with this team.',
              })
      }
      textCase="sentence"
      size="sm"
    >
      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      {t('plcDashboard.videoActivities.shareCta.label', {
        defaultValue: 'Share video activity',
      })}
    </Button>
  );

  const sharePickerModal = sharePickerOpen ? (
    <PlcSharePickerModal
      widgetType="video-activity"
      title={t('plcDashboard.videoActivities.sharePicker.groupTitle', {
        defaultValue: 'Share a video activity with this team',
      })}
      subtitle={plc.name}
      emptyMessage={t('plcDashboard.videoActivities.sharePicker.empty', {
        defaultValue:
          'You have no video activities in your personal library yet.',
      })}
      items={sharePickerItems}
      onPick={handleShareFromPicker}
      onClose={() => setSharePickerOpen(false)}
    />
  ) : null;

  if (plcEntries.length === 0) {
    return (
      <>
        <div className="flex flex-col items-center justify-center h-full min-h-[300px] px-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-5">
            <Film className="w-7 h-7 text-slate-400" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-bold text-slate-700 mb-4">
            {t('plcDashboard.videoActivities.emptyTitle', {
              defaultValue: 'No shared video activities yet',
            })}
          </h3>
          {canEdit ? (
            shareCta
          ) : (
            <PlcViewerReadOnlyBadge
              note={t('plcDashboard.viewer.assessmentsNote', {
                defaultValue:
                  'Viewers can browse shared assessments but can’t share, edit, or assign them.',
              })}
            />
          )}
        </div>
        {sharePickerModal}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-1">
      <div className="flex items-baseline justify-between mb-1">
        <SectionLabel as="h3" size="xs" tone="faint" space="none">
          {t('plcDashboard.videoActivities.heading', {
            defaultValue: 'Shared Video Activities',
          })}
        </SectionLabel>
        <div className="flex items-center gap-3">
          <span className="text-xxs text-slate-500">
            {t('plcDashboard.videoActivities.count', {
              count: plcEntries.length,
              defaultValue: '{{count}} activity',
              defaultValue_other: '{{count}} activities',
            })}
          </span>
          {shareCta}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {plcEntries.map((activity) => {
          const isMine = activity.sharedBy === user?.uid;
          const ownerLabel =
            activity.sharedByName?.trim() ||
            activity.sharedByEmail ||
            t('plcDashboard.videoActivities.unknownSharer', {
              defaultValue: 'a teammate',
            });
          const inLibrary = personalBySyncGroup.has(activity.syncGroupId);
          const isBusy =
            busyRowId === activity.id || unshareBusyId === activity.id;
          return (
            <div
              key={activity.id}
              className="flex items-center gap-3 p-3 bg-white border border-slate-200 hover:border-brand-blue-light rounded-xl transition-colors"
            >
              <div className="shrink-0 w-10 h-10 rounded-lg bg-brand-blue-lighter flex items-center justify-center">
                <Film
                  className="w-4 h-4 text-brand-blue-primary"
                  aria-hidden="true"
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="text-sm font-bold text-slate-800 truncate">
                    {activity.title}
                  </div>
                  {inLibrary && (
                    <StatusBadge tone="success">
                      <Cloud className="w-3 h-3" aria-hidden="true" />
                      {t('plcDashboard.videoActivities.inLibrary', {
                        defaultValue: 'In your library',
                      })}
                    </StatusBadge>
                  )}
                </div>
                <div className="text-xxs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                  <span className="truncate flex items-center gap-1">
                    <Users2 className="w-3 h-3" aria-hidden="true" />
                    {t('plcDashboard.videoActivities.bySharer', {
                      name: ownerLabel,
                      defaultValue: 'shared by {{name}}',
                    })}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>
                    {t('plcDashboard.videoActivities.questionCount', {
                      count: activity.questionCount,
                      defaultValue: '{{count}} question',
                      defaultValue_other: '{{count}} questions',
                    })}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>{formatDate(activity.updatedAt)}</span>
                </div>
              </div>
              <div className="shrink-0 flex items-center gap-1.5">
                <button
                  {...tourFieldAttr('plc-video.import', 'plc', activity.id)}
                  type="button"
                  onClick={() =>
                    setImportTarget({
                      plcVideoActivityId: activity.id,
                      syncGroupId: activity.syncGroupId,
                      title: activity.title,
                      sharedByName: activity.sharedByName,
                    })
                  }
                  disabled={isBusy}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue-lighter hover:bg-brand-blue-light/30 text-brand-blue-primary rounded-lg text-xxs font-bold uppercase tracking-wider transition-colors disabled:opacity-40"
                  title={
                    inLibrary
                      ? t('plcDashboard.videoActivities.reimport', {
                          defaultValue: 'Re-import',
                        })
                      : t('plcDashboard.videoActivities.addToMyLibrary', {
                          defaultValue: 'Add to my library',
                        })
                  }
                >
                  {isBusy ? (
                    <Spinner size="xxs" />
                  ) : (
                    <Download className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {inLibrary
                      ? t('plcDashboard.videoActivities.reimport', {
                          defaultValue: 'Re-import',
                        })
                      : t('plcDashboard.videoActivities.addToMyLibrary', {
                          defaultValue: 'Add to my library',
                        })}
                  </span>
                </button>
                {canEdit && (
                  <IconButton
                    icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                    label={t('plcDashboard.videoActivities.editAction', {
                      defaultValue: 'Edit',
                    })}
                    variant="brand-hover"
                    size="sm"
                    shape="square"
                    {...tourFieldAttr('plc-video.edit', 'plc', activity.id)}
                    onClick={() =>
                      void handleEdit({
                        plcVideoActivityId: activity.id,
                        syncGroupId: activity.syncGroupId,
                        title: activity.title,
                        sharedByName: activity.sharedByName,
                      })
                    }
                    disabled={isBusy || !isDriveConnected}
                    title={
                      inLibrary
                        ? t('plcDashboard.videoActivities.editTooltip', {
                            defaultValue:
                              'Edit collaboratively (changes sync to teammates)',
                          })
                        : t(
                            'plcDashboard.videoActivities.editTooltipAutoImport',
                            {
                              defaultValue:
                                'Edit together. Adds it to your library on first edit.',
                            }
                          )
                    }
                  />
                )}
                {canEdit && (
                  <IconButton
                    icon={
                      <History className="w-3.5 h-3.5" aria-hidden="true" />
                    }
                    label={t('plcDashboard.versions.openAriaLabel', {
                      title: activity.title,
                      defaultValue: 'Version history for {{title}}',
                    })}
                    variant="brand-hover"
                    size="sm"
                    shape="square"
                    {...tourFieldAttr(
                      'plc-video.version-history',
                      'plc',
                      activity.id
                    )}
                    onClick={() =>
                      setVersionTarget({
                        syncGroupId: activity.syncGroupId,
                        title: activity.title,
                      })
                    }
                    disabled={isBusy}
                    title={t('plcDashboard.versions.open', {
                      defaultValue: 'Version history',
                    })}
                  />
                )}
                {canEdit && (
                  <IconButton
                    icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    label={t('plcDashboard.videoActivities.unshareAction', {
                      defaultValue: 'Unshare',
                    })}
                    variant="danger-hover"
                    size="sm"
                    shape="square"
                    {...tourFieldAttr('plc-video.unshare', 'plc', activity.id)}
                    onClick={() =>
                      void handleUnshare(activity.id, activity.title)
                    }
                    disabled={isBusy}
                    title={
                      isMine
                        ? t('plcDashboard.videoActivities.groupUnshareYours', {
                            defaultValue: 'Unshare from team',
                          })
                        : t(
                            'plcDashboard.videoActivities.groupUnshareTeammate',
                            {
                              defaultValue:
                                'Unshare from team (any member can remove)',
                            }
                          )
                    }
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!isDriveConnected && (
        <div className="mt-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2">
          <ExternalLink
            className="w-4 h-4 text-amber-700 mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <p className="text-xs text-amber-800">
            {t('plcDashboard.videoActivities.driveDisconnected', {
              defaultValue: 'Connect Google Drive to import.',
            })}
          </p>
        </div>
      )}
      {importTarget && (
        <PlcVideoActivityImportModal
          activityTitle={importTarget.title}
          sharedByName={importTarget.sharedByName}
          onPick={(mode) => void handleImport(importTarget, mode)}
          onClose={() => setImportTarget(null)}
          canSync={canEdit}
        />
      )}
      <VideoActivityEditorModal
        isOpen={editing !== null}
        activity={editing?.activity ?? null}
        behavior={editing ? getVideoActivityBehavior(editing.meta) : undefined}
        onClose={() => setEditing(null)}
        autosave={false}
        onSave={handleSaveEdit}
      />
      {versionTarget && canEdit && (
        <PlcVersionHistoryPanel
          plc={plc}
          groupId={versionTarget.syncGroupId}
          kind="video-activity"
          title={versionTarget.title}
          onClose={() => setVersionTarget(null)}
        />
      )}
      {conflicts.length > 0 && (
        <PlcSyncConflictPrompt
          conflict={conflicts[0]}
          onResolve={resolveConflict}
        />
      )}
      {sharePickerModal}
    </div>
  );
};
