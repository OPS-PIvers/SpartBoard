import { useMemo } from 'react';
import type { StudentTargetRef } from '@/types';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import type {
  AssignmentClassCollections,
  AssignmentLifecycle,
  AssignmentRun,
} from '@/hooks/useAssignmentClassActions';
import {
  VIDEO_ACTIVITY_RUN_COLLECTIONS,
  videoActivityLifecycle,
} from '@/components/widgets/VideoActivityWidget/videoActivityLifecycle';
import {
  MINI_APP_CLASS_COLLECTIONS,
  miniAppLifecycle,
} from '@/components/widgets/MiniApp/utils/miniAppClassLifecycle';
import {
  GL_CLASS_COLLECTIONS,
  guidedLearningLifecycle,
} from '@/components/widgets/GuidedLearning/utils/glClassLifecycle';
import {
  FLASHCARD_CLASS_COLLECTIONS,
  flashcardLifecycle,
} from '@/components/widgets/Flashcards/utils/flashcardClassLifecycle';
import {
  WRITING_CLASS_COLLECTIONS,
  writingLifecycle,
} from '@/components/widgets/Writing/utils/writingClassLifecycle';
import type { AssignedExtras, AssignedInput } from '@/utils/assignedStatus';
import {
  WALL_CLASS_COLLECTIONS,
  activityWallLifecycle,
} from '@/utils/activityWallAssign';
import {
  activityWallAssignedInput,
  flashcardAssignedInput,
  guidedLearningAssignedInput,
  miniAppAssignedInput,
  videoActivityAssignedInput,
  writingAssignedInput,
} from '@/utils/assignedAdapters';
import type {
  AssignmentKind,
  UnifiedAssignmentSources,
} from './useUnifiedAssignments';

export type OtherKind = Exclude<AssignmentKind, 'quiz'>;

/** A non-quiz assignment doc as the hub reads it. */
export type OtherRun = AssignmentRun & {
  scoreVisibility?: string | null;
  sessionId?: string;
  rosterIds?: string[];
  resultsVersion?: number;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  excludedTargets?: StudentTargetRef[];
  classIds?: string[];
  /** Video Activity: 'teacher' is a teacher-paced run, which has no make-up. */
  sessionMode?: string;
  /** Video Activity and Mini Apps: 'view-only' takes no answers. */
  mode?: string;
  /** Guided Learning: 'view-only' takes no answers. */
  assignmentMode?: string;
};

/** Matches the Assigned tabs: per-class, not view-only, and not a teacher-paced video. */
export function otherCanMakeUp(kind: OtherKind, run: OtherRun): boolean {
  if (Object.keys(run.periodAccess ?? {}).length === 0) return false;
  if (run.mode === 'view-only' || run.assignmentMode === 'view-only')
    return false;
  return !(kind === 'video-activity' && run.sessionMode === 'teacher');
}

export interface OtherRunEntry {
  kind: OtherKind;
  title: string;
  run: OtherRun;
  adapt: (extras: AssignedExtras) => AssignedInput;
}

export interface KindActions {
  collections: AssignmentClassCollections;
  lifecycle: AssignmentLifecycle;
}

/** Every non-quiz assignment with its status adapter. */
export function useOtherRuns(
  sources: UnifiedAssignmentSources
): OtherRunEntry[] {
  return useMemo(() => {
    const out: OtherRunEntry[] = [];
    for (const a of sources.videoActivity.assignments)
      out.push({
        kind: 'video-activity',
        title: a.activityTitle,
        run: a,
        adapt: (x) => videoActivityAssignedInput(a, x),
      });
    for (const a of sources.guidedLearning.assignments)
      out.push({
        kind: 'guided-learning',
        title: a.setTitle,
        run: a,
        adapt: (x) => guidedLearningAssignedInput(a, x),
      });
    for (const a of sources.miniApp.assignments)
      out.push({
        kind: 'mini-app',
        title: a.assignmentName?.trim() ? a.assignmentName : a.appTitle,
        run: a,
        adapt: (x) => miniAppAssignedInput(a, x),
      });
    for (const a of sources.flashcards.assignments)
      out.push({
        kind: 'flashcards',
        title: a.setTitle,
        run: a,
        adapt: (x) => flashcardAssignedInput(a, x),
      });
    for (const a of sources.writing.records)
      out.push({
        kind: 'writing',
        title: a.title,
        run: a,
        // Grading lives on the session, which the hub doesn't load, so a closed row stays Active.
        adapt: (x) => writingAssignedInput(a, null, x),
      });
    for (const a of sources.activityWall.assignments)
      out.push({
        kind: 'activity-wall',
        title: a.title,
        run: a,
        adapt: (x) => activityWallAssignedInput(a, x),
      });
    return out;
  }, [
    sources.activityWall.assignments,
    sources.videoActivity.assignments,
    sources.guidedLearning.assignments,
    sources.miniApp.assignments,
    sources.flashcards.assignments,
    sources.writing.records,
  ]);
}

/** Each non-quiz kind's class writes; a kind is missing until the teacher is signed in. */
export function useKindActions(
  sources: UnifiedAssignmentSources,
  uid: string | undefined
): Partial<Record<OtherKind, KindActions>> {
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const va = sources.videoActivity;
  const vaLifecycle = useMemo(
    () =>
      videoActivityLifecycle(
        va,
        uid ? { uid, setAssignmentTargets } : undefined
      ),
    // The hook's writes are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      va.pauseAssignment,
      va.resumeAssignment,
      va.deactivateAssignment,
      va.reactivateAssignment,
      uid,
      setAssignmentTargets,
    ]
  );
  const { endAssignment, reactivateAssignment } = sources.miniApp;
  const { archiveAssignment } = sources.guidedLearning;
  const fc = sources.flashcards;
  const { endAssignment: endWall, reopenAssignment: reopenWall } =
    sources.activityWall;
  return useMemo(
    () => ({
      'video-activity': {
        collections: VIDEO_ACTIVITY_RUN_COLLECTIONS,
        lifecycle: vaLifecycle,
      },
      ...(uid
        ? {
            'mini-app': {
              collections: MINI_APP_CLASS_COLLECTIONS,
              lifecycle: miniAppLifecycle(uid, {
                endAssignment,
                reactivateAssignment,
                setAssignmentTargets,
              }),
            },
            'guided-learning': {
              collections: GL_CLASS_COLLECTIONS,
              lifecycle: guidedLearningLifecycle(uid, {
                archiveAssignment,
                setAssignmentTargets,
              }),
            },
            flashcards: {
              collections: FLASHCARD_CLASS_COLLECTIONS,
              lifecycle: flashcardLifecycle(uid, {
                endAssignment: fc.endAssignment,
                reopenAssignment: fc.reopenAssignment,
                setAssignmentTargets,
              }),
            },
            writing: {
              collections: WRITING_CLASS_COLLECTIONS,
              lifecycle: writingLifecycle(uid, {
                setAssignmentTargets,
              }),
            },
            'activity-wall': {
              collections: WALL_CLASS_COLLECTIONS,
              lifecycle: activityWallLifecycle({
                endAssignment: endWall,
                reopenAssignment: reopenWall,
              }),
            },
          }
        : {}),
    }),
    [
      uid,
      vaLifecycle,
      endAssignment,
      reactivateAssignment,
      archiveAssignment,
      fc.endAssignment,
      fc.reopenAssignment,
      endWall,
      reopenWall,
      setAssignmentTargets,
    ]
  );
}

/** The Quiz class writes from the hub's sources. */
export function useQuizLifecycle(sources: UnifiedAssignmentSources) {
  const q = sources.quiz;
  return useMemo(
    () => ({
      pauseAssignment: q.pauseAssignment,
      resumeAssignment: q.resumeAssignment,
      deactivateAssignment: q.deactivateAssignment,
      reopenAssignment: q.reopenAssignment,
    }),
    [
      q.pauseAssignment,
      q.resumeAssignment,
      q.deactivateAssignment,
      q.reopenAssignment,
    ]
  );
}
