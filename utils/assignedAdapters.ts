import type {
  ActivityWallAssignment,
  FlashcardAssignment,
  FlashcardProgress,
  GuidedLearningAssignment,
  GuidedLearningResponse,
  MiniAppAssignment,
  MiniAppBestAttempt,
  VideoActivityAssignment,
  VideoActivityResponse,
  WritingAssignmentRecord,
  WritingAssignmentSession,
  WritingResponse,
} from '@/types';
import {
  buildAssignedInput,
  scoresShown,
  type AssignedExtras,
  type AssignedInput,
  type AssignedResponse,
} from '@/utils/assignedStatus';

const pctOf = (score?: number | null, max?: number | null) =>
  typeof score === 'number' && typeof max === 'number' && max > 0
    ? Math.round((score / max) * 100)
    : null;

interface Marks {
  closedAt?: number | null;
  doneAt?: number | null;
}

export const videoActivityAssignedResponse = (
  r: Pick<
    VideoActivityResponse,
    'classId' | 'classPeriod' | 'completedAt' | 'staffEmail'
  > &
    Partial<Pick<VideoActivityResponse, 'studentUid'>>
): AssignedResponse => ({
  uid: r.studentUid,
  submittedAt: r.completedAt,
  classId: r.classId,
  classPeriod: r.classPeriod,
  started: true,
  submitted: r.completedAt != null,
  ...(r.staffEmail ? { staff: true } : {}),
});

export function videoActivityAssignedInput(
  a: VideoActivityAssignment & Marks,
  extras: AssignedExtras
): AssignedInput {
  const viewOnly = a.mode === 'view-only';
  return buildAssignedInput(
    a,
    {
      kind: 'video-activity',
      title: a.activityTitle,
      viewOnly,
      publishesScores: !viewOnly,
      scoresPublished: scoresShown(a.scoreVisibility),
    },
    extras
  );
}

export const guidedLearningAssignedResponse = (
  r: Pick<GuidedLearningResponse, 'classId' | 'classPeriod' | 'completedAt'> &
    Partial<Pick<GuidedLearningResponse, 'studentAnonymousId'>>
): AssignedResponse => ({
  uid: r.studentAnonymousId,
  submittedAt: r.completedAt,
  classId: r.classId,
  classPeriod: r.classPeriod,
  started: true,
  submitted: r.completedAt != null,
});

export function guidedLearningAssignedInput(
  a: GuidedLearningAssignment & Marks,
  extras: AssignedExtras
): AssignedInput {
  const viewOnly = a.assignmentMode === 'view-only';
  return buildAssignedInput(
    a,
    {
      kind: 'guided-learning',
      title: a.setTitle,
      viewOnly,
      publishesScores: !viewOnly,
      scoresPublished: scoresShown(a.scoreVisibility),
    },
    extras
  );
}

export const miniAppAssignedResponse = (
  classId?: string,
  classPeriod?: string,
  best?: Pick<MiniAppBestAttempt, 'score' | 'maxScore'> | null,
  staffEmail?: string
): AssignedResponse => ({
  classId,
  classPeriod,
  started: true,
  submitted: true,
  scorePct: pctOf(best?.score, best?.maxScore),
  ...(staffEmail ? { staff: true } : {}),
});

export function miniAppAssignedInput(
  a: MiniAppAssignment & Marks,
  extras: AssignedExtras
): AssignedInput {
  const viewOnly = a.mode === 'view-only';
  return buildAssignedInput(
    a,
    {
      kind: 'mini-app',
      title: a.assignmentName?.trim() ? a.assignmentName : a.appTitle,
      viewOnly,
      publishesScores: !viewOnly && a.resultsVersion === 2,
      scoresPublished: scoresShown(a.scoreVisibility),
    },
    extras
  );
}

export const flashcardAssignedResponse = (
  r: Pick<FlashcardProgress, 'classId' | 'submittedAt' | 'score' | 'total'>,
  uid?: string
): AssignedResponse => ({
  uid,
  submittedAt: r.submittedAt,
  classId: r.classId,
  started: true,
  submitted: r.submittedAt != null,
  scorePct: pctOf(r.score, r.total),
});

export function flashcardAssignedInput(
  a: FlashcardAssignment & Marks,
  extras: AssignedExtras
): AssignedInput {
  return buildAssignedInput(
    a,
    {
      kind: 'flashcards',
      title: a.setTitle,
      viewOnly: false,
      publishesScores: a.kind === 'check',
      scoresPublished: scoresShown(a.scoreVisibility),
    },
    extras
  );
}

export const writingAssignedResponse = (
  r: Pick<WritingResponse, 'classId' | 'status'> &
    Partial<Pick<WritingResponse, 'studentUid' | 'turnedInAt'>>
): AssignedResponse => ({
  ...(r.status === 'turned-in'
    ? { uid: r.studentUid, submittedAt: r.turnedInAt ?? null }
    : {}),
  classId: r.classId,
  started: true,
  submitted: r.status === 'turned-in' || r.status === 'returned',
});

export const writingWantsLiveData = (r: WritingAssignmentRecord & Marks) =>
  !(r.status === 'ended' && r.doneAt != null) &&
  (r.status !== 'ended' ||
    r.closedAt != null ||
    Object.values(r.periodAccess ?? {}).some((p) => p.closedAt != null));

export function writingAssignedInput(
  record: WritingAssignmentRecord & Marks,
  session: Pick<
    WritingAssignmentSession,
    'grading' | 'scorePublishedAt'
  > | null,
  extras: AssignedExtras
): AssignedInput {
  const ungraded = session?.grading.mode === 'ungraded';
  return buildAssignedInput(
    record,
    {
      kind: 'writing',
      title: record.title,
      viewOnly: false,
      publishesScores: !ungraded,
      scoresPublished: session?.scorePublishedAt != null,
    },
    session ? extras : { ...extras, needsGrading: null }
  );
}

export const activityWallAssignedResponse = (): AssignedResponse => ({
  started: true,
  submitted: true,
});

export function activityWallAssignedInput(
  a: ActivityWallAssignment,
  extras: AssignedExtras
): AssignedInput {
  return buildAssignedInput(
    a,
    {
      kind: 'activity-wall',
      title: a.title,
      viewOnly: false,
      publishesScores: false,
      scoresPublished: false,
    },
    extras
  );
}
