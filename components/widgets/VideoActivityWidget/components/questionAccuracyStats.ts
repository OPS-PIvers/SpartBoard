import { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import {
  firstVaAnswers,
  gradeVideoActivityAnswer,
} from '@/utils/videoActivityGrading';

type ResponseLike = Pick<VideoActivityResponse, 'answers'> &
  Partial<Pick<VideoActivityResponse, 'grading'>>;

export function computeQuestionAccuracy(
  question: VideoActivityQuestion,
  responses: ResponseLike[]
): number {
  let answeredCount = 0;
  let correctCount = 0;
  for (const r of responses) {
    const answer = firstVaAnswers(r.answers).get(question.id);
    if (answer === undefined) continue;
    const grade = gradeVideoActivityAnswer(
      question,
      answer.answer,
      r.grading?.[question.id]
    );
    if (grade.state === 'awaiting-grade') continue;
    answeredCount++;
    if (grade.isCorrect) {
      correctCount++;
    }
  }
  if (answeredCount === 0) return 0;
  return Math.round((correctCount / answeredCount) * 100);
}

export function countCorrectAnswers(
  response: ResponseLike,
  questions: VideoActivityQuestion[]
): number {
  const representative = firstVaAnswers(response.answers);
  let correctCount = 0;
  for (const q of questions) {
    const answer = representative.get(q.id);
    if (
      answer !== undefined &&
      gradeVideoActivityAnswer(q, answer.answer, response.grading?.[q.id])
        .isCorrect
    ) {
      correctCount++;
    }
  }
  return correctCount;
}
