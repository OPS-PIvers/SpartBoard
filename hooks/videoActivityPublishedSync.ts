import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  QuizScoreVisibility,
  VideoActivityQuestion,
  VideoActivityResponse,
} from '@/types';
import {
  VA_SESSIONS_COLLECTION,
  vaClassPublishPatcher,
} from '@/utils/studentResultsPublish';
import type { PublishedScoreSource } from '@/hooks/quizAssignments/publishedScoreSync';

/** A published Video Activity as a sync source; its patcher is null once scores are unpublished. */
export const videoActivityPublishedSource = (
  userId: string,
  assignmentId: string,
  questions: VideoActivityQuestion[]
): PublishedScoreSource<VideoActivityResponse> => ({
  sessionsCollection: VA_SESSIONS_COLLECTION,
  syncs: (data) => typeof data.completedAt === 'number',
  patcher: async () => {
    const [assignment, session] = await Promise.all([
      getDoc(
        doc(db, 'users', userId, 'video_activity_assignments', assignmentId)
      ),
      getDoc(doc(db, VA_SESSIONS_COLLECTION, assignmentId)),
    ]);
    const visibility = assignment.data()?.scoreVisibility as
      QuizScoreVisibility | undefined;
    if (!visibility || visibility === 'none') return null;
    return {
      visibility,
      patch: vaClassPublishPatcher(
        session.data(),
        questions,
        visibility,
        Date.now
      ),
    };
  },
});
