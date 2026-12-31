import { useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import type {
  ClassRoster,
  PaperBatch,
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizSessionBankSlot,
} from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { PrintedGroupPick } from '@/components/common/library/assignStepper/modificationGroups';
import type { PrintSeat } from '@/components/widgets/QuizWidget/components/monitor/printSeats';
import type { PaperReprintGroup } from '@/components/widgets/QuizWidget/components/PaperGroupReprintModal';
import type { PaperCopyStudent } from '@/components/widgets/QuizWidget/components/PaperPrintModal';
import { db } from '@/config/firebase';
import type { useQuizAutoTranslate } from '@/hooks/useQuizAutoTranslate';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/useQuizSession';
import { previousRosterIdsFor } from '@/utils/assignmentClassEdit';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import {
  getPaperBatch,
  listPaperBatchesForQuiz,
  savePrintedCopyBatch,
} from '@/utils/paperBatchStore';
import { printedGroupTranslations } from '@/utils/paperPrintedTranslations';
import {
  blankCopyPick,
  hasOwnPaperVersion,
  paperCopiesRecord,
  printedGroupForPrint,
  printedGroupQuiz,
  printedGroupRecord,
  printedGroupResolved,
  printedReprintGroups,
  printedStackOrder,
  recordPick,
  STUDENT_COPY_LABEL,
  studentCopyPick,
  unprintedCopyPicks,
  type PrintedTranslation,
} from '@/utils/paperPrintedVersions';
import { quizMissingPrintedQuestions } from '@/utils/paperReprint';
import {
  bankLoadErrorMessage,
  resolvedFromSession,
  type ResolvedQuizAssignment,
} from '@/utils/questionBanks';
import {
  loadPaperQuizWithFallback,
  paperFrozenFileId,
} from '@/utils/quizAssignBankDraw';
import {
  compareLastFirst,
  lastFirst,
} from '@/functions/src/shared/studentName';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

async function sessionBankSlotsOf(
  assignmentId: string
): Promise<QuizSessionBankSlot[]> {
  const snap = await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId));
  const slots: unknown = snap.data()?.bankSlots;
  return Array.isArray(slots) ? (slots as QuizSessionBankSlot[]) : [];
}

interface UseQuizPaperPrintArgs {
  user: AuthContextType['user'];
  quizzes: QuizMetadata[];
  assignments: QuizAssignment[];
  rosters: ClassRoster[];
  addToast: DashboardContextValue['addToast'];
  loadQuiz: (meta: QuizMetadata) => Promise<QuizData | null>;
  loadAnswerKeyQuiz: (
    meta: QuizMetadata,
    assignment: QuizAssignment,
    quiet?: boolean
  ) => Promise<QuizData | null>;
  translationLoader: ReturnType<
    typeof useQuizAutoTranslate
  >['translationLoader'];
}

export const useQuizPaperPrint = ({
  user,
  quizzes,
  assignments,
  rosters,
  addToast,
  loadQuiz,
  loadAnswerKeyQuiz,
  translationLoader,
}: UseQuizPaperPrintArgs) => {
  const [paperGroupReprint, setPaperGroupReprint] = useState<
    PaperReprintGroup[] | null
  >(null);
  const [printedQueue, setPrintedQueue] = useState<{
    assignmentId: string;
    groups: {
      pick: PrintedGroupPick;
      quiz: QuizData;
      resolved?: ResolvedQuizAssignment;
      translation?: PrintedTranslation;
      studentName?: string;
      pickable?: PaperCopyStudent[];
    }[];
    then?: PaperReprintGroup[];
  } | null>(null);
  const [paperReprint, setPaperReprint] = useState<{
    quiz: QuizData;
    batch: PaperBatch;
    writtenOnly: boolean;
  } | null>(null);
  const printTranslationUnavailable = (locales: string[]) => {
    for (const locale of locales)
      addToast(
        `The ${languageDisplayLabel(locale)} version could not load. This copy prints in English.`,
        'warning',
        undefined,
        { replaceKey: `print-tr-${locale}` }
      );
  };
  const reprintGroupsFor = async (
    quiz: QuizData,
    copies: PaperBatch[],
    index: QuizMetadata['translations']
  ) => {
    const ordered = printedStackOrder(copies);
    const translations = await printedGroupTranslations(
      quiz,
      ordered.map((b, i) =>
        recordPick(b.printedGroup ?? { number: i + 1, answerChoices: 'all' })
      ),
      index,
      translationLoader(),
      printTranslationUnavailable
    );
    return printedReprintGroups(quiz, ordered, translations);
  };
  const queuePrintedGroups = async (
    assignmentId: string,
    quiz: QuizData,
    picks: PrintedGroupPick[],
    index: QuizMetadata['translations'],
    then?: PaperReprintGroup[],
    resolved?: ResolvedQuizAssignment | null,
    studentName?: string,
    opts?: { append?: boolean; pickable?: PaperCopyStudent[] }
  ) => {
    const translations = await printedGroupTranslations(
      quiz,
      picks,
      index,
      translationLoader(),
      printTranslationUnavailable
    );
    const groups = picks.map((given, i) => {
      const { questionIds: _subset, ...withoutSubset } = given;
      const { questionIds: _groupSubset, ...groupWithout } = given.group;
      const pick = resolved ? { ...withoutSubset, group: groupWithout } : given;
      return {
        pick,
        quiz: printedGroupQuiz(quiz, pick.group, pick),
        ...(resolved
          ? {
              resolved: printedGroupResolved(
                resolved,
                quiz,
                pick.group,
                pick.hiddenChoices
              ),
            }
          : {}),
        ...(translations[i] ? { translation: translations[i] } : {}),
        ...(studentName && pick.single ? { studentName } : {}),
        ...(opts?.pickable && pick.blank ? { pickable: opts.pickable } : {}),
      };
    });
    if (opts?.append)
      setPrintedQueue((prev) =>
        !prev
          ? { assignmentId, groups }
          : prev.assignmentId === assignmentId
            ? { ...prev, groups: [...prev.groups, ...groups] }
            : prev
      );
    else
      setPrintedQueue({
        assignmentId,
        groups,
        ...(then?.length ? { then } : {}),
      });
  };
  const frozenBankPools = async (
    assignment: QuizAssignment
  ): Promise<ResolvedQuizAssignment | null | false> => {
    if (!assignment.resolvedDriveFileId) return null;
    try {
      const [pool, slots] = await Promise.all([
        loadAnswerKeyQuiz(paperAssignmentMeta(assignment), assignment),
        sessionBankSlotsOf(assignment.id),
      ]);
      if (!pool || slots.length === 0) throw new Error('no bank pools');
      return resolvedFromSession(pool.questions, pool.stimuli ?? [], slots);
    } catch (err) {
      addToast(bankLoadErrorMessage(err), 'error');
      return false;
    }
  };
  const printStudentCopy = async (
    assignment: QuizAssignment,
    seat: PrintSeat
  ) => {
    const meta = paperAssignmentMeta(assignment);
    const data = await loadPaperQuiz(assignment, meta);
    if (!data) return;
    const resolved = await frozenBankPools(assignment);
    if (resolved === false) return;
    const override =
      (seat.refKey
        ? assignment.overridesBySourcedId?.[seat.refKey]
        : undefined) ??
      (seat.studentUid
        ? assignment.overridesByStudentUid?.[seat.studentUid]
        : undefined);
    const student = rosters
      .find((r) => r.id === seat.rosterId)
      ?.students.find((st) => st.id === seat.studentId);
    const name = student ? lastFirst(student) : seat.name;
    await queuePrintedGroups(
      assignment.id,
      data,
      [studentCopyPick(seat, override)],
      meta.translations,
      undefined,
      resolved,
      name
    );
  };
  const rosterIdsOf = async (assignment: QuizAssignment): Promise<string[]> => {
    if (assignment.rosterIds?.length) return assignment.rosterIds;
    if (!user?.uid || !assignment.paperBatchId) return [];
    const stack = await getPaperBatch(user.uid, assignment.paperBatchId).catch(
      () => null
    );
    if (stack?.rosterIds.length) return stack.rosterIds;
    return previousRosterIdsFor(
      { ...assignment, rosterIds: undefined },
      rosters
    );
  };
  const copyStudentsOf = async (assignment: QuizAssignment) => {
    const picked =
      assignment.targetMode === 'students'
        ? new Set((assignment.targetStudents ?? []).map(studentTargetRefKey))
        : null;
    const excluded = new Set(
      (assignment.excludedTargets ?? []).map(studentTargetRefKey)
    );
    return (await rosterIdsOf(assignment)).flatMap((id) => {
      const roster = rosters.find((r) => r.id === id);
      if (!roster) return [];
      return [...roster.students].sort(compareLastFirst).flatMap((student) => {
        const ref = resolveStudentTargetRef(student, roster);
        const key = ref ? studentTargetRefKey(ref) : null;
        if (picked && (!key || !picked.has(key))) return [];
        if (key && excluded.has(key)) return [];
        const override = key
          ? assignment.overridesBySourcedId?.[key]
          : undefined;
        return [{ roster, student, override }];
      });
    });
  };
  const printPaperCopies = async (assignment: QuizAssignment) => {
    const meta = paperAssignmentMeta(assignment);
    const data = await loadPaperQuiz(assignment, meta);
    if (!data) return;
    const resolved = await frozenBankPools(assignment);
    if (resolved === false) return;
    const pickable = (await copyStudentsOf(assignment)).map(
      ({ roster, student, override }) => ({
        rosterId: roster.id,
        studentId: student.id,
        ...(hasOwnPaperVersion(override) ? { modified: true } : {}),
      })
    );
    await queuePrintedGroups(
      assignment.id,
      data,
      [blankCopyPick()],
      meta.translations,
      undefined,
      resolved,
      undefined,
      { pickable }
    );
  };
  const printModifiedCopies = async (
    assignmentId: string,
    students: PaperCopyStudent[]
  ) => {
    const assignment = assignments.find((a) => a.id === assignmentId);
    if (!assignment) return;
    const meta = paperAssignmentMeta(assignment);
    const data = await loadPaperQuiz(assignment, meta);
    if (!data) return;
    const resolved = await frozenBankPools(assignment);
    if (resolved === false) return;
    const all = await copyStudentsOf(assignment);
    for (const s of students) {
      const hit = all.find(
        (x) => x.roster.id === s.rosterId && x.student.id === s.studentId
      );
      if (!hit) continue;
      await queuePrintedGroups(
        assignment.id,
        data,
        [studentCopyPick(s, hit.override)],
        meta.translations,
        undefined,
        resolved,
        lastFirst(hit.student),
        { append: true }
      );
    }
  };
  const printedQueueGroup = (
    entry: NonNullable<typeof printedQueue>['groups'][number]
  ) => {
    const base = printedGroupForPrint(entry.pick, entry.translation);
    return {
      ...base,
      ...(entry.studentName
        ? {
            label: base.label.replace(STUDENT_COPY_LABEL, entry.studentName),
          }
        : {}),
      ...(entry.pick.questionIds
        ? { servedQuestionIds: entry.pick.questionIds }
        : {}),
      ...(entry.pickable ? { pickable: entry.pickable, label: '' } : {}),
    };
  };
  const paperAssignmentMeta = (assignment: QuizAssignment): QuizMetadata =>
    quizzes.find((q) => q.id === assignment.quizId) ?? {
      id: assignment.quizId,
      title: assignment.quizTitle,
      driveFileId: assignment.quizDriveFileId,
      questionCount: 0,
      createdAt: assignment.createdAt,
      updatedAt: assignment.createdAt,
    };
  const loadPaperQuizUsed = (assignment: QuizAssignment, meta: QuizMetadata) =>
    loadPaperQuizWithFallback(
      paperFrozenFileId(assignment),
      () => loadAnswerKeyQuiz(meta, assignment, true),
      () => loadQuiz(meta)
    );
  const loadPaperQuiz = async (
    assignment: QuizAssignment,
    meta: QuizMetadata
  ): Promise<QuizData | null> =>
    (await loadPaperQuizUsed(assignment, meta)).quiz;
  const warnLibraryFallback = (
    loaded: { quiz: QuizData | null; usedLibrary: boolean },
    batches: readonly PaperBatch[]
  ) => {
    if (
      loaded.quiz &&
      loaded.usedLibrary &&
      quizMissingPrintedQuestions(loaded.quiz, batches)
    )
      addToast(
        'Some questions on these sheets are no longer in this quiz.',
        'info'
      );
  };

  const reprintSheets = async (
    assignment: QuizAssignment,
    opts?: { copies?: boolean }
  ) => {
    const paperUid = user?.uid;
    if (!paperUid) return;
    const loaded = await loadPaperQuizUsed(
      assignment,
      paperAssignmentMeta(assignment)
    );
    const data = loaded.quiz;
    if (!data) return;
    const stacks = await listPaperBatchesForQuiz(paperUid, assignment.quizId);
    warnLibraryFallback(
      loaded,
      stacks.filter(
        (b) =>
          b.id === assignment.paperBatchId ||
          (assignment.paperCopyBatchIds ?? []).includes(b.id)
      )
    );
    const copyIds = assignment.paperCopyBatchIds ?? [];
    const copies = stacks.filter(
      (b) => copyIds.includes(b.id) && !b.printedGroup?.blank
    );

    const unprinted = opts?.copies
      ? unprintedCopyPicks(assignment.paperCopyGroups, copies)
      : [];
    const index = paperAssignmentMeta(assignment).translations;
    if (unprinted.length > 0) {
      const resolved = await frozenBankPools(assignment);
      if (resolved === false) return;
      await queuePrintedGroups(
        assignment.id,
        data,
        unprinted,
        index,
        await reprintGroupsFor(data, copies, index),
        resolved
      );
      return;
    }
    if (copyIds.length > 0 && (opts?.copies || !assignment.paperBatchId)) {
      const groups = await reprintGroupsFor(data, copies, index);
      if (groups.length > 0) setPaperGroupReprint(groups);
      else addToast('Could not find these response sheets.', 'error');
      return;
    }
    const batch = stacks.find((b) => b.id === assignment.paperBatchId);
    if (batch)
      setPaperReprint({
        quiz: data,
        batch,
        writtenOnly: !!assignment.writtenOnPaper,
      });
    else addToast('Could not find these response sheets.', 'error');
  };

  const savePrintedBatch = async (batch: PaperBatch) => {
    if (!user?.uid || !printedQueue) return;
    const { pick } = printedQueue.groups[0];
    await savePrintedCopyBatch(user.uid, printedQueue.assignmentId, {
      ...batch,
      ...(pick.questionIds && !batch.versions
        ? {
            versions: [
              {
                label: '',
                servedQuestionIds: pick.questionIds,
                swaps: {},
              },
            ],
          }
        : {}),
      printedGroup: pick.blank
        ? paperCopiesRecord(batch)
        : printedGroupRecord(pick),
    });
  };

  return {
    paperGroupReprint,
    setPaperGroupReprint,
    printedQueue,
    setPrintedQueue,
    paperReprint,
    setPaperReprint,
    queuePrintedGroups,
    printStudentCopy,
    printPaperCopies,
    printModifiedCopies,
    printedQueueGroup,
    paperAssignmentMeta,
    loadPaperQuizUsed,
    warnLibraryFallback,
    reprintSheets,
    savePrintedBatch,
  };
};
