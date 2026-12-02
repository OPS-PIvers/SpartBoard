import { describe, expect, it } from 'vitest';
import type { QuizPublicQuestion } from '@/types';
import { paperCopyJob } from './paperCopy';

const mc = (id: string, over: Partial<QuizPublicQuestion> = {}) =>
  ({
    id,
    type: 'MC',
    text: `Question ${id}`,
    timeLimit: 0,
    choices: ['Red', 'Green', 'Blue'],
    ...over,
  }) as QuizPublicQuestion;

describe('paperCopyJob', () => {
  it('prints the questions as the student is served them', () => {
    const job = paperCopyJob({
      title: 'Colors',
      questions: [mc('a', { modifiedText: 'Easier a' }), mc('b'), mc('c')],
      stimuli: [],
      override: {
        modifiedQuestions: true,
        hiddenOptionIdsByQuestion: { b: ['Green'] },
      },
      studentVersions: { c: { text: 'Version c', stimuli: [] } },
    });
    expect(job.quizTitle).toBe('Colors');
    expect(job.questions.map((q) => [q.row, q.text, q.choices])).toEqual([
      [1, 'Easier a', ['Red', 'Green', 'Blue']],
      [2, 'Question b', ['Red', 'Blue']],
      [3, 'Version c', ['Red', 'Green', 'Blue']],
    ]);
  });

  it('prints matching terms beside their lettered matches', () => {
    const job = paperCopyJob({
      title: 'Match',
      questions: [
        {
          id: 'm',
          type: 'Matching',
          text: 'Match',
          timeLimit: 0,
          matchingLeft: ['one'],
          matchingRight: ['uno', 'dos'],
        },
      ],
      stimuli: [],
      override: {},
      studentVersions: {},
    });
    expect(job.questions[0]).toMatchObject({
      group: 'match',
      terms: ['one'],
      choices: ['uno', 'dos'],
    });
  });
});
