import { useEffect, useRef, useState } from 'react';
import type {
  PaperBatch,
  Plc,
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizWidgetKind,
} from '@/types';
import {
  EMPTY_ASSIGN_CLASSES_VALUE,
  type AssignClassesValue,
} from '@/components/common/library/assignStepper/assignClassesValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';
import type {
  PaperAssignOptions,
  PaperAssignPicks,
  PaperPrintSetup,
} from '@/components/widgets/QuizWidget/components/PaperPrintModal';
import {
  SyncedQuizVersionConflictError,
  type UseQuizResult,
} from '@/hooks/useQuiz';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import type { useQuizPaperPrint } from '@/hooks/useQuizPaperPrint';
import type { useSyncedQuizGroupsByIds } from '@/hooks/useSyncedQuizGroups';
import {
  listPaperBatchesForQuiz,
  subscribePaperBatchIndex,
} from '@/utils/paperBatchStore';
import { importStackOrder } from '@/utils/paperPrintedVersions';
import { withPaperBoxSizes, withPaperBoxStyles } from '@/utils/paperWritten';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import {
  bankLoadErrorMessage,
  quizHasBankSlots,
  resolveQuizAssignment,
  type ResolvedQuizAssignment,
} from '@/utils/questionBanks';
import { getQuizBehavior } from '@/utils/quizBehavior';

type PaperPrint = ReturnType<typeof useQuizPaperPrint>;

interface UseQuizPaperAssignArgs {
  user: AuthContextType['user'];
  paperUid: string | undefined;
  plcs: Plc[];
  syncedGroups: ReturnType<typeof useSyncedQuizGroupsByIds>['groups'];
  assignments: QuizAssignment[];
  kindTag: { widgetKind: QuizWidgetKind };
  addToast: DashboardContextValue['addToast'];
  loadQuiz: (meta: QuizMetadata) => Promise<QuizData | null>;
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  isDistrictCopy: (quiz: QuizMetadata) => boolean;
  freezeForAssign: (data: QuizData) => Promise<string | undefined>;
  saveQuiz: UseQuizResult['saveQuiz'];
  saveDriveSnapshot: UseQuizResult['saveDriveSnapshot'];
  createAssignment: UseQuizAssignmentsResult['createAssignment'];
  deactivateAssignment: UseQuizAssignmentsResult['deactivateAssignment'];
  paperAssignmentMeta: PaperPrint['paperAssignmentMeta'];
  loadPaperQuizUsed: PaperPrint['loadPaperQuizUsed'];
  warnLibraryFallback: PaperPrint['warnLibraryFallback'];
}

export const useQuizPaperAssign = ({
  user,
  paperUid,
  plcs,
  syncedGroups,
  assignments,
  kindTag,
  addToast,
  loadQuiz,
  loadBankContentsForQuiz,
  isDistrictCopy,
  freezeForAssign,
  saveQuiz,
  saveDriveSnapshot,
  createAssignment,
  deactivateAssignment,
  paperAssignmentMeta,
  loadPaperQuizUsed,
  warnLibraryFallback,
}: UseQuizPaperAssignArgs) => {
  const [paperPrintQuiz, setPaperPrintQuiz] = useState<QuizData | null>(null);
  const [paperPrintMeta, setPaperPrintMeta] = useState<QuizMetadata | null>(
    null
  );
  const [paperPrintResolved, setPaperPrintResolved] =
    useState<ResolvedQuizAssignment | null>(null);
  const [paperPrintClasses, setPaperPrintClasses] =
    useState<AssignClassesValue>(EMPTY_ASSIGN_CLASSES_VALUE);
  const [paperImport, setPaperImport] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
    batches: PaperBatch[];
    assignment: QuizAssignment | null;
  } | null>(null);
  const [paperBatchIndex, setPaperBatchIndex] = useState<
    { id: string; quizId: string }[]
  >([]);
  const createdPaperIdsRef = useRef(new Set<string>());
  const paperAssignPlc = (() => {
    const groupId = paperPrintMeta?.sync?.groupId;
    const plcId = groupId ? syncedGroups.get(groupId)?.plcId : undefined;
    const plc = plcId ? plcs.find((p) => p.id === plcId) : undefined;
    return plc && groupId ? { plc, groupId } : null;
  })();
  useEffect(() => {
    if (!paperUid) return;
    return subscribePaperBatchIndex(paperUid, setPaperBatchIndex, (err) =>
      console.warn('[QuizWidget] paper stacks:', err)
    );
  }, [paperUid]);
  const linkedPaperBatchIds = new Set(
    assignments.flatMap((a) => [
      ...(a.paperBatchId ? [a.paperBatchId] : []),
      ...(a.paperCopyBatchIds ?? []),
    ])
  );
  const looseStackQuizIds = new Set(
    paperBatchIndex
      .filter((b) => !linkedPaperBatchIds.has(b.id))
      .map((b) => b.quizId)
  );

  const createPaperAssignment = async (
    meta: QuizMetadata,
    data: QuizData,
    {
      batchId,
      rosterIds = [],
      periodNames,
      pool,
      resolved,
    }: {
      batchId: string;
      rosterIds?: string[];
      periodNames: string[];
      pool: { plc: Plc; groupId: string } | null;
      resolved?: ResolvedQuizAssignment | null;
    }
  ): Promise<string> => {
    const behavior = getQuizBehavior(meta);
    const plc = pool ? buildPlcLinkage(pool.plc) : undefined;
    const bankSlots = resolved?.sessionSlots.length
      ? resolved.sessionSlots
      : undefined;
    const resolvedDriveFileId =
      resolved && bankSlots
        ? await saveDriveSnapshot({
            ...data,
            questions: resolved.questions,
            stimuli: resolved.stimuli,
            bankSlots: undefined,
            order: undefined,
          })
        : undefined;
    const frozenDriveFileId = resolvedDriveFileId
      ? undefined
      : await freezeForAssign(data);
    const questions =
      resolved && bankSlots ? resolved.questions : data.questions;
    const stimuli = resolved && bankSlots ? resolved.stimuli : data.stimuli;
    const { id } = await createAssignment(
      {
        id: meta.id,
        title: meta.title,
        driveFileId: resolvedDriveFileId ?? meta.driveFileId,
        questions,
        ...(stimuli ? { stimuli } : {}),
      },
      {
        sessionMode: 'student',
        sessionOptions: {
          ...behavior.sessionOptions,
          speedBonusEnabled: false,
          streakBonusEnabled: false,
          tabWarningsEnabled: false,
        },
        attemptLimit: 1,
        ...(periodNames.length > 0
          ? { periodName: periodNames[0], periodNames }
          : {}),
        ...(plc && pool ? { plc } : {}),
        ...(frozenDriveFileId ? { frozenDriveFileId } : {}),
        ...(resolvedDriveFileId ? { resolvedDriveFileId } : {}),
      },
      {
        ...kindTag,
        initialStatus: 'paused',
        paperBatchId: batchId,
        ...(rosterIds.length > 0 ? { rosterIds } : {}),
        ...(bankSlots ? { bankSlots } : {}),
        ...(plc && pool ? { plcPoolSyncGroupId: pool.groupId } : {}),
      }
    );
    createdPaperIdsRef.current.add(id);
    return id;
  };

  const openPrint = async (
    meta: QuizMetadata,
    classes: AssignClassesValue = EMPTY_ASSIGN_CLASSES_VALUE
  ) => {
    const data = await loadQuiz(meta);
    if (!data) return;
    let resolved: ResolvedQuizAssignment | null = null;
    if (quizHasBankSlots(data)) {
      try {
        resolved = resolveQuizAssignment(
          data,
          await loadBankContentsForQuiz(data)
        );
      } catch (err) {
        addToast(bankLoadErrorMessage(err), 'error');
        return;
      }
    }
    setPaperPrintMeta(meta);
    setPaperPrintResolved(resolved);
    setPaperPrintClasses(classes);
    setPaperPrintQuiz(data);
  };

  const openImport = async (
    assignment: QuizAssignment,
    opts?: { copies?: boolean }
  ) => {
    if (!user?.uid) return;
    const meta = paperAssignmentMeta(assignment);
    const loaded = await loadPaperQuizUsed(assignment, meta);
    const data = loaded.quiz;
    if (!data) return;
    const copyIds = assignment.paperCopyBatchIds ?? [];
    const batches = (await listPaperBatchesForQuiz(user.uid, meta.id))
      .filter((b) =>
        opts?.copies
          ? copyIds.includes(b.id) ||
            (!!assignment.hasPaperResponses &&
              !assignment.paperBatchId &&
              !linkedPaperBatchIds.has(b.id))
          : assignment.paperBatchId
            ? b.id === assignment.paperBatchId ||
              (!!assignment.paper && copyIds.includes(b.id))
            : copyIds.length
              ? copyIds.includes(b.id)
              : !linkedPaperBatchIds.has(b.id)
      )
      .sort(
        (a, b) =>
          importStackOrder(a, assignment) - importStackOrder(b, assignment)
      );
    warnLibraryFallback(loaded, batches);
    setPaperImport({ quiz: data, meta, batches, assignment });
  };

  const openLooseStackImport = async (meta: QuizMetadata) => {
    if (!paperUid) return;
    const data = await loadQuiz(meta);
    if (!data) return;
    const batches = (await listPaperBatchesForQuiz(paperUid, meta.id)).filter(
      (b) => !linkedPaperBatchIds.has(b.id)
    );
    setPaperImport({ quiz: data, meta, batches, assignment: null });
  };

  const createFromPrint = async ({
    batchId,
    rosterIds,
    periodNames,
    sharing,
    quiz,
    resolved,
  }: PaperAssignPicks) => {
    if (!paperPrintMeta || !paperPrintQuiz) return;
    await createPaperAssignment(paperPrintMeta, quiz ?? paperPrintQuiz, {
      batchId,
      rosterIds,
      periodNames,
      pool: paperAssignPlc && sharing?.plcMode ? paperAssignPlc : null,
      resolved,
    });
  };

  const createFromLooseStack = (
    { meta, quiz }: { meta: QuizMetadata; quiz: QuizData },
    batchId: string
  ): Promise<string> => {
    const groupId = meta.sync?.groupId;
    const plcId = groupId ? syncedGroups.get(groupId)?.plcId : undefined;
    const plc = plcs.find((p) => p.id === plcId);
    return createPaperAssignment(meta, quiz, {
      batchId,
      periodNames: [],
      pool: plc && groupId ? { plc, groupId } : null,
    });
  };

  const savePrintSetup = async ({
    stimuli: paperSheetStimuli,
    boxSizes,
    boxStyles,
  }: PaperPrintSetup) => {
    if (!paperPrintMeta || !paperPrintQuiz) return undefined;
    const next: QuizData = withPaperBoxStyles(
      withPaperBoxSizes({ ...paperPrintQuiz }, boxSizes),
      boxStyles
    );
    if (paperSheetStimuli.length > 0)
      next.paperSheetStimuli = paperSheetStimuli;
    else delete next.paperSheetStimuli;
    if (isDistrictCopy(paperPrintMeta)) {
      setPaperPrintQuiz(next);
      return next;
    }
    try {
      setPaperPrintMeta(await saveQuiz(next, paperPrintMeta.driveFileId));
    } catch (err) {
      if (!(err instanceof SyncedQuizVersionConflictError)) throw err;
      addToast(
        'Another teacher published an update to this quiz, so your answer-sheet changes were not saved to it. The sheets still print.',
        'warning'
      );
    }
    setPaperPrintQuiz(next);
    return next;
  };

  const onImported = (assignmentId: string) => {
    const row = assignments.find((a) => a.id === assignmentId);
    const isPaper =
      createdPaperIdsRef.current.has(assignmentId) || !!row?.paper;
    if (!isPaper || row?.status === 'inactive') return;
    deactivateAssignment(assignmentId).catch((err: unknown) =>
      addToast(
        err instanceof Error ? err.message : 'Failed to deactivate',
        'error'
      )
    );
  };

  const printAssign: PaperAssignOptions = {
    plcs: paperAssignPlc ? [paperAssignPlc.plc] : [],
    initialSharing: {
      plcMode: !!paperAssignPlc,
      plcId: paperAssignPlc?.plc.id ?? '',
    },
    initialClasses: paperPrintClasses,
    onCreateAssignment: createFromPrint,
  };

  return {
    paperPrintQuiz,
    paperPrintMeta,
    paperPrintResolved,
    closePrint: () => {
      setPaperPrintQuiz(null);
      setPaperPrintResolved(null);
      setPaperPrintMeta(null);
    },
    paperImport,
    setPaperImport,
    printAssign,
    looseStackQuizIds,
    openPrint,
    openImport,
    openLooseStackImport,
    createFromPrint,
    createFromLooseStack,
    savePrintSetup,
    onImported,
  };
};
