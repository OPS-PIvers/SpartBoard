import { createContext, useContext, useMemo } from 'react';
import {
  videoAssignmentTitles,
  videoClassLine,
} from '@/utils/gradebook/gradebookModel';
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
  AccessMode,
  PeriodAccess,
  QuizData,
  QuizAssignment,
  QuizMetadata,
  StudentOverride,
  StudentTargetRef,
  WritingAssignmentRecord,
  FlashcardAssignmentKind,
} from '@/types';

export type { AssignmentKind };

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
  dueAt?: number | null;
  dueLocks?: boolean;
  createdAt: number;
  sessionId: string;
  rosterIds?: string[];
  periodNames?: string[];
  classIds?: string[];
  classPeriodByClassId?: Record<string, string>;
  targetStudents?: StudentTargetRef[];
  excludedTargets?: StudentTargetRef[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  removedStudentRefs?: StudentTargetRef[];
  plc?: { id: string; name: string };
  quizId?: string;
  syncGroupId?: string;
  flashcardKind?: FlashcardAssignmentKind;
  periodAccess?: Record<string, PeriodAccess>;
  accessMode?: AccessMode;
  dueAtByClassId?: Record<string, number>;
}

export interface UnifiedAssignmentSources {
  quiz: ReturnType<typeof useQuizAssignments>;
  videoActivity: ReturnType<typeof useVideoActivityAssignments>;
  guidedLearning: ReturnType<typeof useGuidedLearningAssignments>;
  miniApp: ReturnType<typeof useMiniAppAssignments>;
  flashcards: ReturnType<typeof useFlashcardAssignments>;
  writing: ReturnType<typeof useWritingAssignmentSessions>;
  activityWall: ReturnType<typeof useActivityWallAssignments>;
}

export const UnifiedAssignmentsFixture = createContext<{
  sources: UnifiedAssignmentSources;
  quizzes: QuizMetadata[];
  loadQuizData: (driveFileId: string) => Promise<QuizData>;
} | null>(null);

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

export function writingAssignmentRow(
  a: WritingAssignmentRecord,
  rosterNamesById: Map<string, string>
): UnifiedAssignmentRow {
  return {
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
    ...(a.accessMode ? { accessMode: a.accessMode } : {}),
    ...(a.dueAtByClassId ? { dueAtByClassId: a.dueAtByClassId } : {}),
  };
}

export const useUnifiedAssignments = (
  userId: string | undefined,
  rosters: ClassRoster[],
  writingEnabled = true,
  assignedTabOn = false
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
  const liveWall = useActivityWallAssignments(uid);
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

    const videoTitles = videoAssignmentTitles(va.assignments);
    const vaRows: UnifiedAssignmentRow[] = va.assignments.map((a) => ({
      id: a.id,
      kind: 'video-activity',
      title: a.activityTitle,
      className: resolveClassName(
        videoClassLine(a, videoTitles),
        a.rosterIds,
        rosterNamesById
      ),
      status: a.status,
      targetMode: a.targetMode === 'students' ? 'students' : 'class',
      targetSkippedCount: a.targetSkippedCount ?? 0,
      openAt: a.openAt,
      closeAt: a.closeAt,
      ...(a.dueAt != null ? { dueAt: a.dueAt } : {}),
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
      ...(a.dueAt != null ? { dueAt: a.dueAt } : {}),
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
        ...(a.dueAt != null ? { dueAt: a.dueAt } : {}),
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
        ...(a.dueAt != null ? { dueAt: a.dueAt } : {}),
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

    const writingRows = writing.records.map((a) =>
      writingAssignmentRow(a, rosterNamesById)
    );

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
