// Video Activity grades short answers in Quiz's own grader; each step names the question's place in the video.
import React, { useMemo, useState } from 'react';
import type {
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import {
  formatVideoTime,
  vaGradeForAnswer,
  vaGraderQuiz,
  vaGraderResponses,
} from '@/utils/videoActivityGraderShape';
import {
  clearShortAnswerMark,
  saveShortAnswerMark,
} from '@/utils/videoActivityShortAnswerMark';

export const VaGrader: React.FC<{
  session: Pick<
    VideoActivitySession,
    'id' | 'assignmentName' | 'activityTitle'
  >;
  /** Every question in the activity's order, so steps keep their real numbers. */
  questions: readonly VideoActivityQuestion[];
  responses: readonly VideoActivityResponse[];
  nameFor: (r: VideoActivityResponse) => string;
  teacherUid: string;
  /** Opens on this short-answer question. */
  initialQuestionId?: string;
  onClose: () => void;
}> = ({
  session,
  questions,
  responses,
  nameFor,
  teacherUid,
  initialQuestionId,
  onClose,
}) => {
  const title = session.assignmentName || session.activityTitle;
  const quiz = useMemo(
    () => vaGraderQuiz(session.id, title, questions),
    [session.id, title, questions]
  );
  const graderResponses = useMemo(
    () => vaGraderResponses(responses, questions),
    [responses, questions]
  );
  const byKey = useMemo(
    () => new Map(responses.map((r) => [r._responseKey ?? r.studentUid, r])),
    [responses]
  );
  const names = useMemo(
    () => new Map([...byKey].map(([key, r]) => [key, nameFor(r)])),
    [byKey, nameFor]
  );
  const [initialTarget] = useState(() => {
    if (!initialQuestionId) return undefined;
    const first = graderResponses.find((r) =>
      r.answers.some((a) => a.questionId === initialQuestionId)
    );
    return first?._responseKey
      ? { questionId: initialQuestionId, responseKey: first._responseKey }
      : undefined;
  });
  const shortQuestions = quiz.questions;
  const labels = {
    questionStep: (index: number) => {
      const id = shortQuestions[index - 1]?.id;
      const at = questions.findIndex((q) => q.id === id);
      return at < 0
        ? `Q${index}`
        : `Q${at + 1} · ${formatVideoTime(questions[at].timestamp)}`;
    },
  };

  return (
    <FreeResponseGrader
      quiz={quiz}
      responses={graderResponses}
      displayNameByResponseKey={names}
      teacherUid={teacherUid}
      onSaveGrade={(responseKey, key, grade) =>
        saveShortAnswerMark(
          session.id,
          responseKey,
          key,
          vaGradeForAnswer(grade, byKey.get(responseKey), key)
        )
      }
      onClearGrade={(responseKey, key) =>
        clearShortAnswerMark(session.id, responseKey, key)
      }
      graderMode="question"
      initialTarget={initialTarget}
      title={title}
      labels={labels}
      headerAccent={LIBRARY_HEADER_ACCENTS['video-activity']}
      onClose={onClose}
    />
  );
};
