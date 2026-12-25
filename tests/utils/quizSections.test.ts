import { describe, it, expect } from 'vitest';
import type { QuizQuestion, QuizSessionSection } from '@/types';
import {
  chooseLineFor,
  chosenQuestionIds,
  effectiveChooseCount,
  isLockedByChooseCount,
  isSectionAnswered,
  notChosenQuestionIds,
  overAnsweredResponseSections,
  overAnsweredSections,
  sectionAwareMaxPoints,
  sectionProgress,
  sectionQuestionCounts,
  sessionSectionsFor,
  shuffleWithinSections,
} from '@/utils/quizSections';
import { quizOrder } from '@/utils/questionBanks';

const q = (id: string): QuizQuestion => ({
  id,
  text: id,
  type: 'free-response',
  correctAnswer: '',
  incorrectAnswers: [],
  timeLimit: 0,
});

const answer = (questionId: string, text: string) => ({
  questionId,
  answer: text,
});

const pickTwo: QuizSessionSection = {
  id: 's2',
  title: 'Short Answer',
  chooseCount: 2,
  questionIds: ['q17', 'q18', 'q19'],
};

describe('sessionSectionsFor', () => {
  it('gives each section the questions and bank pools after it', () => {
    const sections = sessionSectionsFor(
      {
        questions: ['q1', 'q2', 'p1', 'p2', 'q3'].map(q),
        order: [
          { kind: 'question', id: 'q1' },
          { kind: 'section', id: 'a' },
          { kind: 'question', id: 'q2' },
          { kind: 'slot', id: 'slot-1' },
          { kind: 'section', id: 'b' },
          { kind: 'question', id: 'q3' },
        ],
        sections: [
          { id: 'a', title: ' Part A ', directions: '  ' },
          { id: 'b', title: 'Part B', chooseCount: 1, keepOrder: true },
        ],
      },
      [{ id: 'slot-1', poolQuestionIds: ['p1', 'p2'] }]
    );
    expect(sections).toEqual([
      { id: 'a', title: 'Part A', questionIds: ['q2', 'p1', 'p2'] },
      {
        id: 'b',
        title: 'Part B',
        chooseCount: 1,
        keepOrder: true,
        questionIds: ['q3'],
      },
    ]);
  });

  it('drops an empty section and one with no record', () => {
    expect(
      sessionSectionsFor({
        questions: [q('q1')],
        order: [
          { kind: 'section', id: 'gone' },
          { kind: 'question', id: 'q1' },
          { kind: 'section', id: 'empty' },
        ],
        sections: [{ id: 'empty', title: 'Empty' }],
      })
    ).toEqual([]);
  });
});

describe('quizOrder', () => {
  it('keeps a section entry whose record exists', () => {
    const order = quizOrder({
      questions: [q('q1')],
      order: [
        { kind: 'section', id: 'a' },
        { kind: 'question', id: 'q1' },
        { kind: 'section', id: 'missing' },
      ],
      sections: [{ id: 'a', title: 'A' }],
    });
    expect(order).toEqual([
      { kind: 'section', id: 'a' },
      { kind: 'question', id: 'q1' },
    ]);
  });
});

describe('choose N of M (E13)', () => {
  it('counts only answers with content', () => {
    expect(isSectionAnswered([answer('q17', '<p> </p>')], 'q17')).toBe(false);
    expect(isSectionAnswered([answer('q17', 'yes')], 'q17')).toBe(true);
    expect(
      isSectionAnswered(
        [{ questionId: 'q17', answer: 'x', unresponded: 'passed' }],
        'q17'
      )
    ).toBe(false);
  });

  it('locks the rest once N are answered, and a cleared answer frees one', () => {
    const two = [answer('q17', 'a'), answer('q18', 'b')];
    expect(isLockedByChooseCount([pickTwo], two, 'q19')).toBe(true);
    expect(isLockedByChooseCount([pickTwo], two, 'q18')).toBe(false);
    const cleared = [answer('q17', ''), answer('q18', 'b')];
    expect(isLockedByChooseCount([pickTwo], cleared, 'q19')).toBe(false);
  });

  it('keeps the first N in section order when more were answered', () => {
    const three = [answer('q19', 'c'), answer('q17', 'a'), answer('q18', 'b')];
    expect(chosenQuestionIds(pickTwo, three)).toEqual(['q17', 'q18']);
  });

  it('never asks for more than the student was served', () => {
    expect(effectiveChooseCount(pickTwo, ['q17', 'q18'])).toBeUndefined();
    expect(
      sectionProgress(pickTwo, [answer('q17', 'a')], ['q17', 'q18', 'q19'])
    ).toMatchObject({ total: 3, required: 2, answered: 1 });
  });
});

describe('choose N with multi-part questions', () => {
  const quiz = {
    questions: [
      { ...q('1a'), partGroup: 'one' },
      { ...q('1b'), partGroup: 'one' },
      { ...q('2a'), partGroup: 'two' },
      { ...q('2b'), partGroup: 'two' },
      q('3'),
    ],
    order: [
      { kind: 'section' as const, id: 's' },
      ...['1a', '1b', '2a', '2b', '3'].map((id) => ({
        kind: 'question' as const,
        id,
      })),
    ],
    sections: [{ id: 's', title: 'Pick one', chooseCount: 1 }],
  };
  const [section] = sessionSectionsFor(quiz);
  const done = (...ids: string[]) => ({
    status: 'completed',
    completedAttempts: 1,
    answers: ids.map((id) => answer(id, 'x')),
  });

  it('remembers which questions are parts of one question', () => {
    expect(section.partGroups).toEqual({
      '1a': 'one',
      '1b': 'one',
      '2a': 'two',
      '2b': 'two',
    });
    expect(
      sessionSectionsFor({ ...quiz, questions: [quiz.questions[0], q('3')] })[0]
    ).not.toHaveProperty('partGroups');
  });

  it('counts both parts as one choice', () => {
    expect(sectionProgress(section, done('2a', '2b').answers)).toMatchObject({
      total: 3,
      required: 1,
      answered: 1,
    });
    expect(chooseLineFor(section)).toBe('Answer any 1 of these 3 questions.');
    expect(effectiveChooseCount({ ...section, chooseCount: 3 })).toBe(
      undefined
    );
  });

  it('keeps Part B open after Part A and locks the other questions', () => {
    const { answers } = done('1a');
    const locked = (id: string) =>
      isLockedByChooseCount([section], answers, id);
    expect(['1a', '1b', '2a', '2b', '3'].map(locked)).toEqual([
      false,
      false,
      true,
      true,
      true,
    ]);
  });

  it('scores both parts of the question the student answered', () => {
    expect(notChosenQuestionIds(done('2a', '2b'), [section])).toEqual([
      '1a',
      '1b',
      '3',
    ]);
    expect(overAnsweredResponseSections(done('2a', '2b'), [section])).toEqual(
      []
    );
  });

  it('counts a teacher pick for the whole question', () => {
    const over = done('1a', '1b', '2b');
    expect(overAnsweredResponseSections(over, [section])[0]).toMatchObject({
      answeredIds: ['1a', '2a'],
      answeredPartIds: ['1a', '1b', '2a', '2b'],
    });
    expect(
      notChosenQuestionIds(
        {
          ...over,
          countedChoices: { attempt: 1, bySection: { s: ['2a'] } },
        },
        [section]
      )
    ).toEqual(['1a', '1b', '3']);
  });

  const threeInTwoParts = (chooseCount: number) =>
    sessionSectionsFor({
      questions: ['1', '2', '3'].flatMap((n) =>
        ['a', 'b'].map((part) => ({ ...q(`${n}${part}`), partGroup: n }))
      ),
      order: [
        { kind: 'section', id: 's' },
        ...['1a', '1b', '2a', '2b', '3a', '3b'].map((id) => ({
          kind: 'question' as const,
          id,
        })),
      ],
      sections: [{ id: 's', title: 'Pick', chooseCount }],
    })[0];

  it('reads a count saved in parts as that share of whole questions', () => {
    expect(chooseLineFor(threeInTwoParts(4))).toBe(
      'Answer any 2 of these 3 questions.'
    );
    expect(threeInTwoParts(5).chooseCount).toBe(2);
    expect(threeInTwoParts(2).chooseCount).toBe(2);
    expect(chooseLineFor(threeInTwoParts(6))).toBeNull();
  });

  it('totals the points of both parts', () => {
    expect(sectionAwareMaxPoints(quiz.questions, [section])).toBe(2);
  });

  it('counts choices on paper and in the editor', () => {
    expect(overAnsweredSections([section], new Set(['1a', '1b']))).toEqual([]);
    expect(
      sectionQuestionCounts(
        quiz.order,
        new Map(),
        new Map(quiz.questions.map((x) => [x.id, x.partGroup]))
      )
    ).toEqual(new Map([['s', 3]]));
  });

  it('leaves work given before parts were recorded as it was', () => {
    const { partGroups: _parts, ...old } = section;
    void _parts;
    expect(notChosenQuestionIds(done('1a', '1b'), [old])).toEqual([
      '1b',
      '2a',
      '2b',
      '3',
    ]);
  });
});

describe('shuffleWithinSections', () => {
  it('shuffles inside each run and keeps sections together', () => {
    const reverse = <T>(items: T[]) => [...items].reverse();
    const out = shuffleWithinSections(
      ['q1', 'q17', 'q18', 'q19', 'q20'].map((id) => ({ id })),
      [pickTwo],
      reverse
    );
    expect(out.map((x) => x.id)).toEqual(['q1', 'q19', 'q18', 'q17', 'q20']);
  });

  it('leaves a keep-order section in order and still shuffles the rest', () => {
    const reverse = <T>(items: T[]) => [...items].reverse();
    const shuffled: QuizSessionSection = {
      id: 'mc',
      title: 'Multiple choice',
      questionIds: ['q1', 'q2', 'q3'],
    };
    const out = shuffleWithinSections(
      ['q1', 'q2', 'q3', 'q17', 'q18', 'q19', 'q20', 'q21'].map((id) => ({
        id,
      })),
      [shuffled, { ...pickTwo, keepOrder: true }],
      reverse
    );
    expect(out.map((x) => x.id)).toEqual([
      'q3',
      'q2',
      'q1',
      'q17',
      'q18',
      'q19',
      'q21',
      'q20',
    ]);
  });
});
