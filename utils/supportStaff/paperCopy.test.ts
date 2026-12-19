import { describe, expect, it } from 'vitest';
import type { QuizPublicQuestion } from '@/types';
import { paperChoiceOrder, paperGroupOrder } from '@/utils/paperSheetPlan';
import type { CaseloadPaperCopy } from './caseload';
import {
  caseloadCopyGroup,
  caseloadCopyPick,
  caseloadCopyRosters,
  caseloadPaperQuiz,
} from './paperCopy';

const mc = (id: string, over: Partial<QuizPublicQuestion> = {}) =>
  ({
    id,
    type: 'MC',
    text: `Question ${id}`,
    timeLimit: 0,
    choices: ['Red', 'Green', 'Blue'],
    ...over,
  }) as QuizPublicQuestion;

const copy = (over: Partial<CaseloadPaperCopy> = {}): CaseloadPaperCopy => ({
  title: 'Colors',
  quizId: 'quiz-1',
  className: 'Period 3',
  questions: [mc('a')],
  stimuli: [],
  override: {},
  studentVersions: {},
  seat: {
    rosterId: 'r1',
    studentId: 'row-1',
    firstName: 'Ana',
    lastName: 'Rivera',
  },
  ...over,
});

describe('caseloadPaperQuiz', () => {
  it('prints the questions as the student is served them', () => {
    const quiz = caseloadPaperQuiz(
      copy({
        questions: [mc('a', { modifiedText: 'Easier a' }), mc('b'), mc('c')],
        override: {
          modifiedQuestions: true,
          hiddenOptionIdsByQuestion: { b: ['Green'] },
        },
        studentVersions: { c: { text: 'Version c', stimuli: [] } },
      })
    );
    expect(quiz.id).toBe('quiz-1');
    expect(
      quiz.questions.map((q) => [
        q.text,
        [q.correctAnswer, ...q.incorrectAnswers].sort(),
      ])
    ).toEqual([
      ['Easier a', ['Blue', 'Green', 'Red']],
      ['Question b', ['Blue', 'Red']],
      ['Version c', ['Blue', 'Green', 'Red']],
    ]);
  });

  it('letters options as the teacher’s print does, whichever answer is right', () => {
    const [q] = caseloadPaperQuiz(
      copy({ questions: [mc('a', { choices: ['Blue', 'Red', 'Green'] })] })
    ).questions;
    expect(paperChoiceOrder(q)).toEqual(
      paperChoiceOrder({
        correctAnswer: 'Green',
        incorrectAnswers: ['Red', 'Blue'],
      })
    );
  });

  it('keeps matching terms and every match, and the blanks of a multi-blank question', () => {
    const [m, f] = caseloadPaperQuiz(
      copy({
        questions: [
          {
            id: 'm',
            type: 'Matching',
            text: 'Match',
            timeLimit: 0,
            matchingLeft: ['one', 'two'],
            matchingRight: ['dos', 'tres', 'uno'],
          },
          {
            id: 'f',
            type: 'FIB',
            text: '__ and __',
            timeLimit: 0,
            blankCount: 2,
          },
        ],
      })
    ).questions;
    expect(paperGroupOrder(m).sort()).toEqual(['dos', 'tres', 'uno']);
    expect(
      paperGroupOrder({
        type: 'Matching',
        correctAnswer: 'one:uno|two:dos',
        incorrectAnswers: [],
        matchingDistractors: ['tres'],
      })
    ).toEqual(paperGroupOrder(m));
    expect(f.correctAnswer.split('\u001F')).toHaveLength(2);
  });
});

describe('the student copy group', () => {
  it("seats the student's row, named Last, First, with their supports", () => {
    const c = copy({
      override: {
        questionIds: ['a'],
        supports: [{ kind: 'text', title: 'Strips', text: 'Use strips.' }],
      },
    });
    const pick = caseloadCopyPick(c);
    expect(pick.single).toBe(true);
    expect(pick.students).toEqual([{ rosterId: 'r1', studentId: 'row-1' }]);
    const group = caseloadCopyGroup(c, pick);
    expect(group.label).toBe('Rivera, Ana');
    expect(group.students).toEqual({ r1: ['row-1'] });
    expect(group.supports).toEqual([{ title: 'Strips', body: 'Use strips.' }]);
    expect(group.servedQuestionIds).toEqual(['a']);
    expect(caseloadCopyRosters(c)[0].students).toEqual([
      { id: 'row-1', firstName: 'Ana', lastName: 'Rivera', pin: '' },
    ]);
  });
});
