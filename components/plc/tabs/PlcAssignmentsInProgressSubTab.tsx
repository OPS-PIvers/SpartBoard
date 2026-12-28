import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardList } from 'lucide-react';
import type {
  Plc,
  PlcAssignmentIndexEntry,
  PlcAssignmentTemplate,
  QuizBehaviorSettings,
  QuizData,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { usePlcAssignmentIndex } from '@/hooks/usePlcAssignmentIndex';
import { usePlcAssignments } from '@/hooks/usePlcAssignments';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useBankSources } from '@/hooks/useBankSources';
import { resolveQuizAssignContent } from '@/utils/quizAssignBankDraw';
import { buildAssignQuizRef } from '@/hooks/quizAssign/builders';
import {
  callJoinPlcAssignmentSyncGroup,
  callLeaveSyncedQuizGroup,
  pullSyncedQuizContent,
} from '@/hooks/useSyncedQuizGroups';
import type { SharedAssignmentImportMode } from '@/hooks/useQuizAssignments';
import { logError } from '@/utils/logError';
import { canEditPlcContent, getPlcMemberEmails } from '@/utils/plc';
import { PlcAssignmentImportModal } from '../PlcAssignmentImportModal';
import { PlcAssignmentSessionModal } from '@/components/plc/assignments/PlcAssignmentSessionModal';
import { PlcQuizPickupStepper } from '@/components/plc/PlcQuizPickupStepper';
import {
  applyPlcStepperStudentPicks,
  savePlcStepperFinalScore,
  plcStepperCreateFields,
  withPlanAnswerChoices,
  type PlcQuizStepperPlan,
} from '@/components/plc/plcQuizStepperAssign';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { useAssignAutoTranslate } from '@/hooks/useAssignAutoTranslate';
import { PlcAssignmentIndexRow } from './PlcAssignmentIndexRow';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import { toAssessmentBehavior } from '@/utils/quizBehavior';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import type { AssignmentRowView } from '@/components/common/library/assignmentRowOpen';

interface PlcAssignmentsInProgressSubTabProps {
  plc: Plc;
  kindFilter?: PlcAssignmentIndexEntry['kind'];
}

interface InProgressImportTarget extends Pick<
  PlcAssignmentTemplate,
  | 'quizTitle'
  | 'syncGroupId'
  | 'sessionMode'
  | 'sessionOptions'
  | 'attemptLimit'
  | 'sharedByName'
> {
  plcAssignmentId: string;
  sheetUrl: string;
}

type SyncedQuizContent = Awaited<ReturnType<typeof pullSyncedQuizContent>>;

const pickupBehavior = (
  target: InProgressImportTarget,
  canonical: SyncedQuizContent
): QuizBehaviorSettings =>
  canonical.behavior ?? {
    sessionMode: target.sessionMode,
    sessionOptions: target.sessionOptions,
    attemptLimit: target.attemptLimit,
  };

export const PlcAssignmentsInProgressSubTab: React.FC<
  PlcAssignmentsInProgressSubTabProps
> = ({ plc, kindFilter }) => {
  const { t } = useTranslation();
  const { user, getAssignmentMode } = useAuth();
  const { addToast, rosters } = useDashboard();
  const { entries, loading } = usePlcAssignmentIndex(plc.id);
  const { templates, loading: templatesLoading } = usePlcAssignments(plc.id);

  const [sessionModal, setSessionModal] = useState<{
    assignmentId: string;
    kind: PlcAssignmentIndexEntry['kind'];
    view: AssignmentRowView;
  } | null>(null);

  const [importTarget, setImportTarget] =
    useState<InProgressImportTarget | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [pickup, setPickup] = useState<{
    target: InProgressImportTarget;
    mode: SharedAssignmentImportMode;
    canonical: SyncedQuizContent;
  } | null>(null);

  const importActive =
    importTarget !== null || busyRowId !== null || pickup !== null;
  const {
    saveQuiz,
    deleteQuiz,
    attachSyncLinkage,
    saveDriveSnapshot,
    isDriveConnected,
  } = useQuiz(importActive ? user?.uid : undefined);
  const { createAssignment, setAssignmentTargetSkippedCount } =
    useQuizAssignments(importActive ? user?.uid : undefined);
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const { pickupTranslations } = useAssignAutoTranslate(addToast);
  const { loadBankContentsForQuiz } = useBankSources(
    importActive ? user?.uid : undefined
  );

  const visible = useMemo(
    () =>
      entries.filter(
        (e) =>
          (e.status === 'active' || e.status === 'paused') &&
          (kindFilter === undefined || e.kind === kindFilter)
      ),
    [entries, kindFilter]
  );

  const templateByEntryId = useMemo(() => {
    const map = new Map<string, PlcAssignmentTemplate>();
    for (const entry of visible) {
      const match = templates.find(
        (tpl) =>
          tpl.sharedBy === entry.ownerUid && tpl.quizTitle === entry.title
      );
      if (match) map.set(entry.id, match);
    }
    return map;
  }, [visible, templates]);

  const handleMonitor = useCallback(
    (assignmentId: string, kind: PlcAssignmentIndexEntry['kind']) => {
      setSessionModal({ assignmentId, kind, view: 'monitor' });
    },
    []
  );

  const handleResults = useCallback(
    (assignmentId: string, kind: PlcAssignmentIndexEntry['kind']) => {
      setSessionModal({ assignmentId, kind, view: 'results' });
    },
    []
  );

  const handlePickMode = useCallback(
    async (
      target: InProgressImportTarget,
      mode: SharedAssignmentImportMode
    ) => {
      setImportTarget(null);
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
      setBusyRowId(target.plcAssignmentId);
      try {
        const canonical = await pullSyncedQuizContent(target.syncGroupId);
        setPickup({ target, mode, canonical });
      } catch (err) {
        logError('PlcAssignmentsInProgressSubTab.pull', err, {
          plcId: plc.id,
          plcAssignmentId: target.plcAssignmentId,
        });
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.assignmentsLibrary.importFailed', {
                defaultValue: 'Failed to add assignment to your board.',
              }),
          'error'
        );
      } finally {
        setBusyRowId(null);
      }
    },
    [addToast, isDriveConnected, plc.id, t]
  );

  const handleImport = useCallback(
    async (
      target: InProgressImportTarget,
      mode: SharedAssignmentImportMode,
      plan: PlcQuizStepperPlan,
      assignBehavior: QuizBehaviorSettings
    ) => {
      if (!user || busyRowId) throw new Error('Assign already in progress');
      setBusyRowId(target.plcAssignmentId);
      let savedMeta: Awaited<ReturnType<typeof saveQuiz>> | null = null;
      let joinedGroupId: string | null = null;
      let liveVersion: number | undefined;

      try {
        const canonical = await pullSyncedQuizContent(target.syncGroupId);
        const now = Date.now();
        const fresh: QuizData = {
          id: crypto.randomUUID(),
          title: canonical.title,
          questions: structuredClone(canonical.questions),
          ...structuredClone(syncedQuizContentFields(canonical)),
          createdAt: now,
          updatedAt: now,
        };
        savedMeta = await saveQuiz(
          fresh,
          undefined,
          pickupBehavior(target, canonical)
        );

        if (mode === 'sync') {
          const joinResult = await callJoinPlcAssignmentSyncGroup(
            plc.id,
            target.plcAssignmentId
          );
          if (!joinResult.alreadyJoined) joinedGroupId = joinResult.groupId;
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
        const quizPlan: PlcQuizStepperPlan = {
          ...plan,
          mixed: withPlanAnswerChoices(plan.mixed, content.questions),
        };
        const translationIndex = await pickupTranslations({
          meta: savedMeta,
          data: { ...fresh, language: canonical.language },
          groupTranslations: canonical.translations,
          mode,
          overridesByKey: quizPlan.mixed.targeting?.overridesByKey ?? {},
        });
        const fields = plcStepperCreateFields(quizPlan, rosters, {
          behavior: assignBehavior,
          teacherName: (user.displayName ?? '').trim() || undefined,
          content,
          assignmentMode: getAssignmentMode('quiz'),
          plcLinkage: {
            id: plc.id,
            name: plc.name,
            sheetUrl: target.sheetUrl,
            memberEmails: getPlcMemberEmails(plc),
          },
          skipPlcTemplateWrite: true,
          translationIndex,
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
          behavior: assignBehavior,
          logScope: 'PlcAssignmentsInProgressSubTab.import',
        });
        await applyPlcStepperStudentPicks({
          assignmentId: created.id,
          plan: quizPlan,
          setAssignmentTargets,
          setAssignmentTargetSkippedCount,
          addToast,
          logScope: 'PlcAssignmentsInProgressSubTab.import',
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
                  title: target.quizTitle,
                  defaultValue:
                    '"{{title}}" added to your board (paused, synced).',
                })
              : t('plcDashboard.assignmentsLibrary.importedCopy', {
                  title: target.quizTitle,
                  defaultValue: '"{{title}}" copied to your board (paused).',
                }),
          'success'
        );
      } catch (err) {
        logError('PlcAssignmentsInProgressSubTab.import', err, {
          plcId: plc.id,
          plcAssignmentId: target.plcAssignmentId,
          mode,
        });
        if (joinedGroupId) {
          try {
            await callLeaveSyncedQuizGroup(joinedGroupId);
          } catch (leaveErr) {
            logError(
              'PlcAssignmentsInProgressSubTab.import.rollbackLeave',
              leaveErr,
              { plcId: plc.id, groupId: joinedGroupId }
            );
          }
        }
        if (savedMeta) {
          try {
            await deleteQuiz(savedMeta.id, savedMeta.driveFileId);
          } catch (rollbackErr) {
            logError(
              'PlcAssignmentsInProgressSubTab.import.rollbackQuiz',
              rollbackErr,
              { plcId: plc.id, quizId: savedMeta.id }
            );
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
      loadBankContentsForQuiz,
      saveDriveSnapshot,
      plc,
      rosters,
      saveQuiz,
      setAssignmentTargets,
      setAssignmentTargetSkippedCount,
      t,
      user,
      pickupTranslations,
    ]
  );

  if (loading || templatesLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[200px] text-slate-400">
        <Spinner size="md" />
      </div>
    );
  }

  if (visible.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[300px] px-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-5">
          <ClipboardList className="w-7 h-7 text-slate-400" />
        </div>
        <h3 className="text-lg font-bold text-slate-700">
          {t('plcDashboard.assignmentsInProgress.emptyTitle', {
            defaultValue: 'No assignments in progress',
          })}
        </h3>
      </div>
    );
  }

  const currentUid = user?.uid;

  return (
    <div className="flex flex-col gap-3 px-1">
      <div className="flex items-baseline justify-between mb-1">
        <SectionLabel as="h3" size="xs" tone="faint" space="none">
          {t('plcDashboard.assignmentsInProgress.heading', {
            defaultValue: 'Live Across the Team',
          })}
        </SectionLabel>
        <span className="text-xxs text-slate-500">
          {t('plcDashboard.assignmentsInProgress.count', {
            count: visible.length,
            defaultValue: '{{count}} running',
            defaultValue_other: '{{count}} running',
          })}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {visible.map((entry) => {
          const isOwner = entry.ownerUid === currentUid;
          const template = isOwner
            ? undefined
            : templateByEntryId.get(entry.id);
          return (
            <PlcAssignmentIndexRow
              key={entry.id}
              entry={entry}
              showStatusPill
              onMonitor={
                isOwner ? () => handleMonitor(entry.id, entry.kind) : undefined
              }
              onResults={
                isOwner ? () => handleResults(entry.id, entry.kind) : undefined
              }
              onAssignToMyClasses={
                !isOwner && template
                  ? () =>
                      setImportTarget({
                        plcAssignmentId: template.id,
                        syncGroupId: template.syncGroupId,
                        quizTitle: template.quizTitle,
                        sharedByName: template.sharedByName,
                        sessionMode: template.sessionMode,
                        sessionOptions: template.sessionOptions,
                        attemptLimit: template.attemptLimit,
                        sheetUrl: entry.sheetUrl,
                      })
                  : undefined
              }
              isBusy={!!busyRowId && template?.id === busyRowId}
            />
          );
        })}
      </div>

      {/* Monitor/Results — stacked on top of the PLC dashboard */}
      {sessionModal && (
        <PlcAssignmentSessionModal
          assignmentId={sessionModal.assignmentId}
          kind={sessionModal.kind}
          view={sessionModal.view}
          onClose={() => setSessionModal(null)}
        />
      )}

      {/* Sync/copy mode picker for "Assign to my classes" */}
      {importTarget && (
        <PlcAssignmentImportModal
          quizTitle={importTarget.quizTitle}
          sharedByName={importTarget.sharedByName}
          onPick={(mode) => void handlePickMode(importTarget, mode)}
          onClose={() => setImportTarget(null)}
          canSync={canEditPlcContent(plc, user?.uid ?? '')}
        />
      )}

      {pickup && (
        <PlcQuizPickupStepper
          title={pickup.target.quizTitle}
          initialBehavior={toAssessmentBehavior(
            pickupBehavior(pickup.target, pickup.canonical)
          )}
          onClose={() => setPickup(null)}
          onAssign={(plan, behavior) =>
            handleImport(pickup.target, pickup.mode, plan, behavior)
          }
        />
      )}
    </div>
  );
};
