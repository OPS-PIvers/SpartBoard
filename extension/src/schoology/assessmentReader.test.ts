// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { splitBlanks } from '@/utils/quizFibBlanks';
import { toQuizQuestion } from '@/utils/quizDocumentImport/toQuizData';
import { DROPDOWN_FALLBACK } from '@/utils/quizDocumentImport/choiceBlanks';
import fixture from './fixtures/assessment.json';
import { readAssessment } from './assessmentReader';
import { SchoologyReadError } from './readResult';

const origin = 'https://orono.schoology.com';

const single = (definition: object, points: unknown = 1) => ({
  assessment: { data: { commonAssessment: { title: 'T' } } },
  components: {
    data: {
      components: [
        {
          metadata: {
            points,
            question_domain: {
              current_version: { definition: JSON.stringify(definition) },
            },
          },
        },
      ],
    },
  },
});

describe('readAssessment on the Sample Assessment', () => {
  const read = readAssessment(fixture);
  const q = read.quiz.questions;

  it('reads all five questions', () => {
    expect(read.quiz.title).toBe('Sample Assessment');
    expect(q.map((x) => x.type)).toEqual([
      'MC',
      'Matching',
      'Ordering',
      'FIB',
      'free-response',
    ]);
    expect(q.every((x) => x.points === 1)).toBe(true);
    expect(read.unsupported).toEqual([]);
  });

  it('keys multiple choice by option value', () => {
    expect(q[0].correctAnswer).toBe('option A (correct answer selected)');
    expect(q[0].options).toHaveLength(4);
  });

  it('pairs matching stems with their answers', () => {
    expect(q[1].correctAnswer).toBe(
      'Question A:Answer A|Question B:Answer B|Question C:Answer C|Question D:Answer D'
    );
    expect(q[1].matchingDistractors).toBeUndefined();
  });

  it('orders the list by the key indexes', () => {
    expect(q[2].correctAnswer).toBe('Item 1|Item 2|Item 3|Item 4');
  });

  it('turns a cloze template into a blank', () => {
    expect(q[3].text).toBe('Fill in the blank question type with one ___.');
    expect(q[3].correctAnswer).toBe('answer');
  });

  it('reads the settings', () => {
    expect(read.settings).toEqual({ shuffleQuestions: false, attempts: 1 });
  });

  it('needs no key filled in by hand', () => {
    expect(q.map(toQuizQuestion).filter((x) => x.needsKey)).toEqual([]);
  });
});

describe('Learnosity types beyond the fixture', () => {
  it('makes several keyed options a choose-all question', () => {
    const read = readAssessment(
      single({
        type: 'mcq',
        stimulus: 'Pick two',
        multiple_responses: true,
        options: [
          { label: 'a', value: '0' },
          { label: 'b', value: '1' },
          { label: 'c', value: '2' },
        ],
        validation: { valid_response: { value: ['0', '2'] } },
      })
    );
    expect(read.quiz.questions[0]).toMatchObject({
      type: 'MA',
      correctAnswer: 'a|c',
    });
  });

  it('keeps alternate cloze answers per blank', () => {
    const read = readAssessment(
      single({
        type: 'clozetext',
        template: '{{response}} and {{response}}',
        validation: {
          valid_response: { value: ['red', 'blue'] },
          alt_responses: [{ value: ['Red', 'blue'] }],
        },
      })
    );
    const question = read.quiz.questions[0];
    expect(splitBlanks(question.correctAnswer)).toEqual(['red', 'blue']);
    expect(question.blankAlternates).toEqual([
      { answers: ['Red'] },
      { answers: [] },
    ]);
  });

  it('keeps a one-blank dropdown as a dropdown blank', () => {
    const read = readAssessment(
      single({
        type: 'clozedropdown',
        stimulus: 'Choose',
        template: 'The sky is {{response}}.',
        possible_responses: [['green', 'blue']],
        validation: { valid_response: { value: ['blue'] } },
      })
    );
    expect(read.quiz.questions[0]).toMatchObject({
      type: 'FIB',
      text: 'Choose\nThe sky is ___.',
      correctAnswer: 'blue',
      blankType: 'dropdown',
      blankChoices: [{ choices: ['green', 'blue'] }],
      warnings: [],
    });
    expect(toQuizQuestion(read.quiz.questions[0])).toMatchObject({
      type: 'FIB',
      correctAnswer: 'blue',
      blankType: 'dropdown',
      blankChoices: [{ choices: ['green', 'blue'] }],
    });
  });

  it('keeps each blank of a multi-blank dropdown as its own list', () => {
    const read = readAssessment(
      single({
        type: 'clozedropdown',
        template: '{{response}} &amp; {{response}}',
        possible_responses: [
          ['salt', 'sugar'],
          ['pepper', 'R&amp;B'],
        ],
        validation: { valid_response: { value: ['salt', 'R&amp;B'] } },
      })
    );
    const question = read.quiz.questions[0];
    expect(splitBlanks(question.correctAnswer)).toEqual(['salt', 'R&B']);
    expect(question.blankChoices).toEqual([
      { choices: ['salt', 'sugar'] },
      { choices: ['pepper', 'R&B'] },
    ]);
  });

  it('falls back to typed blanks when a dropdown cannot grade its key', () => {
    const read = readAssessment(
      single({
        type: 'clozedropdown',
        template: '{{response}}',
        possible_responses: [['green', 'red']],
        validation: { valid_response: { value: ['blue'] } },
      })
    );
    const question = read.quiz.questions[0];
    expect(question.type).toBe('FIB');
    expect(question.blankType).toBeUndefined();
    expect(question.warnings).toEqual([DROPDOWN_FALLBACK]);
  });

  it('falls back to typed blanks when a dropdown is too long to send', () => {
    const states = Array.from({ length: 51 }, (_, i) => `State ${i}`);
    const read = readAssessment(
      single({
        type: 'clozedropdown',
        template: '{{response}}',
        possible_responses: [states],
        validation: { valid_response: { value: ['State 3'] } },
      })
    );
    expect(read.quiz.questions[0].blankType).toBeUndefined();
    expect(read.quiz.questions[0].warnings).toEqual([DROPDOWN_FALLBACK]);
  });

  it('reads number words and grouped word banks', () => {
    const numbers = readAssessment(
      single({
        type: 'clozeassociation',
        template: '{{response}}',
        possible_responses: [1, 2, 3],
        validation: { valid_response: { value: ['2'] } },
      })
    );
    expect(numbers.quiz.questions[0].wordBank).toEqual(['1', '2', '3']);
    const grouped = readAssessment(
      single({
        type: 'clozeassociation',
        template: '{{response}}',
        possible_responses: [],
        group_possible_responses: {
          groups: [
            { title: 'Animals', responses: ['cat', 'dog'] },
            { title: 'Plants', responses: ['fern'] },
          ],
        },
        validation: { valid_response: { value: ['fern'] } },
      })
    );
    expect(grouped.quiz.questions[0].wordBank).toEqual(['cat', 'dog', 'fern']);
  });

  it('keeps a drag-into-the-blank word bank', () => {
    const read = readAssessment(
      single({
        type: 'clozeassociation',
        template: '{{response}} then {{response}}',
        possible_responses: ['first', 'second', 'third'],
        duplicate_responses: true,
        validation: { valid_response: { value: ['first', 'second'] } },
      })
    );
    expect(read.quiz.questions[0]).toMatchObject({
      type: 'FIB',
      blankType: 'drag',
      wordBank: ['first', 'second', 'third'],
      wordBankReuse: true,
      warnings: [],
    });
  });

  it('lists unused word-bank answers as matching distractors', () => {
    const read = readAssessment(
      single({
        type: 'association',
        stimulus_list: ['1', '2'],
        possible_responses: ['one', 'two', 'three'],
        validation: { valid_response: { value: ['one', 'two'] } },
      })
    );
    expect(read.quiz.questions[0].matchingDistractors).toEqual(['three']);
  });

  it('reads a short-text key', () => {
    const read = readAssessment(
      single({
        type: 'shorttext',
        stimulus: 'Capital of France?',
        validation: {
          valid_response: { value: 'Paris' },
          alt_responses: [{ value: 'paris' }],
        },
      })
    );
    expect(read.quiz.questions[0]).toMatchObject({
      type: 'FIB',
      correctAnswer: 'Paris',
      blankAlternates: [{ answers: ['paris'] }],
    });
  });

  it('keeps a hotspot question as a placeholder to look at', () => {
    const read = readAssessment(
      single({ type: 'hotspot', stimulus: '<p>Click the heart</p>' }, 4)
    );
    expect(read.unsupported).toEqual([1]);
    expect(read.quiz.questions[0]).toMatchObject({
      type: 'free-response',
      text: 'Click the heart',
      points: 4,
    });
  });

  it('leaves points unset when Schoology has none, instead of 0', () => {
    const definition = { type: 'longtextV2', stimulus: 'Explain' };
    for (const points of [null, '', '  ', 'n/a']) {
      const question = readAssessment(single(definition, points)).quiz
        .questions[0];
      expect(question.points).toBeUndefined();
      expect(toQuizQuestion(question).points).toBeUndefined();
    }
    expect(readAssessment(single(definition, 0)).quiz.questions[0].points).toBe(
      0
    );
  });

  it('collects pictures with the page origin', () => {
    const read = readAssessment({
      ...single({
        type: 'longtextV2',
        stimulus: '<img src="/file_download/x">',
      }),
      origin: 'https://orono.schoology.com',
    });
    expect(read.imageUrls).toEqual([
      'https://orono.schoology.com/file_download/x',
    ]);
  });

  it('adds images in matching pairs to the question', () => {
    const read = readAssessment({
      ...single({
        type: 'association',
        stimulus: 'Match',
        stimulus_list: ['<img src="/file_download/a">', 'Dog'],
        possible_responses: [
          'Cat',
          '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/file_download/b">',
        ],
        validation: { valid_response: { value: ['Cat', 'Bone'] } },
      }),
      origin,
    });
    expect(read.quiz.questions[0].imageIds).toEqual([
      `${origin}/file_download/a`,
      `${origin}/file_download/b`,
    ]);
    expect(read.quiz.questions[0].warnings).toContain(
      'Images in the matching pairs were added to the question.'
    );
  });

  it('adds images in ordering items and word banks to the question', () => {
    const ordering = readAssessment({
      ...single({
        type: 'orderlist',
        stimulus: 'Order',
        list: ['One', '<p><img src="/file_download/c"> Two</p>'],
        validation: { valid_response: { value: [0, 1] } },
      }),
      origin,
    });
    expect(ordering.imageUrls).toEqual([`${origin}/file_download/c`]);
    const bank = readAssessment({
      ...single({
        type: 'clozeassociation',
        template: 'A {{response}}',
        possible_responses: ['<img src="/file_download/d">'],
        validation: { valid_response: { value: ['x'] } },
      }),
      origin,
    });
    expect(bank.quiz.questions[0].imageIds).toEqual([
      `${origin}/file_download/d`,
    ]);
    expect(bank.quiz.questions[0].warnings).toContain(
      'Images in the answer options were added to the question.'
    );
  });

  it("keeps the picture under a question type SpartBoard can't rebuild", () => {
    const read = readAssessment({
      ...single({
        type: 'hotspot',
        stimulus: 'Click the heart',
        image: { source: '/file_download/heart', width: 400 },
      }),
      origin,
    });
    expect(read.quiz.questions[0].imageIds).toEqual([
      `${origin}/file_download/heart`,
    ]);
  });

  it('refuses data in a shape it does not know', () => {
    expect(() => readAssessment({ assessment: {}, components: {} })).toThrow(
      SchoologyReadError
    );
  });
});
