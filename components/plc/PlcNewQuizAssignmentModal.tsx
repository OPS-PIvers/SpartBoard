import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AssignmentMode,
  Plc,
  QuizBehaviorSettings,
  QuizMetadata,
  QuizSessionOptions,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useBankSources } from '@/hooks/useBankSources';
import { resolveQuizAssignContent } from '@/utils/quizAssignBankDraw';
import { buildAssignQuizRef } from '@/hooks/quizAssign/builders';
import { usePlcQuizzes } from '@/hooks/usePlcQuizzes';
import { resolveQuizPlcLinkageForAssign } from '@/hooks/quizAssign/plcLinkage';
import { logError } from '@/utils/logError';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { callLeaveSyncedQuizGroup } from '@/hooks/useSyncedQuizGroups';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import {
  PlcSharePickerModal,
  type PlcSharePickerItem,
} from './PlcSharePickerModal';

import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import { toAssessmentBehavior } from '@/utils/quizBehavior';
import type { AssignClassesValue } from '@/utils/assignTargets';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { useAssignAutoTranslate } from '@/hooks/useAssignAutoTranslate';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { useQuizHandRaiseMode } from '@/hooks/useQuizHandRaiseMode';
import {
  defaultWhenValue,
  type AssignWhenValue,
} from '@/components/common/library/assignStepper/assignWhenValue';
import { QuizAssignStepper } from '@/components/widgets/QuizWidget/components/QuizAssignStepper';
import {
  applyPlcStepperStudentPicks,
  savePlcStepperFinalScore,
  planPlcQuizStepperAssign,
  plcStepperCreateFields,
} from './plcQuizStepperAssign';
import { formatMonthDayYear as formatShortDate } from '@/utils/formatDates';

interface PlcNewQuizAssignmentModalProps {
  plc: Plc;
  assignmentMode?: AssignmentMode;
  onClose: () => void;
  onCreated?: (info: { assignmentId: string; quizTitle: string }) => void;
}

export const PlcNewQuizAssignmentModal: React.FC<
  PlcNewQuizAssignmentModalProps
> = ({ plc, assignmentMode = 'submissions', onClose, onCreated }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { lastUsed: lastAssignSettings, save: saveLastAssignSettings } =
    useLastQuizAssignSettings(user?.uid, true);
  const [editedAssignSettings, setEditedAssignSettings] =
    useState<QuizBehaviorSettings | null>(null);
  const splitAssignSettings = useMemo(
    () => editedAssignSettings ?? getQuizAssignPrefill(lastAssignSettings),
    [editedAssignSettings, lastAssignSettings]
  );
  const { addToast, rosters, updateRoster } = useDashboard();
  const periodAccess = useAssignPeriodAccess(updateRoster);
  const handRaiseMode = useQuizHandRaiseMode();
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const { autoTranslateTargetedLocales } = useAssignAutoTranslate(addToast);
  const [stepperClasses, setStepperClasses] = useState<AssignClassesValue>({
    classIds: [],
    studentsByClass: {},
  });
  const [stepperWhen, setStepperWhen] = useState<AssignWhenValue | null>(null);
  const {
    quizzes,
    loadQuizData,
    saveDriveSnapshot,
    attachSyncLinkage,
    detachSyncLinkage,
    loadSyncedTranslations,
    isDriveConnected,
  } = useQuiz(user?.uid);
  const { loadBankContentsForQuiz } = useBankSources(user?.uid);
  const { createAssignment, setAssignmentTargetSkippedCount } =
    useQuizAssignments(user?.uid);
  const { quizzes: plcLibrary } = usePlcQuizzes(plc.id);

  const [step, setStep] = useState<'pick' | 'configure'>('pick');
  const [pickedQuiz, setPickedQuiz] = useState<QuizMetadata | null>(null);
  const submittingRef = useRef(false);
  const outward = useViewAsOutward();

  const templateQuizzes = useMemo(
    () => quizzes.filter((q) => !isDistrictLinkedCopy(q)),
    [quizzes]
  );
  const pickerItems: PlcSharePickerItem[] = useMemo(
    () =>
      templateQuizzes.map((quiz) => ({
        id: quiz.id,
        title: quiz.title,
        metaLine: t('plcDashboard.newAssignment.quiz.metaLine', {
          count: quiz.questionCount ?? 0,
          date: formatShortDate(quiz.updatedAt ?? quiz.createdAt ?? 0),
          defaultValue: '{{count}} questions · {{date}}',
        }),
      })),
    [templateQuizzes, t]
  );

  const handlePick = useCallback(
    (quizId: string): Promise<void> => {
      const meta = templateQuizzes.find((q) => q.id === quizId);
      if (!meta) {
        addToast(
          t('plcDashboard.newAssignment.quiz.missingFromLibrary', {
            defaultValue: 'That assessment is no longer in your library.',
          }),
          'error'
        );
        return Promise.resolve();
      }
      const unanswered = meta.needsKeyCount ?? 0;
      if (unanswered > 0) {
        addToast(
          t('plcDashboard.newAssignment.quiz.needsAnswers', {
            count: unanswered,
            defaultValue:
              '{{count}} question still needs an answer. Open the assessment and fill it in before you share it.',
            defaultValue_other:
              '{{count}} questions still need an answer. Open the assessment and fill them in before you share it.',
          }),
          'error'
        );
        return Promise.resolve();
      }
      setPickedQuiz(meta);
      setStepperWhen(
        defaultWhenValue({
          activity: 'quiz',
          bellAvailable: !!periodAccess,
          manualAvailable: true,
        })
      );
      setStep('configure');
      return Promise.resolve();
    },
    [addToast, templateQuizzes, t, periodAccess]
  );

  const handleSubmit = useCallback(
    async (confirmed = false) => {
      if (submittingRef.current || outward.locked) return;
      if (!pickedQuiz || !user || !stepperWhen) return;
      if (
        outward.active &&
        !confirmed &&
        !(await outward.confirm('Create assignment', VIEW_AS_WRITES.assign))
      )
        return;
      submittingRef.current = true;

      let createdSyncGroupId: string | null = null;
      let assignmentCreated = false;
      try {
        const data = await loadQuizData(pickedQuiz.driveFileId);
        const content = await resolveQuizAssignContent(
          data,
          pickedQuiz.driveFileId,
          { loadBankContentsForQuiz, saveDriveSnapshot },
          { freeze: true }
        );

        const stepperPlan = planPlcQuizStepperAssign({
          classes: stepperClasses,
          when: stepperWhen,
          rosters,
          bellWindow: periodAccess?.bellWindow,
          questions: content.questions,
        });
        const translationIndex = await autoTranslateTargetedLocales(
          pickedQuiz,
          data,
          stepperPlan.mixed.targeting?.overridesByKey ?? {}
        );
        const {
          plcLinkage,
          plcPoolSyncGroupId,
          plcTemplateSyncGroupId,
          mintedSyncGroupId,
        } = await resolveQuizPlcLinkageForAssign({
          plc,
          uid: user.uid,
          meta: pickedQuiz,
          data,
          plcLibrary,
          canPromote: true,
          attachSyncLinkage,
          loadSyncedTranslations,
          logScope: 'PlcNewQuizAssignmentModal',
        });
        createdSyncGroupId = mintedSyncGroupId ?? null;

        const behavior = toAssessmentBehavior(splitAssignSettings);
        const sessionOptions: QuizSessionOptions = behavior.sessionOptions;

        const fields = plcStepperCreateFields(stepperPlan, rosters, {
          behavior,
          teacherName: (user.displayName ?? '').trim() || undefined,
          content,
          assignmentMode,
          plcLinkage,
          plcPoolSyncGroupId,
          plcTemplateSyncGroupId,
          translationIndex,
        });
        const { id: assignmentId } = await createAssignment(
          buildAssignQuizRef({
            meta: pickedQuiz,
            data,
            driveFileId: content.driveFileId,
            questions: content.questions,
            stimuli: content.stimuli,
          }),
          fields.settings,
          fields.options
        );
        assignmentCreated = true;

        saveLastAssignSettings({
          sessionMode: behavior.sessionMode,
          sessionOptions,
          attemptLimit: behavior.attemptLimit,
        });

        savePlcStepperFinalScore({
          uid: user.uid,
          assignmentId,
          behavior,
          logScope: 'PlcNewQuizAssignmentModal',
        });
        await applyPlcStepperStudentPicks({
          assignmentId,
          plan: stepperPlan,
          setAssignmentTargets,
          setAssignmentTargetSkippedCount,
          addToast,
          logScope: 'PlcNewQuizAssignmentModal',
        });

        const gated = fields.options.initialStatus === 'active';
        const createdKey = gated ? 'StepperCreated' : 'Created';
        addToast(
          t(`plcDashboard.newAssignment.quiz.group${createdKey}`, {
            title: pickedQuiz.title,
            defaultValue: gated
              ? '"{{title}}" created and shared with this group.'
              : '"{{title}}" created (paused) and shared with this group.',
          }),
          'success'
        );
        onCreated?.({ assignmentId, quizTitle: pickedQuiz.title });
        onClose();
      } catch (err) {
        logError(
          'PlcNewQuizAssignmentModal.submit',
          err instanceof Error ? err : new Error(String(err)),
          { plcId: plc.id, quizId: pickedQuiz?.id }
        );
        if (createdSyncGroupId && pickedQuiz && !assignmentCreated) {
          await rollbackMintedSyncGroup({
            itemId: pickedQuiz.id,
            groupId: createdSyncGroupId,
            detachSyncLinkage,
            leaveGroup: callLeaveSyncedQuizGroup,
            logScope: 'PlcNewQuizAssignmentModal',
            context: { plcId: plc.id },
          });
        }
        addToast(
          err instanceof Error
            ? err.message
            : t('plcDashboard.newAssignment.quiz.groupCreateFailed', {
                defaultValue: 'Failed to create the team assignment.',
              }),
          'error'
        );
      } finally {
        submittingRef.current = false;
      }
    },
    [
      addToast,
      outward,
      assignmentMode,
      attachSyncLinkage,
      detachSyncLinkage,
      loadSyncedTranslations,
      createAssignment,
      loadQuizData,
      loadBankContentsForQuiz,
      saveDriveSnapshot,
      onClose,
      onCreated,
      pickedQuiz,
      plc,
      rosters,
      t,
      user,
      plcLibrary,
      splitAssignSettings,
      stepperWhen,
      stepperClasses,
      periodAccess,
      saveLastAssignSettings,
      setAssignmentTargets,
      setAssignmentTargetSkippedCount,
      autoTranslateTargetedLocales,
    ]
  );

  if (step === 'pick') {
    return (
      <PlcSharePickerModal
        widgetType="quiz"
        title={t('plcDashboard.newAssignment.quiz.groupPickTitle', {
          defaultValue: 'New Team Assessment Assignment',
        })}
        subtitle={t('plcDashboard.newAssignment.quiz.pickSubtitle', {
          name: plc.name,
          defaultValue: 'Shared with {{name}}',
        })}
        prompt={
          isDriveConnected
            ? t('plcDashboard.newAssignment.quiz.pickPrompt', {
                defaultValue: 'It starts paused.',
              })
            : t('plcDashboard.newAssignment.quiz.pickPromptNoDrive', {
                defaultValue: 'Connect Google Drive to pick an assessment.',
              })
        }
        emptyMessage={t('plcDashboard.newAssignment.quiz.pickEmpty', {
          defaultValue: 'No quizzes yet. Make one in the Quiz widget.',
        })}
        items={pickerItems}
        onPick={handlePick}
        onClose={onClose}
      />
    );
  }

  if (!pickedQuiz || !stepperWhen) return null;

  return (
    <QuizAssignStepper
      title={pickedQuiz.title}
      rosters={rosters}
      classes={stepperClasses}
      onClassesChange={setStepperClasses}
      when={stepperWhen}
      onWhenChange={setStepperWhen}
      behavior={splitAssignSettings}
      onBehaviorChange={setEditedAssignSettings}
      periodAccess={periodAccess}
      hasManualGrading={false}
      handRaiseMode={handRaiseMode}
      submitLabel="Assign"
      onClose={onClose}
      onSubmit={() => handleSubmit(true)}
    />
  );
};
