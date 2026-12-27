import { describe, expect, it } from 'vitest';
import { studentAnsweredCount } from './quizTeacherScored';

const ids = ['q1', 'q2', 'q3', 'q4'];
const session = {
  publicQuestions: ids.map((id) => ({ id, type: 'MC' })),
  sections: [
    { id: 's1', title: 'All', questionIds: ['q1'] },
    {
      id: 's2',
      title: 'Pick one',
      questionIds: ['q2', 'q3', 'q4'],
      chooseCount: 1,
    },
  ],
};
const answers = (...answered: string[]) =>
  answered.map((questionId) => ({ questionId, answer: 'A' }));

describe('studentAnsweredCount with an "Answer 1 of" section', () => {
  it('counts only the questions the student has to answer', () => {
    expect(studentAnsweredCount(session, answers('q1', 'q3'), ids)).toEqual({
      answered: 2,
      total: 2,
    });
  });

  it('still shows a required answer that is missing', () => {
    expect(studentAnsweredCount(session, answers('q1'), ids)).toEqual({
      answered: 1,
      total: 2,
    });
  });

  it('does not count an answer past the limit', () => {
    expect(
      studentAnsweredCount(session, answers('q1', 'q2', 'q4'), ids)
    ).toEqual({ answered: 2, total: 2 });
  });

  it('leaves a quiz without that kind of section alone', () => {
    expect(
      studentAnsweredCount(
        { ...session, sections: undefined },
        answers('q1', 'q3'),
        ids
      )
    ).toEqual({ answered: 2, total: 4 });
  });
});
