// Shared-quiz actions (import / assign / edit / versions / share) for the PLC assessment list.

import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  Plc,
  QuizBehaviorSettings,
  QuizData,
  QuizMetadata,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { usePlcQuizzes, writePlcQuizEntry } from '@/hooks/usePlcQuizzes';
import { SyncedQuizVersionConflictError, useQuiz } from '@/hooks/useQuiz';
import { syncedTranslationsInput } from '@/hooks/useSyncedQuizGroups';
import {
  callJoinPlcQuizSyncGroup,
  callLeaveSyncedQuizGroup,
  createSyncedQuizGroup,
  pullSyncedQuizContent,
  useSyncedQuizGroupsByIds,
} from '@/hooks/useSyncedQuizGroups';
import { usePlcAutoPullSync } from '@/hooks/usePlcAutoPullSync';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';
import { logError } from '@/utils/logError';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { canEditPlcContent, getPlcMemberEmail } from '@/utils/plc';
import { quizServedQuestionCount } from '@/utils/questionBanks';
import { resolveQuizAssignContent } from '@/utils/quizAssignBankDraw';
import { buildAssignQuizRef } from '@/hooks/quizAssign/builders';
import { pinPlcBankSlots, useBankSources } from '@/hooks/useBankSources';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { getQuizAssignPrefill, getQuizBehavior } from '@/utils/quizBehavior';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import { PlcVersionHistoryPanel } from '@/components/plc/versions/PlcVersionHistoryPanel';
import { PlcSyncConflictPrompt } from '@/components/plc/sync/PlcSyncConflictPrompt';
import { PlcAssignmentImportModal } from '@/components/plc/PlcAssignmentImportModal';
import { PlcQuizImportModal } from '@/components/plc/PlcQuizImportModal';
import {
  PlcSharePickerModal,
  type PlcSharePickerItem,
} from '@/components/plc/PlcSharePickerModal';
import { QuizEditorModal } from '@/components/widgets/QuizWidget/components/QuizEditorModal';
import { PlcQuizPickupStepper } from '@/components/plc/PlcQuizPickupStepper';
import {
  applyPlcStepperStudentPicks,
  savePlcStepperFinalScore,
  plcStepperCreateFields,
  withPlanAnswerChoices,
  type PlcQuizStepperPlan,
} from '@/components/plc/plcQuizStepperAssign';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';

/** The slice of an assessment row these actions need. */
export interface PlcQuizActionTarget {
  plcQuizId: string;
  syncGroupId: string;
  title: string;
  sharedByName: string | null;
}

export interface PlcQuizActionsApi {
  /** Opens the sync-or-copy picker; also the re-import entry point. */
  importQuiz: (target: PlcQuizActionTarget) => void;
  reimportQuiz: (target: PlcQuizActionTarget) => void;
  assignQuiz: (target: PlcQuizActionTarget) => void;
  editQuiz: (target: PlcQuizActionTarget) => void;
  openVersionHistory: (target: PlcQuizActionTarget) => void;
  openSharePicker: () => void;
  busyRowId: string | null;
  /** True while an import/assign is mid-flight or the assign stepper is open. */
  busy: boolean;
  isDriveConnected: boolean;
  isInLibrary: (syncGroupId: string) => boolean;
  modals: React.ReactNode;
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

/** Canonical content fields with unpinned shared slots pinned to a verified PLC-member owner. */
async function pinnedSyncedFields(
  canonical: Parameters<typeof syncedQuizContentFields>[0],
  plc: Pick<Plc, 'id' | 'memberUids'>
): Promise<ReturnType<typeof syncedQuizContentFields>> {
  const fields = syncedQuizContentFields(canonical);
  if (!fields.bankSlots) return fields;
  const bankSlots = await pinPlcBankSlots(fields.bankSlots, plc);
  return { ...fields, bankSlots };
}

export function usePlcQuizActions(plc: Plc): PlcQuizActionsApi {
  const { t } = useTranslation();
  const { user, getAssignmentMode } = useAuth();
  // D11: an assign uses this teacher's last-used settings, not the author's.
  const { lastUsed: lastAssignSettings } = useLastQuizAssignSettings(
    user?.uid,
    true
  );
  const { addToast, rosters } = useDashboard();
  // Assign always runs in Assessment Mode.
  const assignPrefill = useMemo<QuizBehaviorSettings>(
    () => ({
      ...getQuizAssignPrefill(lastAssignSettings),
      sessionMode: 'student',
    }),
    [lastAssignSettings]
  );
  const { quizzes: plcQuizzes, mirrorPlcQuizHeader } = usePlcQuizzes(plc.id);
  const {
    quizzes: personalQuizzes,
    saveQuiz,
    deleteQuiz,
    attachSyncLinkage,
    detachSyncLinkage,
    loadQuizData,
    loadSyncedTranslations,
    pullSyncedQuiz,
    saveDriveSnapshot,
    isDriveConnected,
  } = useQuiz(user?.uid);

  const [importTarget, setImportTarget] = useState<PlcQuizActionTarget | null>(
    null
  );
  const [assignTarget, setAssignTarget] = useState<PlcQuizActionTarget | null>(
    null
  );
  const [versionTarget, setVersionTarget] = useState<{
    syncGroupId: string;
    title: string;
  } | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
  } | null>(null);
  const [savingReplicaId, setSavingReplicaId] = useState<string | null>(null);
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  // Picked sync-or-copy, waiting on the assign stepper.
  const [pickup, setPickup] = useState<{
    target: PlcQuizActionTarget;
    mode: SharedAssignmentImportMode;
  } | null>(null);

  // Cost guard: only subscribe to quiz_assignments while an assign is live.
  const { createAssignment, setAssignmentTargetSkippedCount } =
    useQuizAssignments(assignTarget || pickup ? user?.uid : undefined);
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const { loadBankContentsForQuiz } = useBankSources(
    assignTarget || pickup || busyRowId ? user?.uid : undefined
  );

  const canEdit = useMemo(
    () => (user ? canEditPlcContent(plc, user.uid) : false),
    [plc, user]
  );

  const personalBySyncGroup = useMemo(() => {
    const map = new Map<string, QuizMetadata>();
    for (const q of personalQuizzes) {
      if (q.sync?.groupId) map.set(q.sync.groupId, q);
    }
    return map;
  }, [personalQuizzes]);

  const plcSyncGroupIds = useMemo(
    () => new Set(plcQuizzes.map((q) => q.syncGroupId)),
    [plcQuizzes]
  );

  const syncedReplicas = useMemo(
    () =>
      personalQuizzes.filter(
        (q) => q.sync?.groupId && plcSyncGroupIds.has(q.sync.groupId)
      ),
    [personalQuizzes, plcSyncGroupIds]
  );
  const syncedReplicaGroupIds = useMemo(
    () =>
      syncedReplicas
        .map((q) => q.sync?.groupId)
        .filter((id): id is string => !!id),
    [syncedReplicas]
  );
  const { groups: canonicalGroups } = useSyncedQuizGroupsByIds(
    syncedReplicaGroupIds
  );
  const dirtyReplicaId = editing?.meta.id ?? null;
  const { conflicts, resolveConflict } = usePlcAutoPullSync<QuizMetadata>({
    replicas: syncedReplicas,
    canonicalGroups,
    dirtyReplicaId,
    suspendedReplicaId: savingReplicaId,
    enabled: canEdit && isDriveConnected,
    pull: pullSyncedQuiz,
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
      personalQuizzes
        // A District library copy's sync group belongs to the district; nobody could join it.
        .filter((meta) => !isDistrictLinkedCopy(meta))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((meta) => ({
          id: meta.id,
          title: meta.title,
          metaLine: t('plcDashboard.quizLibrary.sharePicker.itemMeta', {
            count: meta.questionCount,
            date: formatDate(meta.updatedAt),
            defaultValue: '{{count}} question · {{date}}',
            defaultValue_other: '{{count}} questions · {{date}}',
          }),
          alreadyShared: meta.sync?.groupId
            ? plcSyncGroupIds.has(meta.sync.groupId)
            : false,
        })),
    [personalQuizzes, plcSyncGroupIds, t]
  );

  const handleImport = useCallback(
    async (target: PlcQuizActionTarget, mode: SharedAssignmentImportMode) => {
      if (!user) return;
      if (busyRowId) return;
      if (!isDriveConnected) {
        addToast(
          t('plcDashboard.quizLibrary.driveRequired', {
            defaultValue:
              'Connect Google Drive in your account to import PLC assessments.',
          }),
          'error'
        );
        return;
      }

      if (mode === 'sync' && personalBySyncGroup.has(target.syncGroupId)) {
        setImportTarget(null);
        addToast(
          t('plcDashboard.quizLibrary.alreadySynced', {
            title: target.title,
            defaultValue: '"{{title}}" is already synced to your library.',
          }),
          'info'
        );
        return;
      }

      setImportTarget(null);
      setBusyRowId(target.plcQuizId);
      let savedMeta: Awaited<ReturnType<typeof saveQuiz>> | null = null;
      let joinedGroupId: string | null = null;
      try {
        const canonical = await pullSyncedQuizContent(target.syncGroupId);
        const now = Date.now();
        const fresh: QuizData = {
          id: crypto.randomUUID(),
          title: canonical.title,
          questions: canonical.questions,
          ...(await pinnedSyncedFields(canonical, plc)),
          createdAt: now,
          updatedAt: now,
        };
        savedMeta = await saveQuiz(fresh, undefined, canonical.behavior);
        if (mode === 'sync') {
          const joinResult = await callJoinPlcQuizSyncGroup(
            plc.id,
            target.plcQuizId
          );
          joinedGroupId = joinResult.groupId;
          const liveVersion = Math.max(canonical.version, joinResult.version);
          await attachSyncLinkage(savedMeta.id, {
            groupId: target.syncGroupId,
            lastSyncedVersion: liveVersion,
          });
          addToast(
            t('plcDashboard.quizLibrary.importedSync', {
              title: target.title,
              defaultValue: '"{{title}}" added to your library (synced).',
            }),
            'success'
          );
        } else {
          addToast(
            t('plcDashboard.quizLibrary.importedCopy', {
              title: target.title,
              defaultValue: '"{{title}}" copied to your library.',
            }),
            'success'
          );
        }
      } catch (err) {
        logError('usePlcQuizActions.import', err, {
          plcId: plc.id,
          plcQuizId: target.plcQuizId,
          mode,
        });
        if (joinedGroupId) {
          try {
            await callLeaveSyncedQuizGroup(joinedGroupId);
          } catch (leaveErr) {
            logError('usePlcQuizActions.import.rollbackLeave', leaveErr, {
              plcId: plc.id,
              groupId: joinedGroupId,
            });
          }
        }
        if (savedMeta) {
          try {
            await deleteQuiz(savedMeta.id, savedMeta.driveFileId);
          } catch (rollbackErr) {
            logError('usePlcQuizActions.import.rollbackQuiz', rollbackErr, {
              plcId: plc.id,
              quizId: savedMeta.id,
              driveFileId: savedMeta.driveFileId,
            });
          }
        }
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.quizLibrary.importFailed', {
                defaultValue: 'Failed to import assessment.',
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
      busyRowId,
      deleteQuiz,
      isDriveConnected,
      personalBySyncGroup,
      plc,
      saveQuiz,
      t,
      user,
    ]
  );

  const handlePickMode = useCallback(
    (target: PlcQuizActionTarget, mode: SharedAssignmentImportMode) => {
      setAssignTarget(null);
      if (!isDriveConnected) {
        addToast(
          t('plcDashboard.assignmentsLibrary.driveRequired', {
            defaultValue:
              'Connect Google Drive in your account to pick up PLC assignments.',
          }),
          'error'
        );
        return;
      }
      setPickup({ target, mode });
    },
    [addToast, isDriveConnected, t]
  );

  // Nothing is saved until the teacher submits the stepper; a failure rolls back and rethrows.
  const handleAssign = useCallback(
    async (
      target: PlcQuizActionTarget,
      mode: SharedAssignmentImportMode,
      plan: PlcQuizStepperPlan,
      behavior: QuizBehaviorSettings
    ) => {
      // Rejecting keeps the stepper open instead of closing on a no-op.
      if (!user || busyRowId) throw new Error('Assign already in progress');
      setBusyRowId(target.plcQuizId);
      let savedMeta: Awaited<ReturnType<typeof saveQuiz>> | null = null;
      let joinedGroupId: string | null = null;
      let liveVersion: number | undefined;
      try {
        const canonical = await pullSyncedQuizContent(target.syncGroupId);
        const now = Date.now();
        const fresh: QuizData = {
          id: crypto.randomUUID(),
          title: canonical.title,
          questions: canonical.questions,
          ...(await pinnedSyncedFields(canonical, plc)),
          createdAt: now,
          updatedAt: now,
        };
        savedMeta = await saveQuiz(fresh, undefined, canonical.behavior);
        if (mode === 'sync') {
          const joinResult = await callJoinPlcQuizSyncGroup(
            plc.id,
            target.plcQuizId
          );
          joinedGroupId = joinResult.groupId;
          liveVersion = Math.max(canonical.version, joinResult.version);
          await attachSyncLinkage(savedMeta.id, {
            groupId: target.syncGroupId,
            lastSyncedVersion: liveVersion,
          });
        }

        const content = await resolveQuizAssignContent(
          fresh,
          savedMeta.driveFileId,
          { loadBankContentsForQuiz, saveDriveSnapshot },
          { freeze: true }
        );
        const plcLinkage = buildPlcLinkage(plc);
        const quizPlan: PlcQuizStepperPlan = {
          ...plan,
          mixed: withPlanAnswerChoices(plan.mixed, content.questions),
        };
        const fields = plcStepperCreateFields(quizPlan, rosters, {
          behavior: behavior,
          teacherName: (user.displayName ?? '').trim() || undefined,
          content,
          assignmentMode: getAssignmentMode('quiz'),
          // PLC linkage so this pickup registers on the In-progress tab alongside the originator's run.
          plcLinkage: plcLinkage,
          skipPlcTemplateWrite: true,
          ...(mode === 'sync' && liveVersion !== undefined
            ? {
                syncedFrom: {
                  groupId: target.syncGroupId,
                  syncedVersion: liveVersion,
                },
              }
            : {}),
        });
        const created = await createAssignment(
          buildAssignQuizRef({
            meta: savedMeta,
            data: { ...fresh, language: canonical.language },
            driveFileId: content.driveFileId,
            questions: content.questions,
            stimuli: content.stimuli?.length ? content.stimuli : undefined,
          }),
          fields.settings,
          fields.options
        );

        savePlcStepperFinalScore({
          uid: user.uid,
          assignmentId: created.id,
          behavior,
          logScope: 'usePlcQuizActions.assign',
        });
        await applyPlcStepperStudentPicks({
          assignmentId: created.id,
          plan: quizPlan,
          setAssignmentTargets,
          setAssignmentTargetSkippedCount,
          addToast,
          logScope: 'usePlcQuizActions.assign',
        });
        addToast(
          plan.rosters.length > 0
            ? t('plcDashboard.assignmentsLibrary.assignedToClasses', {
                count: plan.rosters.length,
                defaultValue: 'Assigned to {{count}} class.',
                defaultValue_other: 'Assigned to {{count}} classes.',
              })
            : mode === 'sync'
              ? t('plcDashboard.assignmentsLibrary.importedSync', {
                  title: target.title,
                  defaultValue:
                    '"{{title}}" added to your board (paused, synced).',
                })
              : t('plcDashboard.assignmentsLibrary.importedCopy', {
                  title: target.title,
                  defaultValue: '"{{title}}" copied to your board (paused).',
                }),
          'success'
        );
      } catch (err) {
        logError('usePlcQuizActions.assign', err, {
          plcId: plc.id,
          plcQuizId: target.plcQuizId,
          mode,
        });
        if (joinedGroupId) {
          try {
            await callLeaveSyncedQuizGroup(joinedGroupId);
          } catch (leaveErr) {
            logError('usePlcQuizActions.assign.rollbackLeave', leaveErr, {
              plcId: plc.id,
              groupId: joinedGroupId,
            });
          }
        }
        if (savedMeta) {
          try {
            await deleteQuiz(savedMeta.id, savedMeta.driveFileId);
          } catch (rollbackErr) {
            logError('usePlcQuizActions.assign.rollbackQuiz', rollbackErr, {
              plcId: plc.id,
              quizId: savedMeta.id,
              driveFileId: savedMeta.driveFileId,
            });
          }
        }
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.assignmentsLibrary.importFailed', {
                defaultValue: 'Failed to add assignment to your board.',
              }),
          'error'
        );
        throw err;
      } finally {
        setBusyRowId(null);
      }
    },
    [
      addToast,
      attachSyncLinkage,
      busyRowId,
      createAssignment,
      deleteQuiz,
      getAssignmentMode,
      plc,
      rosters,
      saveQuiz,
      setAssignmentTargets,
      setAssignmentTargetSkippedCount,
      t,
      user,
      loadBankContentsForQuiz,
      saveDriveSnapshot,
    ]
  );

  const handleEdit = useCallback(
    async (target: PlcQuizActionTarget) => {
      if (!user) return;
      if (!isDriveConnected) {
        addToast(
          t('plcDashboard.quizLibrary.driveRequiredForEdit', {
            defaultValue:
              'Connect Google Drive in your account to edit PLC assessments.',
          }),
          'error'
        );
        return;
      }

      setBusyRowId(target.plcQuizId);
      let savedMeta: Awaited<ReturnType<typeof saveQuiz>> | null = null;
      let joinedGroupId: string | null = null;
      let autoImported = false;
      try {
        let personalMeta: QuizMetadata | undefined = personalBySyncGroup.get(
          target.syncGroupId
        );
        if (!personalMeta) {
          autoImported = true;
          const canonical = await pullSyncedQuizContent(target.syncGroupId);
          const now = Date.now();
          const fresh: QuizData = {
            id: crypto.randomUUID(),
            title: canonical.title,
            questions: canonical.questions,
            ...(await pinnedSyncedFields(canonical, plc)),
            createdAt: now,
            updatedAt: now,
          };
          savedMeta = await saveQuiz(fresh, undefined, canonical.behavior);
          const joinResult = await callJoinPlcQuizSyncGroup(
            plc.id,
            target.plcQuizId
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

        const quizData = await loadQuizData(personalMeta.driveFileId);
        setEditing({ quiz: quizData, meta: personalMeta });
        if (autoImported) {
          addToast(
            t('plcDashboard.quizLibrary.editAutoImported', {
              title: target.title,
              defaultValue:
                '"{{title}}" added to your library — opening editor.',
            }),
            'info'
          );
        }
      } catch (err) {
        logError('usePlcQuizActions.edit', err, {
          plcId: plc.id,
          plcQuizId: target.plcQuizId,
        });
        if (joinedGroupId) {
          try {
            await callLeaveSyncedQuizGroup(joinedGroupId);
          } catch (leaveErr) {
            logError('usePlcQuizActions.edit.rollbackLeave', leaveErr, {
              plcId: plc.id,
              groupId: joinedGroupId,
            });
          }
        }
        if (savedMeta) {
          try {
            await deleteQuiz(savedMeta.id, savedMeta.driveFileId);
          } catch (rollbackErr) {
            logError('usePlcQuizActions.edit.rollbackQuiz', rollbackErr, {
              plcId: plc.id,
              quizId: savedMeta.id,
              driveFileId: savedMeta.driveFileId,
            });
          }
        }
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.quizLibrary.editFailed', {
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
      deleteQuiz,
      isDriveConnected,
      loadQuizData,
      personalBySyncGroup,
      plc,
      saveQuiz,
      t,
      user,
    ]
  );

  const handleSaveEdit = useCallback(
    async (updated: QuizData, behavior: QuizBehaviorSettings) => {
      if (!editing) return;
      setSavingReplicaId(editing.meta.id);
      try {
        await saveQuiz(updated, editing.meta.driveFileId, behavior);
        const groupId = editing.meta.sync?.groupId;
        const header = groupId
          ? plcQuizzes.find((q) => q.syncGroupId === groupId)
          : undefined;
        if (header) {
          void mirrorPlcQuizHeader(header.id, {
            title: updated.title,
            questionCount: quizServedQuestionCount(updated),
            sessionMode: behavior.sessionMode,
            sessionOptions: behavior.sessionOptions,
            attemptLimit: behavior.attemptLimit,
          });
        }
        addToast(
          t('plcDashboard.quizLibrary.editSaved', {
            defaultValue:
              'Assessment saved — teammates will sync automatically.',
          }),
          'success'
        );
      } catch (err) {
        if (err instanceof SyncedQuizVersionConflictError) {
          try {
            await pullSyncedQuiz(editing.meta);
          } catch (pullErr) {
            logError('usePlcQuizActions.saveEdit.autoPull', pullErr, {
              plcId: plc.id,
              quizId: editing.meta.id,
              syncGroupId: editing.meta.sync?.groupId ?? null,
            });
          }
          setEditing(null);
          addToast(
            t('plcDashboard.quizLibrary.editConflict', {
              defaultValue:
                'Another teacher published an update to this assessment. We pulled their changes; your unsaved edits were not saved. Reopen the assessment to re-apply.',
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
    [
      addToast,
      editing,
      mirrorPlcQuizHeader,
      plc.id,
      plcQuizzes,
      pullSyncedQuiz,
      saveQuiz,
      t,
    ]
  );

  const handleShareFromPicker = useCallback(
    async (personalQuizId: string): Promise<void> => {
      let groupCreatedAndLinked: { syncGroupId: string } | null = null;
      try {
        if (!user) throw new Error('Not authenticated.');
        const meta = personalQuizzes.find((q) => q.id === personalQuizId);
        if (!meta) throw new Error('Assessment no longer in your library.');
        if (isDistrictLinkedCopy(meta)) {
          throw new Error(
            'District library assessments stay with the district. Make your own copy to share it.'
          );
        }
        if (meta.sync?.groupId && plcSyncGroupIds.has(meta.sync.groupId)) {
          addToast(
            t('plcDashboard.quizLibrary.sharePicker.alreadySharedToast', {
              title: meta.title,
              defaultValue: '"{{title}}" is already shared with this PLC.',
            }),
            'info'
          );
          setSharePickerOpen(false);
          return;
        }

        const data = await loadQuizData(meta.driveFileId);
        let syncGroupId: string;
        if (meta.sync) {
          syncGroupId = meta.sync.groupId;
        } else {
          syncGroupId = crypto.randomUUID();
          await createSyncedQuizGroup({
            groupId: syncGroupId,
            uid: user.uid,
            title: data.title,
            questions: data.questions,
            ...syncedQuizContentFields(data),
            plcId: plc.id,
            behavior: meta.behavior,
            // Peers cannot read the owner's drive.file sidecars, so seed the
            // group doc with them at share time (plan §11 PR5).
            ...syncedTranslationsInput(
              await loadSyncedTranslations(meta, {
                title: data.title,
                questions: data.questions,
                stimuli: data.stimuli,
                behavior: meta.behavior,
              })
            ),
          });
          try {
            await attachSyncLinkage(meta.id, {
              groupId: syncGroupId,
              lastSyncedVersion: 1,
            });
            groupCreatedAndLinked = { syncGroupId };
          } catch (linkageErr) {
            try {
              await callLeaveSyncedQuizGroup(syncGroupId);
            } catch (leaveErr) {
              logError(
                'usePlcQuizActions.shareFromPicker.rollbackLeave',
                leaveErr,
                { plcId: plc.id, syncGroupId }
              );
            }
            throw linkageErr;
          }
        }

        const ownerEmailLower =
          getPlcMemberEmail(plc, user.uid) ??
          (user.email ? user.email.toLowerCase() : '');
        const { sessionMode, sessionOptions, attemptLimit } =
          getQuizBehavior(meta);
        try {
          await writePlcQuizEntry(plc.id, user.uid, {
            plcQuizId: crypto.randomUUID(),
            syncGroupId,
            title: data.title,
            questionCount: quizServedQuestionCount(data),
            sharedByName: user.displayName ?? '',
            sharedByEmail: ownerEmailLower,
            sessionMode,
            sessionOptions,
            attemptLimit,
            quizId: meta.id,
          });
        } catch (entryErr) {
          if (groupCreatedAndLinked) {
            await rollbackMintedSyncGroup({
              itemId: meta.id,
              groupId: groupCreatedAndLinked.syncGroupId,
              detachSyncLinkage,
              leaveGroup: callLeaveSyncedQuizGroup,
              logScope: 'usePlcQuizActions.shareFromPicker',
              context: { plcId: plc.id },
            });
          }
          throw entryErr;
        }

        addToast(
          t('plcDashboard.quizLibrary.sharePicker.sharedToast', {
            title: meta.title,
            defaultValue: '"{{title}}" shared with this PLC.',
          }),
          'success'
        );
        setSharePickerOpen(false);
      } catch (err) {
        logError('usePlcQuizActions.shareFromPicker', err, {
          plcId: plc.id,
          personalQuizId,
          ...(groupCreatedAndLinked
            ? { syncGroupId: groupCreatedAndLinked.syncGroupId }
            : {}),
        });
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.quizLibrary.sharePicker.shareFailed', {
                defaultValue: 'Failed to share assessment with this PLC.',
              }),
          'error'
        );
      }
    },
    [
      addToast,
      attachSyncLinkage,
      detachSyncLinkage,
      loadQuizData,
      loadSyncedTranslations,
      personalQuizzes,
      plc,
      plcSyncGroupIds,
      t,
      user,
    ]
  );

  const isInLibrary = useCallback(
    (syncGroupId: string) => personalBySyncGroup.has(syncGroupId),
    [personalBySyncGroup]
  );

  const openVersionHistory = useCallback((target: PlcQuizActionTarget) => {
    setVersionTarget({ syncGroupId: target.syncGroupId, title: target.title });
  }, []);

  const editQuiz = useCallback(
    (target: PlcQuizActionTarget) => void handleEdit(target),
    [handleEdit]
  );

  const modals = (
    <>
      {importTarget && (
        <PlcQuizImportModal
          quizTitle={importTarget.title}
          sharedByName={importTarget.sharedByName ?? ''}
          onPick={(mode) => void handleImport(importTarget, mode)}
          onClose={() => setImportTarget(null)}
          canSync={canEdit}
        />
      )}
      {assignTarget && (
        <PlcAssignmentImportModal
          quizTitle={assignTarget.title}
          sharedByName={assignTarget.sharedByName ?? ''}
          onPick={(mode) => handlePickMode(assignTarget, mode)}
          onClose={() => setAssignTarget(null)}
          canSync={canEdit}
        />
      )}
      {pickup && (
        <PlcQuizPickupStepper
          title={pickup.target.title}
          initialBehavior={assignPrefill}
          onClose={() => setPickup(null)}
          onAssign={(plan, behavior) =>
            handleAssign(pickup.target, pickup.mode, plan, behavior)
          }
        />
      )}
      <QuizEditorModal
        isOpen={editing !== null}
        quiz={editing?.quiz ?? null}
        behavior={editing ? getQuizBehavior(editing.meta) : undefined}
        metadata={editing?.meta ?? null}
        onClose={() => setEditing(null)}
        onSave={handleSaveEdit}
      />
      {versionTarget && canEdit && (
        <PlcVersionHistoryPanel
          plc={plc}
          groupId={versionTarget.syncGroupId}
          kind="quiz"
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
      {sharePickerOpen && (
        <PlcSharePickerModal
          widgetType="quiz"
          title={t('plcDashboard.quizLibrary.sharePicker.title', {
            defaultValue: 'Share an assessment with this PLC',
          })}
          subtitle={plc.name}
          prompt={t('plcDashboard.quizLibrary.sharePicker.prompt', {
            defaultValue:
              'Pick an assessment from your personal library. Teammates will then be able to import it from this list.',
          })}
          emptyMessage={t('plcDashboard.quizLibrary.sharePicker.empty', {
            defaultValue:
              'You have no assessments in your personal library yet.',
          })}
          items={sharePickerItems}
          onPick={handleShareFromPicker}
          onClose={() => setSharePickerOpen(false)}
        />
      )}
    </>
  );

  return {
    importQuiz: setImportTarget,
    reimportQuiz: setImportTarget,
    assignQuiz: setAssignTarget,
    editQuiz,
    openVersionHistory,
    openSharePicker: () => setSharePickerOpen(true),
    busyRowId,
    busy: busyRowId !== null || pickup !== null,
    isDriveConnected,
    isInLibrary,
    modals,
  };
}
