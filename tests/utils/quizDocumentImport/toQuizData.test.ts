import { describe, it, expect } from 'vitest';
import {
  extractedToQuizData,
  reviewExtrasFor,
  readerNotes,
} from '@/utils/quizDocumentImport/toQuizData';
import { FIB_BLANK_SEP } from '@/utils/quizFibBlanks';
import type {
  ExtractedQuestion,
  ExtractedQuiz,
} from '@/utils/quizDocumentImport/types';

function question(over: Partial<ExtractedQuestion> = {}): ExtractedQuestion {
  return {
    number: 1,
    text: 'What colour is the sky?',
    type: 'MC',
    options: [
      { letter: 'A', text: 'Blue' },
      { letter: 'B', text: 'Green' },
    ],
    correctAnswer: 'Blue',
    imageIds: [],
    warnings: [],
    ...over,
  };
}

function quiz(over: Partial<ExtractedQuiz> = {}): ExtractedQuiz {
  return {
    title: 'Unit 3 Test',
    questions: [question()],
    images: [],
    warnings: [],
    ...over,
  };
}

describe('extractedToQuizData', () => {
  it('keeps the answer and makes the rest distractors', () => {
    const data = extractedToQuizData(quiz());
    expect(data.questions[0].correctAnswer).toBe('Blue');
    expect(data.questions[0].incorrectAnswers).toEqual(['Green']);
    expect(data.questions[0].needsKey).toBeUndefined();
  });

  it('flags a question the document gave no answer for, keeping every option', () => {
    const data = extractedToQuizData(
      quiz({ questions: [question({ correctAnswer: '' })] })
    );
    const [q] = data.questions;
    expect(q.needsKey).toBe(true);
    expect(q.correctAnswer).toBe('');
    // Nothing is dropped — the teacher picks one in the review table.
    expect(q.incorrectAnswers).toEqual(['Blue', 'Green']);
  });

  it('leaves a written-response question unanswered and unflagged', () => {
    const data = extractedToQuizData(
      quiz({
        questions: [
          question({ type: 'free-response', options: [], correctAnswer: '' }),
        ],
      })
    );
    const [q] = data.questions;
    expect(q.correctAnswer).toBe('');
    expect(q.incorrectAnswers).toEqual([]);
    expect(q.needsKey).toBeUndefined();
  });

  it('names the quiz after the document, and falls back when that is blank', () => {
    expect(extractedToQuizData(quiz()).title).toBe('Unit 3 Test');
    expect(extractedToQuizData(quiz({ title: '   ' })).title).toBe(
      'Imported Quiz'
    );
  });

  it('prefers an explicit title over the document name', () => {
    expect(extractedToQuizData(quiz(), { title: 'Chapter 4' }).title).toBe(
      'Chapter 4'
    );
  });

  it('carries the reader image ids so save can swap them for stimuli', () => {
    const data = extractedToQuizData(
      quiz({ questions: [question({ imageIds: ['img-1', 'img-2'] })] })
    );
    expect(data.questions[0].stimulusIds).toEqual(['img-1', 'img-2']);
  });

  it('leaves stimulusIds off a question with no picture', () => {
    expect(
      extractedToQuizData(quiz()).questions[0].stimulusIds
    ).toBeUndefined();
  });

  it('gives every question its own id', () => {
    const data = extractedToQuizData(
      quiz({ questions: [question(), question({ number: 2 })] })
    );
    expect(data.questions[0].id).not.toBe(data.questions[1].id);
  });
});

describe('extractedToQuizData — choose all that apply', () => {
  it('keeps every right option and makes the rest distractors', () => {
    const data = extractedToQuizData(
      quiz({
        questions: [
          question({
            type: 'MA',
            options: [
              { letter: 'A', text: 'Blue' },
              { letter: 'B', text: 'Green' },
              { letter: 'C', text: 'Grey' },
            ],
            correctAnswer: 'Blue|Grey',
          }),
        ],
      })
    );
    expect(data.questions[0].type).toBe('MA');
    expect(data.questions[0].correctAnswer).toBe('Blue|Grey');
    expect(data.questions[0].incorrectAnswers).toEqual(['Green']);
  });
});

describe('extractedToQuizData — fill-in-the-blank alternates', () => {
  const fib = (over: Partial<ExtractedQuestion>) =>
    extractedToQuizData(
      quiz({
        questions: [question({ type: 'FIB', options: [], ...over })],
      })
    ).questions[0];

  it("keeps one blank's extra answers as alternateAnswers", () => {
    const q = fib({
      correctAnswer: 'Paris',
      blankAlternates: [{ answers: ['paris'] }],
    });
    expect(q.alternateAnswers).toEqual(['paris']);
    expect(q.blankAlternates).toBeUndefined();
  });

  it("keeps several blanks' extra answers per blank", () => {
    const q = fib({
      correctAnswer: `red${FIB_BLANK_SEP}blue`,
      blankAlternates: [{ answers: ['crimson'] }, { answers: [] }],
    });
    expect(q.blankAlternates).toEqual([
      { answers: ['crimson'] },
      { answers: [] },
    ]);
  });

  it('adds nothing when no blank has an extra answer', () => {
    const q = fib({
      correctAnswer: 'Paris',
      blankAlternates: [{ answers: [] }],
    });
    expect(q.alternateAnswers).toBeUndefined();
    expect(q.blankAlternates).toBeUndefined();
  });
});

describe('extractedToQuizData — dropdown and drag blanks', () => {
  const dropdown = question({
    type: 'FIB',
    options: [],
    correctAnswer: 'Paris',
    blankType: 'dropdown',
    blankChoices: [{ choices: ['Paris', 'Rome'] }],
  });

  it('keeps dropdown blanks for a teacher who can use them', () => {
    const q = extractedToQuizData(quiz({ questions: [dropdown] })).questions[0];
    expect(q.blankType).toBe('dropdown');
    expect(q.blankChoices).toEqual([{ choices: ['Paris', 'Rome'] }]);
  });

  it("brings them in typed for a teacher who can't", () => {
    const q = extractedToQuizData(quiz({ questions: [dropdown] }), {
      choiceBlanks: false,
    }).questions[0];
    expect(q.blankType).toBeUndefined();
    expect(q.blankChoices).toBeUndefined();
    expect(q.correctAnswer).toBe('Paris');
  });
});

describe('readerNotes', () => {
  it('gives a question its own notes', () => {
    expect(
      readerNotes(question({ warnings: ['two answers were marked'] }))
    ).toEqual(['two answers were marked']);
  });

  it('is empty when nothing needs saying', () => {
    expect(readerNotes(question())).toEqual([]);
  });
});

describe('extractedToQuizData — reliability fields (R9, R23, R25)', () => {
  it('carries the printed label and points', () => {
    const data = extractedToQuizData(
      quiz({ questions: [question({ sourceLabel: '2·3', points: 2 })] })
    );
    expect(data.questions[0].sourceLabel).toBe('2·3');
    expect(data.questions[0].points).toBe(2);
  });

  it('keeps a keyed ordering item as Ordering', () => {
    const data = extractedToQuizData(
      quiz({
        questions: [
          question({
            type: 'Ordering',
            options: [
              { letter: 'A', text: 'second' },
              { letter: 'B', text: 'first' },
            ],
            correctAnswer: 'first|second',
          }),
        ],
      })
    );
    expect(data.questions[0].type).toBe('Ordering');
    expect(data.questions[0].correctAnswer).toBe('first|second');
    expect(data.questions[0].needsKey).toBeUndefined();
  });

  it('lists an unkeyed ordering item as a written question and says so', () => {
    const extracted = quiz({
      questions: [
        question({
          text: 'Put them in order.',
          type: 'Ordering',
          options: [
            { letter: 'A', text: 'second' },
            { letter: 'B', text: 'first' },
          ],
          correctAnswer: '',
          imageIds: ['img-1'],
        }),
      ],
    });
    const data = extractedToQuizData(extracted);
    expect(data.questions[0].type).toBe('free-response');
    // Its picture still comes in.
    expect(data.questions[0].stimulusIds).toContain('img-1');
    expect(data.questions[0].text).toBe(
      'Put them in order. A. second / B. first'
    );
    expect(readerNotes(extracted.questions[0]).join(' ')).toMatch(
      /ordering question/i
    );
  });

  it('turns shared text into one passage both questions point at', () => {
    const data = extractedToQuizData(
      quiz({
        texts: [{ id: 'text-1', text: 'A long passage.', label: 'Passage 1' }],
        questions: [
          question({ sharedTextId: 'text-1' }),
          question({ number: 2, sharedTextId: 'text-1' }),
        ],
      })
    );
    expect(data.stimuli).toHaveLength(1);
    expect(data.stimuli?.[0]).toMatchObject({
      type: 'text',
      url: '',
      text: 'A long passage.',
      readAloudSource: 'text',
    });
    const id = data.stimuli?.[0].id;
    expect(data.questions.map((q) => q.stimulusIds)).toEqual([[id], [id]]);
  });

  it('leaves suggested-untick rows out of the quiz but in the review list', () => {
    const data = extractedToQuizData(
      quiz({
        questions: [
          question(),
          question({ number: 2, suggestUntick: 'A survey item.' }),
        ],
      })
    );
    expect(data.questions).toHaveLength(1);
    const extras = reviewExtrasFor(data);
    expect(extras?.allQuestions).toHaveLength(2);
    expect([...(extras?.untick.values() ?? [])]).toEqual(['A survey item.']);
  });

  it('maps learning-target lines by quiz question id', () => {
    const data = extractedToQuizData(
      quiz({
        questions: [
          question({ suggestedTarget: { code: 'ELT 1.1', label: 'I can x.' } }),
        ],
      })
    );
    expect(
      reviewExtrasFor(data)?.suggestedTargets.get(data.questions[0].id)
    ).toEqual({ code: 'ELT 1.1', label: 'I can x.' });
    // Review edits hand back a copy; the extras must survive it.
    const edited = { ...data, questions: [] };
    expect(reviewExtrasFor(edited)?.suggestedTargets.size).toBe(1);
  });
});

describe('extractedToQuizData — standards in the stem', () => {
  const stems = quiz({
    questions: [
      question({ text: 'Which detail supports the claim? (MN 7.4.1.1)' }),
      question({ number: 2, text: 'What changed in Version 1.2.3.4' }),
    ],
  });

  it('moves a known code to the row and leaves an unknown one in the text', () => {
    const data = extractedToQuizData(stems, {
      standardsFromText: new Set(['7.4.1.1']),
    });
    const [a, b] = data.questions;
    expect(a.text).toBe('Which detail supports the claim?');
    expect(b.text).toBe('What changed in Version 1.2.3.4');
    const codes = reviewExtrasFor(data)?.standardCodes;
    expect(codes?.get(a.id)).toEqual(['7.4.1.1']);
    expect(codes?.has(b.id)).toBe(false);
  });

  it('touches nothing without the catalog', () => {
    const data = extractedToQuizData(stems);
    expect(data.questions[0].text).toContain('(MN 7.4.1.1)');
  });
});

describe('what the review rows are given', () => {
  it('keeps the printed choice order for the editor when the answer is not first', () => {
    const data = extractedToQuizData(
      quiz({ questions: [question({ correctAnswer: 'Green' })] })
    );
    expect(data.questions[0].correctAnswer).toBe('Green');
    expect(data.questions[0].optionOrder).toEqual([1, 0]);
  });

  it('keeps each question’s reader notes by its id', () => {
    const data = extractedToQuizData(
      quiz({
        questions: [
          question({ warnings: ['Check the picture.'] }),
          question({ number: 2 }),
        ],
      })
    );
    const notes = reviewExtrasFor(data)?.notes;
    expect(notes?.get(data.questions[0].id)).toEqual(['Check the picture.']);
    expect(notes?.has(data.questions[1].id)).toBe(false);
  });
});
