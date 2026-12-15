// Video Activity short answers in Quiz's shapes, so VA grades in Quiz's own grader.
import type {
  QuizData,
  QuizResponse,
  VideoActivityQuestion,
  VideoActivityResponse,
  WrittenAnswerGrade,
} from '@/types';
import { escapeHtml } from '@/utils/printHtmlDocument';
import { currentShortAnswerGrading } from '@/utils/videoActivityGrading';
import { isVaResponseCompleted } from '@/utils/videoActivityState';

/** "1:05" for a question's place in the video. */
export const formatVideoTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Each short-answer question as a written question, in the activity's order. */
export function vaGraderQuiz(
  sessionId: string,
  title: string,
  questions: readonly VideoActivityQuestion[]
): QuizData {
  return {
    id: sessionId,
    title,
    questions: questions
      .filter((q) => q.type === 'SA')
      .map((q) => ({
        id: q.id,
        timeLimit: 0,
        text: q.text,
        type: 'free-response' as const,
        correctAnswer: '',
        incorrectAnswers: [],
        points: q.points ?? 1,
        ...(q.rubricSnapshot ? { rubricSnapshot: q.rubricSnapshot } : {}),
      })),
    createdAt: 0,
    updatedAt: 0,
  };
}

/** Finished responses with a written short answer; marks left from an earlier attempt's answer are dropped. */
export function vaGraderResponses(
  responses: readonly VideoActivityResponse[],
  questions: readonly VideoActivityQuestion[]
): QuizResponse[] {
  const shortIds = new Set(
    questions.filter((q) => q.type === 'SA').map((q) => q.id)
  );
  return responses.flatMap((r) => {
    if (!isVaResponseCompleted(r)) return [];
    const answers = (r.answers ?? []).filter(
      (a) => shortIds.has(a.questionId) && a.answer.trim().length > 0
    );
    if (answers.length === 0) return [];
    const grading: Record<string, WrittenAnswerGrade> = {};
    for (const [id, grade] of Object.entries(
      currentShortAnswerGrading(r) ?? {}
    ))
      if (shortIds.has(id)) grading[id] = grade;
    return [
      {
        _responseKey: r._responseKey ?? r.studentUid,
        studentUid: r.studentUid,
        pin: r.pin ?? '',
        joinedAt: r.joinedAt,
        status: 'completed' as const,
        // Only answered questions are listed, as the old marking list did.
        servedQuestionIds: answers.map((a) => a.questionId),
        answers: answers.map((a) => ({
          questionId: a.questionId,
          answer: escapeHtml(a.answer).replace(/\r?\n/g, '<br>'),
          answeredAt: a.answeredAt,
        })),
        grading,
        score: null,
        submittedAt: r.completedAt,
        tabSwitchWarnings: 0,
      },
    ];
  });
}

/** The grade as VA stores it: tied to the answer it marks, so a new attempt's answer starts ungraded. */
export const vaGradeForAnswer = (
  grade: WrittenAnswerGrade,
  response: VideoActivityResponse | undefined,
  questionId: string
): WrittenAnswerGrade => {
  const answeredAt = response?.answers.find(
    (a) => a.questionId === questionId
  )?.answeredAt;
  return answeredAt === undefined ? grade : { ...grade, answeredAt };
};
