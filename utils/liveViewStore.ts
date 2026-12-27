import {
  deleteField,
  doc,
  updateDoc,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizNudgeNoteId } from '@/types';
import { LIVE_VIEW_STAMP_MS } from '@/utils/quizLiveView';
import { getServerNow } from '@/utils/serverTime';

export const liveViewStore = (sessionCollection: string) => {
  const responseRef = (
    sessionId: string,
    responseKey: string
  ): DocumentReference =>
    doc(db, sessionCollection, sessionId, 'responses', responseKey);
  return {
    responseRef,
    stamp: (
      sessionId: string,
      responseKey: string,
      notify: boolean
    ): Promise<void> =>
      updateDoc(responseRef(sessionId, responseKey), {
        'liveView.until': getServerNow() + LIVE_VIEW_STAMP_MS,
        'liveView.notify': notify,
      }),
    clear: (sessionId: string, responseKey: string): Promise<void> =>
      updateDoc(responseRef(sessionId, responseKey), {
        'liveView.until': deleteField(),
        'liveView.notify': deleteField(),
      }),
    nudge: (
      sessionId: string,
      responseKey: string,
      noteId?: QuizNudgeNoteId
    ): Promise<void> =>
      updateDoc(responseRef(sessionId, responseKey), {
        'liveView.nudge': { at: getServerNow(), ...(noteId ? { noteId } : {}) },
      }),
  };
};
