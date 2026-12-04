import { describe, expect, it } from 'vitest';
import type { QuizQuestion } from '@/types';
import { groupPictureFields } from './quizAnswerImages';
import { buildPaperTestHtml } from './paperTestPrint';
import { groupTextsFor } from './paperSheetVersions';

const PIC = (n: string) => `https://example.test/${n}.png`;

const base: Pick<
  QuizQuestion,
  'id' | 'timeLimit' | 'text' | 'incorrectAnswers'
> = { id: 'q', timeLimit: 0, text: 'Q', incorrectAnswers: [] };

describe('groupPictureFields', () => {
  it('pictures select-all options and drops the label of a picture-only one', () => {
    const q: QuizQuestion = {
      ...base,
      type: 'MA',
      correctAnswer: 'Onion|Picture 7KQ',
      incorrectAnswers: ['Cheek'],
      answerImages: [
        { text: 'Onion', url: PIC('onion') },
        { text: 'Picture 7KQ', url: PIC('leaf') },
      ],
      imageOnlyAnswers: [{ text: 'Picture 7KQ', alt: 'Leaf cells' }],
    };
    expect(
      groupPictureFields(q, ['Cheek', 'Picture 7KQ', 'Onion']).choicePictures
    ).toEqual([
      null,
      { url: PIC('leaf'), alt: 'Leaf cells', only: true },
      { url: PIC('onion') },
    ]);
  });

  it('pictures ordering items by their place in the answer', () => {
    const q: QuizQuestion = {
      ...base,
      type: 'Ordering',
      correctAnswer: 'First|Second',
      orderingImages: [PIC('one'), 'http://insecure.test/two.png'],
    };
    expect(groupPictureFields(q, ['Second', 'First']).choicePictures).toEqual([
      null,
      { url: PIC('one') },
    ]);
  });

  it('pictures matching terms', () => {
    const q: QuizQuestion = {
      ...base,
      type: 'Matching',
      correctAnswer: 'Picture AC4:Mitochondria|Cell:Nucleus',
      matchingTermImages: [{ text: 'Picture AC4', url: PIC('mito') }],
      imageOnlyAnswers: [{ text: 'Picture AC4' }],
    };
    const fields = groupPictureFields(
      q,
      ['Nucleus', 'Mitochondria'],
      ['Picture AC4', 'Cell']
    );
    expect(fields.choicePictures).toBeUndefined();
    expect(fields.termPictures).toEqual([
      { url: PIC('mito'), only: true },
      null,
    ]);
    // The question-text sheet carries the same pictures.
    const texts = groupTextsFor(
      {
        groups: [
          { questionId: 'q', label: '1', group: 'match', parts: 2, choices: 2 },
        ],
      },
      new Map([['q', q]]),
      { q: ['Nucleus', 'Mitochondria'] }
    );
    expect(texts.q.termPictures).toEqual(fields.termPictures);
  });
});

describe('test paper grouped questions', () => {
  it('prints a picture-only option and term as the picture, not its label', () => {
    const html = buildPaperTestHtml({
      quizTitle: 'T',
      questions: [
        {
          row: 1,
          text: 'Match',
          group: 'match',
          terms: ['Picture AC4'],
          termPictures: [{ url: PIC('mito'), only: true }],
          choices: ['Mitochondria', 'Picture 3MX'],
          choicePictures: [null, { url: PIC('blood'), only: true }],
        },
      ],
    });
    expect(html).toContain(PIC('mito'));
    expect(html).toContain(PIC('blood'));
    expect(html).not.toContain('Picture AC4');
    expect(html).not.toContain('Picture 3MX');
    expect(html).toContain('Mitochondria');
  });
});
