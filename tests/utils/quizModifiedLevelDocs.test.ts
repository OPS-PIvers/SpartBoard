import { describe, expect, it } from 'vitest';
import {
  modifiedLevelDoc,
  servesModifiedVersion,
  withModifiedParts,
  withoutModifiedParts,
} from '@/functions/src/shared/quizModifiedLevelDocs';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import type { QuizQuestion, Rubric } from '@/types';

const rubric = (id: string): Rubric => ({
  id,
  title: id,
  createdAt: 0,
  updatedAt: 0,
  criteria: [{ id: 'c', name: 'Claim', levels: [] }],
});

const written: QuizQuestion = {
  id: 'w1',
  type: 'free-response',
  text: 'Original wording',
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  points: 4,
  stimulusIds: ['s0'],
  rubricSnapshot: rubric('main'),
  modifiedText: 'Easier wording',
  modifiedStimulusIds: ['s1'],
  modifiedPromptAudio: {
    driveFileId: 'audio1',
  } as QuizQuestion['modifiedPromptAudio'],
  modifiedRubricSnapshot: rubric('one'),
  modifiedLevel2: {
    text: 'Easiest wording',
    stimulusIds: ['s2'],
    rubricSnapshot: rubric('two'),
  },
};
const plain: QuizQuestion = {
  id: 'p1',
  type: 'FIB',
  text: 'Plain',
  timeLimit: 0,
  correctAnswer: 'x',
  incorrectAnswers: [],
};
const questions = [written, plain].map((q) => toPublicQuestion(q));

describe('quiz modified level docs', () => {
  it('leaves nothing modified on the public copy', () => {
    const open = withoutModifiedParts(questions);
    expect(Object.keys(open[0]).filter((k) => /modified/i.test(k))).toEqual([]);
    expect(JSON.stringify(open)).not.toMatch(/easie|"one"|"two"|audio1/i);
    expect(open[0].text).toBe('Original wording');
    expect(open[1]).toBe(questions[1]);
    expect(servesModifiedVersion(open)).toBe(false);
  });

  it('keeps each level in its own doc', () => {
    const level1 = modifiedLevelDoc(questions, 1);
    const level2 = modifiedLevelDoc(questions, 2);
    expect(level1.questions.map((q) => q.id)).toEqual(['w1']);
    expect(JSON.stringify(level1)).not.toContain('Easiest wording');
    expect(JSON.stringify(level2)).not.toContain('Easier wording');
  });

  it('puts the stripped question back together', () => {
    expect(
      withModifiedParts(withoutModifiedParts(questions), {
        1: modifiedLevelDoc(questions, 1),
        2: modifiedLevelDoc(questions, 2),
      })
    ).toEqual(questions);
  });

  it('keeps the wording an older teacher tab published over an older level doc', () => {
    const newer = [{ ...questions[0], modifiedText: 'Newest wording' }];
    expect(
      withModifiedParts(newer, { 1: modifiedLevelDoc(questions, 1) })[0]
        .modifiedText
    ).toBe('Newest wording');
  });

  it('leaves questions alone when there are no level docs', () => {
    expect(withModifiedParts(questions, {})).toBe(questions);
    expect(withModifiedParts(questions, { 1: null, 2: null })).toBe(questions);
  });
});
