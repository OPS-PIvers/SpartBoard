import { describe, it, expect, vi } from 'vitest';
import {
  estimateReadAloudPartCount,
  keyTranslationsOf,
  readAloudManifestReserve,
  lenientLocalesFor,
  localizedQuestion,
  servedByteLength,
  servedTranslations,
} from './subLaunchTranslations';

describe('keyTranslationsOf', () => {
  it('keeps well-formed locales and drops malformed entries', () => {
    expect(
      keyTranslationsOf({
        es: {
          title: 'Células',
          questions: {
            q1: { text: 'Hola', choices: ['a', 'b'], answer: 'sí' },
            q2: { text: '' },
            q3: { text: 'Mal', choices: ['a', 3] },
          },
        },
        fr: { questions: {} },
        ['x'.repeat(40)]: { questions: { q1: { text: 'long' } } },
        de: 'not an object',
      })
    ).toEqual({
      es: {
        title: 'Células',
        questions: {
          q1: { text: 'Hola', choices: ['a', 'b'], answer: 'sí' },
          q3: { text: 'Mal' },
        },
      },
    });
  });

  it('reads nothing from a key without translations', () => {
    expect(keyTranslationsOf(undefined)).toEqual({});
    expect(keyTranslationsOf([])).toEqual({});
    expect(
      keyTranslationsOf({ es: { questions: [{ text: 'Hola' }] } })
    ).toEqual({});
  });
});

describe('localizedQuestion', () => {
  const choices = {
    english: ['Right', 'Wrong A', 'Wrong B'],
    permutation: [2, 0, 1],
  };

  it('puts translated choices in the order the student sees', () => {
    expect(
      localizedQuestion(
        [['es', { text: 'Q', choices: ['Bien', 'Mal A', 'Mal B'] }]],
        { choices }
      )
    ).toEqual({ es: { text: 'Q', choices: ['Mal B', 'Bien', 'Mal A'] } });
  });

  it('keeps only the prompt when the choices do not line up or collide', () => {
    expect(
      localizedQuestion(
        [
          ['es', { text: 'Q', choices: ['Bien', 'Mal'] }],
          ['fr', { text: 'Q', choices: ['Oui', 'Non', 'Non'] }],
        ],
        { choices }
      )
    ).toEqual({ es: { text: 'Q' }, fr: { text: 'Q' } });
  });

  it('drops translated choose-all choices that carry the answer separator', () => {
    expect(
      localizedQuestion([['es', { text: 'Q', choices: ['a|b', 'c', 'd'] }]], {
        choices,
        multiAnswer: true,
      })
    ).toEqual({ es: { text: 'Q' } });
  });

  it('lines up matching answers and distractors with the shuffled right column', () => {
    expect(
      localizedQuestion(
        [
          [
            'es',
            {
              text: 'Q',
              matchingLeft: ['uno', 'dos'],
              matchingRight: ['1', '2'],
              matchingDistractors: ['3'],
            },
          ],
        ],
        {
          matchingLeft: ['one', 'two'],
          matchingRight: {
            english: ['1e', '2e', '3e'],
            permutation: [1, 2, 0],
          },
        }
      )
    ).toEqual({
      es: {
        text: 'Q',
        matchingLeft: ['uno', 'dos'],
        matchingRight: ['2', '3', '1'],
      },
    });
  });

  it('localizes ordering, sorting and the writing hint', () => {
    expect(
      localizedQuestion(
        [
          [
            'es',
            {
              text: 'Q',
              orderingItems: ['a', 'b'],
              categories: ['X', 'Y'],
              categoryCards: ['c', 'd'],
              placeholder: 'Escribe',
            },
          ],
        ],
        {
          orderingItems: { english: ['A', 'B'], permutation: [1, 0] },
          categories: ['x', 'y'],
          categoryCards: { english: ['C', 'D'], permutation: [1, 0] },
          placeholder: true,
        }
      )
    ).toEqual({
      es: {
        text: 'Q',
        orderingItems: ['b', 'a'],
        categories: ['X', 'Y'],
        categoryCards: ['d', 'c'],
        placeholder: 'Escribe',
      },
    });
  });
});

describe('servedTranslations', () => {
  const fullQuestions = [
    {
      id: 'q1',
      type: 'FIB',
      text: 'The ____ divides.',
      localized: {
        es: { text: 'El ____ se divide.' },
        fr: { text: 'Le ____ se divise.' },
      },
    },
  ];
  const translations = {
    es: {
      title: 'Células',
      questions: { q1: { text: 'El ____ se divide.', answer: 'núcleo' } },
    },
    fr: {
      title: 'Cellules',
      questions: { q1: { text: 'Le ____ se divise.', answer: 'noyau' } },
    },
  };
  const keyQuestions = [{ id: 'q1', type: 'FIB' }];

  it('serves only the requested languages', () => {
    const served = servedTranslations({
      fullQuestions,
      translations,
      keyQuestions,
      studentsByLocale: { es: 1, so: 2 },
      quizLanguage: undefined,
      sessionBytes: servedByteLength,
    });
    expect(served).toEqual({
      publicQuestions: [
        {
          id: 'q1',
          type: 'FIB',
          text: 'The ____ divides.',
          localized: { es: { text: 'El ____ se divide.' } },
        },
      ],
      quizTitleLocalized: { es: 'Células' },
      localizedFibAnswers: { q1: { es: ['núcleo'] } },
      lenientFibLocales: ['es'],
    });
  });

  it('drops the language with the fewest students when the session is too large', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const served = servedTranslations({
      fullQuestions,
      translations,
      keyQuestions,
      studentsByLocale: { es: 3, fr: 1 },
      quizLanguage: undefined,
      sessionBytes: (next) =>
        Object.keys(next.quizTitleLocalized ?? {}).length > 1 ? 2 : 1,
      budget: 1,
    });
    expect(served?.quizTitleLocalized).toEqual({ es: 'Células' });
  });

  it('makes room for the read-aloud manifest before keeping a language', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const parts = estimateReadAloudPartCount(fullQuestions);
    const base = {
      fullQuestions,
      translations,
      keyQuestions,
      studentsByLocale: { es: 3, fr: 1 },
      quizLanguage: undefined,
      sessionBytes: () => 0,
      budget: readAloudManifestReserve(parts, 1),
    };
    expect(
      servedTranslations({ ...base, readAloudPlanned: true })
        ?.quizTitleLocalized
    ).toEqual({ es: 'Células' });
    expect(
      servedTranslations({ ...base, readAloudPlanned: false })
        ?.quizTitleLocalized
    ).toEqual({ es: 'Células', fr: 'Cellules' });
  });

  it('counts a part for each prompt and each answer label', () => {
    expect(
      estimateReadAloudPartCount([
        { id: 'a', choices: ['x', 'y'] },
        { id: 'b', matchingLeft: ['1'], matchingRight: ['2', '3'] },
      ])
    ).toBe(7);
    expect(readAloudManifestReserve(7, 2)).toBe(7 * 260 * 3);
  });

  it('serves nothing when no requested language has a translation', () => {
    expect(
      servedTranslations({
        fullQuestions,
        translations,
        keyQuestions,
        studentsByLocale: { so: 2 },
        quizLanguage: undefined,
        sessionBytes: servedByteLength,
      })
    ).toBeNull();
  });
});

describe('lenientLocalesFor', () => {
  it('leaves out the quiz’s own language', () => {
    expect(
      lenientLocalesFor({ q1: { 'es-MX': ['a'], en: ['b'], '*': ['c'] } }, '')
    ).toEqual(['es-MX']);
  });
});
