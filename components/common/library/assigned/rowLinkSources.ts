import {
  flashcardAssignedInput,
  guidedLearningAssignedInput,
  miniAppAssignedInput,
  videoActivityAssignedInput,
  writingAssignedInput,
  writingWantsLiveData,
} from '@/utils/assignedAdapters';
import { quizAssignedInput } from '@/utils/assignedStatus';
import type {
  FlashcardAssignment,
  GuidedLearningAssignment,
  MiniAppAssignment,
  QuizAssignment,
  VideoActivityAssignment,
  WritingAssignmentRecord,
} from '@/types';
import type { RowLinkSource } from './useAssignedRowLink';

export const QUIZ_ROW_LINK: RowLinkSource<QuizAssignment> = {
  kind: 'quiz',
  itemId: (a) => a.quizId,
  toInput: (a, extras) => quizAssignedInput(a, { ...extras, responses: null }),
  ended: (a) => a.status === 'inactive',
  viewOnly: (a) => a.mode === 'view-only',
};

export const VIDEO_ACTIVITY_ROW_LINK: RowLinkSource<VideoActivityAssignment> = {
  kind: 'video-activity',
  itemId: (a) => a.activityId,
  toInput: videoActivityAssignedInput,
  ended: (a) => a.status === 'inactive',
  viewOnly: (a) => a.mode === 'view-only',
};

export const MINI_APP_ROW_LINK: RowLinkSource<MiniAppAssignment> = {
  kind: 'miniApp',
  itemId: (a) => a.appId,
  toInput: miniAppAssignedInput,
  ended: (a) => a.status === 'inactive',
  viewOnly: (a) => a.mode === 'view-only',
};

export const GUIDED_LEARNING_ROW_LINK: RowLinkSource<GuidedLearningAssignment> =
  {
    kind: 'guided-learning',
    itemId: (a) => a.setId,
    toInput: guidedLearningAssignedInput,
    ended: (a) => a.status === 'archived',
    viewOnly: (a) => a.assignmentMode === 'view-only',
  };

export const FLASHCARD_ROW_LINK: RowLinkSource<FlashcardAssignment> = {
  kind: 'flashcards',
  itemId: (a) => a.setId,
  toInput: flashcardAssignedInput,
  ended: (a) => a.status !== 'active',
};

export const WRITING_ROW_LINK: RowLinkSource<WritingAssignmentRecord> = {
  kind: 'writing',
  itemId: (a) => a.itemId,
  toInput: (a, extras) => ({
    ...(writingWantsLiveData(a)
      ? writingAssignedInput(a, null, extras)
      : writingAssignedInput(
          a,
          { grading: { mode: 'ungraded' } },
          { ...extras, responses: [], needsGrading: 0, countsKnown: false }
        )),
    publishesScores: false,
  }),
  ended: (a) => a.status === 'ended',
};
