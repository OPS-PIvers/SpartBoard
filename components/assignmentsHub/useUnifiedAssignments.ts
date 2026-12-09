// useUnifiedAssignments — normalizes the seven per-teacher assignment collections into one flat, sortable list for the Assignments hub (spec §5 D1). Read-only.

import { createContext, useContext, useMemo } from 'react';
import {
  useQuizAssignments,
  type UseQuizAssignmentsResult,
} from '@/hooks/useQuizAssignments';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { useFlashcardAssignments } from '@/hooks/useFlashcardAssignments';
import { useWritingAssignmentSessions } from '@/hooks/useWritingAssignmentSessions';
import { useActivityWallAssignments } from '@/hooks/useActivityWallAssignments';
import type {
  AssignmentKind,
  ClassRoster,
  PeriodAccess,
  QuizData,
  QuizAssignment,
  QuizMetadata,
  StudentOverride,
  StudentTargetRef,
} from '@/types';

export type { AssignmentKind };

/** Lifecycle status for the hub's status filter chip; 'paused' only applies to quiz/video-activity kinds. */
export type UnifiedAssignmentStatus = 'active' | 'paused' | 'inactive';

export interface UnifiedAssignmentRow {
  id: string;
  kind: AssignmentKind;
  title: string;
  className: string;
  status: UnifiedAssignmentStatus;
  targetMode: 'class' | 'students';
  targetSkippedCount: number;
  openAt?: number | null;
  closeAt?: number | null;
  /** Quiz and Writing rows: the shared due date. */
  dueAt?: number | null;
  /** Quiz and Writing rows: a Manual due date that locks each class row. */
  dueLocks?: boolean;
  createdAt: number;
  /** Paired session doc id — always `id` (1:1 shared UUID, spec §1). D2 name/status resolution. */
  sessionId: string;
  /** Raw targeting fields, passed through for D2's `resolveAssignmentTargets` + pseudonym lookups. */
  rosterIds?: string[];
  periodNames?: string[];
  /** Class ids mirrored from the session doc (e.g. `schoology:<contextId>`), when present. */
  classIds?: string[];
  /** Display titles for `classIds` (Schoology section titles), when present. */
  classPeriodByClassId?: Record<string, string>;
  targetStudents?: StudentTargetRef[];
  /** Students skipped at assign time, so re-opening the editor shows the skip. */
  excludedTargets?: StudentTargetRef[];
  /** Teacher's own per-student overrides, keyed by `studentTargetRefKey` (D2 "modified" marker). */
  overridesBySourcedId?: Record<string, StudentOverride>;
  /** Individually-targeted refs removed via the hub (M17 §5 D3) — kept so a
   *  removed-but-submitted student's row still renders, marked "removed". */
  removedStudentRefs?: StudentTargetRef[];
  /** Quiz rows only: PLC whose assessments pool this assignment's results. */
  plc?: { id: string; name: string };
  /** Quiz rows only: source quiz id (D12 pool matching). */
  quizId?: string;
  /** Quiz rows only: the assignment's synced group id, when synced. */
  syncGroupId?: string;
  /** Flashcards rows only: Check (collects a submission) or Study. */
  flashcardKind?: 'check' | 'study';
  /** Per-period gate mirrored from the assignment, for "2 of 4 periods live". */
  periodAccess?: Record<string, PeriodAccess>;
}

/** The raw docs and whole-run writes behind the rows, for the hub's Assigned list (D18). */
export interface UnifiedAssignmentSources {
  quiz: ReturnType<typeof useQuizAssignments>;
  videoActivity: ReturnType<typeof useVideoActivityAssignments>;
  guidedLearning: ReturnType<typeof useGuidedLearningAssignments>;
  miniApp: ReturnType<typeof useMiniAppAssignments>;
  flashcards: ReturnType<typeof useFlashcardAssignments>;
  writing: ReturnType<typeof useWritingAssignmentSessions>;
  activityWall: ReturnType<typeof useActivityWallAssignments>;
}

/** Dev harness only: fixture docs in place of the teacher's listeners. */
export const UnifiedAssignmentsFixture = createContext<{
  sources: UnifiedAssignmentSources;
  quizzes: QuizMetadata[];
  loadQuizData: (driveFileId: string) => Promise<QuizData>;
} | null>(null);

/** Retroactive PLC results actions, forwarded from `useQuizAssignments`. */
export interface QuizPlcActions {
  share: UseQuizAssignmentsResult['shareAssignmentWithPlc'];
  stopSharing: UseQuizAssignmentsResult['stopSharingAssignmentWithPlc'];
}

function resolveClassName(
  className: string | undefined,
  rosterIds: string[] | undefined,
  rosterNamesById: Map<string, string>
): string {
  if (className && className.trim()) return className;
  if (rosterIds && rosterIds.length > 0) {
    const names = rosterIds
      .map((id) => rosterNamesById.get(id))
      .filter((n): n is string => !!n);
    if (names.length > 0) return names.join(', ');
  }
  return '—';
}

/** A quiz assignment as a hub row, which the targeting edit path saves from. */
export function quizAssignmentRow(
  a: QuizAssignment,
  rosterNamesById: Map<string, string>
): UnifiedAssignmentRow {
  return {
    id: a.id,
    kind: 'quiz',
    title: a.quizTitle,
    className: resolveClassName(a.className, a.rosterIds, rosterNamesById),
    status: a.status,
    targetMode: a.targetMode === 'students' ? 'students' : 'class',
    targetSkippedCount: a.targetSkippedCount ?? 0,
    openAt: a.openAt,
    closeAt: a.closeAt,
    dueAt: a.dueAt,
    ...(a.dueLocks ? { dueLocks: true } : {}),
    createdAt: a.createdAt,
    sessionId: a.id,
    rosterIds: a.rosterIds,
    periodNames: a.periodNames,
    classIds: a.classIds,
    classPeriodByClassId: a.classPeriodByClassId,
    targetStudents: a.targetStudents,
    excludedTargets: a.excludedTargets,
    overridesBySourcedId: a.overridesBySourcedId,
    removedStudentRefs: a.removedStudentRefs,
    ...(a.plc ? { plc: { id: a.plc.id, name: a.plc.name } } : {}),
    ...(a.periodAccess ? { periodAccess: a.periodAccess } : {}),
    quizId: a.quizId,
    syncGroupId: a.sync?.groupId,
  };
}

export const useUnifiedAssignments = (
  userId: string | undefined,
  rosters: ClassRoster[],
  writingEnabled = true,
  assignedTabOn = false,
  wallAssignOn = true
): {
  rows: UnifiedAssignmentRow[];
  loading: boolean;
  quizPlcActions: QuizPlcActions;
  sources: UnifiedAssignmentSources;
} => {
  const fixture = useContext(UnifiedAssignmentsFixture)?.sources;
  const uid = fixture ? undefined : userId;
  const liveQuiz = useQuizAssignments(uid);
  const liveVa = useVideoActivityAssignments(uid);
  const liveGl = useGuidedLearningAssignments(uid, assignedTabOn);
  const liveMiniApp = useMiniAppAssignments(uid);
  const liveFlashcards = useFlashcardAssignments(uid);
  const liveWriting = useWritingAssignmentSessions(
    writingEnabled ? uid : undefined
  );
  const liveWall = useActivityWallAssignments(wallAssignOn ? uid : undefined);
  const quiz = fixture?.quiz ?? liveQuiz;
  const va = fixture?.videoActivity ?? liveVa;
  const gl = fixture?.guidedLearning ?? liveGl;
  const miniApp = fixture?.miniApp ?? liveMiniApp;
  const flashcards = fixture?.flashcards ?? liveFlashcards;
  const writing = fixture?.writing ?? liveWriting;
  const activityWall = fixture?.activityWall ?? liveWall;

  const rosterNamesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const roster of rosters) map.set(roster.id, roster.name);
    return map;
  }, [rosters]);

  const rows = useMemo<UnifiedAssignmentRow[]>(() => {
    const quizRows = quiz.assignments.map((a) =>
      quizAssignmentRow(a, rosterNamesById)
    );

    const vaRows: UnifiedAssignmentRow[] = va.assignments.map((a) => ({
      id: a.id,
      kind: 'video-activity',
      title: a.activityTitle,
      className: resolveClassName(a.className, a.rosterIds, rosterNamesById),
      status: a.status,
      targetMode: a.targetMode === 'students' ? 'students' : 'class',
      targetSkippedCount: a.targetSkippedCount ?? 0,
      openAt: a.openAt,
      closeAt: a.closeAt,
      createdAt: a.createdAt,
      sessionId: a.id,
      rosterIds: a.rosterIds,
      periodNames: a.periodNames,
      classIds: a.classIds,
      classPeriodByClassId: a.classPeriodByClassId,
      targetStudents: a.targetStudents,
      excludedTargets: a.excludedTargets,
      overridesBySourcedId: a.overridesBySourcedId,
      removedStudentRefs: a.removedStudentRefs,
      ...(a.periodAccess ? { periodAccess: a.periodAccess } : {}),
    }));

    const glRows: UnifiedAssignmentRow[] = gl.assignments.map((a) => ({
      id: a.id,
      kind: 'guided-learning',
      title: a.setTitle,
      className: resolveClassName(undefined, a.rosterIds, rosterNamesById),
      status: a.status === 'archived' ? 'inactive' : 'active',
      targetMode: a.targetMode === 'students' ? 'students' : 'class',
      targetSkippedCount: a.targetSkippedCount ?? 0,
      openAt: a.openAt,
      closeAt: a.closeAt,
      createdAt: a.createdAt,
      sessionId: a.sessionId,
      rosterIds: a.rosterIds,
      targetStudents: a.targetStudents,
      excludedTargets: a.excludedTargets,
      overridesBySourcedId: a.overridesBySourcedId,
      removedStudentRefs: a.removedStudentRefs,
      ...(a.periodAccess ? { periodAccess: a.periodAccess } : {}),
    }));

    const miniAppRows: UnifiedAssignmentRow[] = miniApp.assignments.map(
      (a) => ({
        id: a.id,
        kind: 'mini-app',
        title: a.assignmentName?.trim() ? a.assignmentName : a.appTitle,
        className: resolveClassName(undefined, a.rosterIds, rosterNamesById),
        status: a.status === 'inactive' ? 'inactive' : 'active',
        targetMode: a.targetMode === 'students' ? 'students' : 'class',
        targetSkippedCount: a.targetSkippedCount ?? 0,
        openAt: a.openAt,
        closeAt: a.closeAt,
        createdAt: a.createdAt,
        sessionId: a.sessionId,
        rosterIds: a.rosterIds,
        targetStudents: a.targetStudents,
        excludedTargets: a.excludedTargets,
        overridesBySourcedId: a.overridesBySourcedId,
        removedStudentRefs: a.removedStudentRefs,
        ...(a.periodAccess ? { periodAccess: a.periodAccess } : {}),
      })
    );

    const flashcardRows: UnifiedAssignmentRow[] = flashcards.assignments.map(
      (a) => ({
        id: a.id,
        kind: 'flashcards',
        title: a.setTitle,
        className:
          (a.rosterIds ?? []).some((id) => rosterNamesById.has(id)) ||
          !a.periodNames?.length
            ? resolveClassName(undefined, a.rosterIds, rosterNamesById)
            : a.periodNames.join(', '),
        status: a.status === 'ended' ? 'inactive' : 'active',
        targetMode: a.targetMode === 'students' ? 'students' : 'class',
        targetSkippedCount: a.targetSkippedCount ?? 0,
        openAt: a.openAt,
        closeAt: a.closeAt,
        createdAt: a.createdAt,
        sessionId: a.sessionId,
        rosterIds: a.rosterIds,
        periodNames: a.periodNames,
        classIds: a.classIds,
        targetStudents: a.targetStudents,
        excludedTargets: a.excludedTargets,
        overridesBySourcedId: a.overridesBySourcedId,
        removedStudentRefs: a.removedStudentRefs,
        flashcardKind: a.kind,
        ...(a.periodAccess ? { periodAccess: a.periodAccess } : {}),
      })
    );

    const writingRows: UnifiedAssignmentRow[] = writing.records.map((a) => ({
      id: a.id,
      kind: 'writing',
      title: a.title,
      className:
        (a.rosterIds ?? []).some((id) => rosterNamesById.has(id)) ||
        !a.periodNames?.length
          ? resolveClassName(undefined, a.rosterIds, rosterNamesById)
          : a.periodNames.join(', '),
      status: a.status === 'ended' ? 'inactive' : 'active',
      targetMode: a.targetMode === 'students' ? 'students' : 'class',
      targetSkippedCount: a.targetSkippedCount ?? 0,
      openAt: a.openAt,
      closeAt: a.closeAt,
      dueAt: a.dueAt,
      ...(a.dueLocks ? { dueLocks: true } : {}),
      createdAt: a.createdAt,
      sessionId: a.sessionId,
      rosterIds: a.rosterIds,
      periodNames: a.periodNames,
      classIds: a.classIds,
      targetStudents: a.targetStudents,
      excludedTargets: a.excludedTargets,
      overridesBySourcedId: a.overridesBySourcedId,
      removedStudentRefs: a.removedStudentRefs,
      ...(a.periodAccess ? { periodAccess: a.periodAccess } : {}),
    }));

    const wallRows: UnifiedAssignmentRow[] = activityWall.assignments.map(
      (a) => ({
        id: a.id,
        kind: 'activity-wall',
        title: a.title,
        className: resolveClassName(a.className, a.rosterIds, rosterNamesById),
        status: a.status === 'inactive' ? 'inactive' : 'active',
        targetMode: 'class',
        targetSkippedCount: 0,
        createdAt: a.createdAt,
        sessionId: a.sessionId,
        rosterIds: a.rosterIds,
        periodNames: a.periodNames,
        classIds: a.classIds,
      })
    );

    return [
      ...quizRows,
      ...vaRows,
      ...glRows,
      ...miniAppRows,
      ...flashcardRows,
      ...writingRows,
      ...wallRows,
    ].sort((a, b) => b.createdAt - a.createdAt);
  }, [
    quiz.assignments,
    va.assignments,
    gl.assignments,
    miniApp.assignments,
    flashcards.assignments,
    writing.records,
    activityWall.assignments,
    rosterNamesById,
  ]);

  return {
    rows,
    loading:
      quiz.loading ||
      va.loading ||
      gl.loading ||
      miniApp.loading ||
      flashcards.loading ||
      writing.loading ||
      activityWall.loading,
    quizPlcActions: {
      share: quiz.shareAssignmentWithPlc,
      stopSharing: quiz.stopSharingAssignmentWithPlc,
    },
    sources: {
      quiz,
      videoActivity: va,
      guidedLearning: gl,
      miniApp,
      flashcards,
      writing,
      activityWall,
    },
  };
};
