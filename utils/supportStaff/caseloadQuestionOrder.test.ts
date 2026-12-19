import { describe, expect, it } from 'vitest';
import type {
  QuizPublicQuestion,
  QuizQuestion,
  QuizResponse,
  QuizSession,
} from '@/types';
import { studentQuestionOrder } from '@/utils/quizLiveView';
import { inStudentOrder } from './caseloadQuestionOrder';

const ids = Array.from({ length: 8 }, (_, i) => `q${i + 1}`);
const publicQuestions: QuizPublicQuestion[] = ids.map((id, i) => ({
  id,
  type: 'MC',
  text: id,
  timeLimit: 0,
  ...(i === 2 || i === 3 ? { stimulusIds: ['passage'] } : {}),
}));
const keyed = ids.map(
  (id) =>
    ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: 'r',
      incorrectAnswers: ['w'],
    }) as unknown as QuizQuestion
);
const order = {
  questions: publicQuestions.map(({ id, stimulusIds }) => ({
    id,
    ...(stimulusIds ? { stimulusIds } : {}),
  })),
  shuffle: true,
};
const session = {
  sessionMode: 'student',
  shuffleQuestions: true,
  publicQuestions,
} as unknown as QuizSession;
const response = (extra: Partial<QuizResponse> = {}) =>
  ({
    studentUid: 'student-25',
    completedAttempts: 0,
    answers: [],
    ...extra,
  }) as unknown as QuizResponse;

describe('inStudentOrder', () => {
  it('matches the order the student device shows', () => {
    for (const r of [
      response(),
      response({ studentUid: 'other' }),
      response({ completedAttempts: 2 }),
      response({ servedQuestionIds: ['q2', 'q3', 'q4', 'q7'] }),
    ]) {
      const device = studentQuestionOrder(session, r, {
        questionIds: r.servedQuestionIds,
      }).map((q) => q.id);
      const staff = inStudentOrder(keyed, r, order)
        .map((q) => q.id)
        .filter((id) => !r.servedQuestionIds || device.includes(id));
      expect(staff).toEqual(device);
    }
  });

  it('keeps quiz order when the device does not shuffle', () => {
    expect(
      inStudentOrder(keyed, response(), { ...order, shuffle: false }).map(
        (q) => q.id
      )
    ).toEqual(ids);
    expect(inStudentOrder(keyed, response(), null)).toBe(keyed);
  });

  it('orders a key that holds only some questions by the full order', () => {
    const r = response();
    const device = studentQuestionOrder(session, r).map((q) => q.id);
    const partial = keyed.filter((q) => ['q1', 'q5', 'q8'].includes(q.id));
    expect(inStudentOrder(partial, r, order).map((q) => q.id)).toEqual(
      device.filter((id) => ['q1', 'q5', 'q8'].includes(id))
    );
  });
});
