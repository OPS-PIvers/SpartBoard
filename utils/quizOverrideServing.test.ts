import { describe, it, expect } from 'vitest';
import * as sv from './quizOverrideServing';
import {
  serveQuestionSubset,
  applyHiddenOptions,
  applyTimeMultiplier,
  serveLocalizedQuestion,
  applyModifiedWording,
  applyModifiedRubric,
} from './quizOverrideServing';
import type { QuizPublicQuestion } from '@/types';

const q = (id: string, choices?: string[]): QuizPublicQuestion => ({
  id,
  type: 'MC',
  text: `Q ${id}`,
  timeLimit: 30,
  choices,
});

describe('serveQuestionSubset', () => {
  it('returns the full array unchanged when questionIds is undefined', () => {
    const all = [q('a'), q('b'), q('c')];
    expect(serveQuestionSubset(all, undefined)).toBe(all);
  });

  it('filters to only the served ids, preserving original order', () => {
    const all = [q('a'), q('b'), q('c')];
    expect(serveQuestionSubset(all, ['c', 'a']).map((x) => x.id)).toEqual([
      'a',
      'c',
    ]);
  });
});

describe('applyHiddenOptions', () => {
  it('returns the question unchanged with no hidden map', () => {
    const question = q('q1', ['A', 'B', 'C']);
    expect(applyHiddenOptions(question, undefined)).toBe(question);
  });

  it('returns the question unchanged when the question has no entry', () => {
    const question = q('q1', ['A', 'B', 'C']);
    expect(applyHiddenOptions(question, { q2: ['A'] })).toBe(question);
  });

  it('filters hidden option text out of choices', () => {
    const question = q('q1', ['A', 'B', 'C']);
    const result = applyHiddenOptions(question, { q1: ['B'] });
    expect(result.choices).toEqual(['A', 'C']);
  });

  it('never mutates the original question', () => {
    const question = q('q1', ['A', 'B']);
    applyHiddenOptions(question, { q1: ['A'] });
    expect(question.choices).toEqual(['A', 'B']);
  });
});

describe('applyTimeMultiplier', () => {
  it('leaves 0 (no limit) alone regardless of multiplier', () => {
    expect(applyTimeMultiplier(0, 2)).toBe(0);
    expect(applyTimeMultiplier(0, 'unlimited')).toBe(0);
  });

  it('multiplies by 1.5x and 2x, rounding', () => {
    expect(applyTimeMultiplier(30, 1.5)).toBe(45);
    expect(applyTimeMultiplier(31, 1.5)).toBe(47);
    expect(applyTimeMultiplier(30, 2)).toBe(60);
  });

  it('returns 0 for unlimited', () => {
    expect(applyTimeMultiplier(30, 'unlimited')).toBe(0);
  });

  it('returns the input unchanged when no multiplier is set', () => {
    expect(applyTimeMultiplier(30, undefined)).toBe(30);
  });
});

describe('serveLocalizedQuestion', () => {
  const localized = { es: { text: '¿Capital?' } };

  it('returns null when no locale is active', () => {
    expect(
      serveLocalizedQuestion({ ...q('a'), localized }, undefined)
    ).toBeNull();
  });

  it('returns null when the question carries nothing for that locale', () => {
    expect(serveLocalizedQuestion({ ...q('a'), localized }, 'so')).toBeNull();
  });

  it('returns the locale entry when present', () => {
    expect(serveLocalizedQuestion({ ...q('a'), localized }, 'es')).toEqual(
      localized.es
    );
  });

  it('falls back to English on an empty or whitespace stem (server parity)', () => {
    expect(
      serveLocalizedQuestion(
        { ...q('a'), localized: { es: { text: '' } } },
        'es'
      )
    ).toBeNull();
    expect(
      serveLocalizedQuestion(
        { ...q('a'), localized: { es: { text: '   ' } } },
        'es'
      )
    ).toBeNull();
  });

  it('falls back to English when the locale entry lacks the rubric snapshot', () => {
    const rubric = { id: 'r1', title: 'Essay', criteria: [] } as never;
    const question = {
      ...q('a'),
      type: 'FR',
      rubricSnapshot: rubric,
      localized: { es: { text: '¿Capital?' } },
    } as unknown as QuizPublicQuestion;
    expect(serveLocalizedQuestion(question, 'es')).toBeNull();
  });

  it('falls back to English when the locale entry lacks the placeholder', () => {
    const question = {
      ...q('a'),
      type: 'FR',
      placeholder: 'Type here',
      localized: { es: { text: '¿Capital?' } },
    } as unknown as QuizPublicQuestion;
    expect(serveLocalizedQuestion(question, 'es')).toBeNull();
  });

  it('serves a free-response locale entry that carries both', () => {
    const rubric = { id: 'r1', title: 'Ensayo', criteria: [] } as never;
    const entry = {
      text: '¿Capital?',
      placeholder: 'Escribe aquí',
      rubricSnapshot: rubric,
    };
    const question = {
      ...q('a'),
      type: 'FR',
      placeholder: 'Type here',
      rubricSnapshot: rubric,
      localized: { es: entry },
    } as unknown as QuizPublicQuestion;
    expect(serveLocalizedQuestion(question, 'es')).toEqual(entry);
  });

  it('serves a FIB stem now that FIB is translatable (PR4)', () => {
    expect(
      serveLocalizedQuestion({ ...q('a'), type: 'FIB', localized }, 'es')
    ).toEqual(localized.es);
  });

  it('falls back to English when the locale entry is missing the choices', () => {
    expect(
      serveLocalizedQuestion(
        { ...q('a', ['Paris', 'London']), localized },
        'es'
      )
    ).toBeNull();
  });

  it('serves a locale entry whose arrays are complete', () => {
    const entry = { text: '¿Capital?', choices: ['París', 'Londres'] };
    expect(
      serveLocalizedQuestion(
        { ...q('a', ['Paris', 'London']), localized: { es: entry } },
        'es'
      )
    ).toEqual(entry);
  });

  it('falls back when an ordering question has no localized items', () => {
    expect(
      serveLocalizedQuestion(
        {
          ...q('a'),
          type: 'Ordering',
          orderingItems: ['one', 'two'],
          localized,
        },
        'es'
      )
    ).toBeNull();
  });
});

describe('applyModifiedWording', () => {
  const base: QuizPublicQuestion = {
    ...q('1', ['A', 'B']),
    modifiedText: 'Easy Q 1',
    localized: { es: { text: 'P 1', choices: ['A', 'B'] } },
  };
  it('serves the modified prompt and keeps the choices', () => {
    const out = applyModifiedWording(base, 1);
    expect(out.text).toBe('Easy Q 1');
    expect(out.choices).toEqual(['A', 'B']);
    expect(out.localized?.es.text).toBe('Easy Q 1');
    expect(out.localized?.es.choices).toEqual(['A', 'B']);
  });
  it('keeps the original fill-in-the-blank when the blanks differ', () => {
    const fib: QuizPublicQuestion = {
      id: 'f',
      type: 'FIB',
      text: 'Roses are ___ and violets are ___.',
      timeLimit: 30,
    };
    expect(
      applyModifiedWording({ ...fib, modifiedText: 'Roses are ___.' }, 1).text
    ).toBe('Roses are ___ and violets are ___.');
    expect(
      applyModifiedWording(
        { ...fib, modifiedText: 'Roses: ___. Violets: ___.' },
        1
      ).text
    ).toBe('Roses: ___. Violets: ___.');
  });
  it('leaves the question alone when off or unwritten', () => {
    expect(applyModifiedWording(base, 0)).toBe(base);
    const plain = q('2');
    expect(applyModifiedWording(plain, 1)).toBe(plain);
  });
  it('serves the modified stimuli with or without modified wording', () => {
    const withStim: QuizPublicQuestion = {
      ...q('3'),
      stimulusIds: ['s1'],
      modifiedStimulusIds: ['s2'],
    };
    const onlyStim = applyModifiedWording(withStim, 1);
    expect(onlyStim.stimulusIds).toEqual(['s2']);
    expect(onlyStim.text).toBe('Q 3');
    const both = applyModifiedWording(
      { ...withStim, modifiedText: 'Easy Q 3' },
      1
    );
    expect(both.stimulusIds).toEqual(['s2']);
    expect(both.text).toBe('Easy Q 3');
    expect(applyModifiedWording(withStim, 0)).toBe(withStim);
    const textOnly = applyModifiedWording(
      { ...q('4'), stimulusIds: ['s1'], modifiedText: 'Easy' },
      1
    );
    expect(textOnly.stimulusIds).toEqual(['s1']);
  });
});

describe('applyModifiedRubric', () => {
  const rubric = (id: string) => ({
    id,
    title: id,
    createdAt: 0,
    updatedAt: 0,
    criteria: [],
  });
  const base: QuizPublicQuestion = {
    id: 'w',
    type: 'free-response',
    text: 'Explain.',
    timeLimit: 0,
    rubricSnapshot: rubric('main'),
    modifiedRubricSnapshot: rubric('mod'),
    localized: { es: { text: 'Explica.', rubricSnapshot: rubric('main-es') } },
  };
  it('serves the modified rubric in every language', () => {
    const out = applyModifiedRubric(base, 1);
    expect(out.rubricSnapshot?.id).toBe('mod');
    expect(out.localized?.es.rubricSnapshot?.id).toBe('mod');
    expect(out.text).toBe('Explain.');
  });
  it('keeps the main rubric when off or when there is none to replace', () => {
    expect(applyModifiedRubric(base, 0)).toBe(base);
    const noMain = { ...base, rubricSnapshot: undefined };
    expect(applyModifiedRubric(noMain, 1)).toBe(noMain);
  });
});

describe('applyStudentVersion', () => {
  const base: QuizPublicQuestion = {
    ...q('qa'),
    text: 'Original words',
    modifiedText: 'Teacher modified',
    stimulusIds: ['s1'],
    promptAudio: { driveFileId: 'a', durationSec: 3, mimeType: 'audio/mpeg' },
    localized: { es: { text: 'Palabras' } },
  };

  it('replaces wording, stimuli and drops the original recording', () => {
    const out = sv.applyStudentVersion(base, {
      qa: {
        text: 'Easier words',
        stimuli: [{ id: 'v1', type: 'image', url: 'https://img' }],
      },
    });
    expect(out.text).toBe('Easier words');
    expect(out.stimulusIds).toEqual(['v1']);
    expect(out.promptAudio).toBeUndefined();
    expect(out.localized?.es?.text).toBe('Easier words');
  });

  it('sits over the teacher modified wording', () => {
    const modified = sv.applyModifiedWording(base, 1);
    expect(
      sv.applyStudentVersion(modified, { qa: { text: 'Mine', stimuli: [] } })
        .text
    ).toBe('Mine');
    expect(sv.applyStudentVersion(modified, undefined).text).toBe(
      'Teacher modified'
    );
  });

  it('keeps the wording when only stimuli change, and other questions untouched', () => {
    const served = {
      qa: {
        text: null,
        stimuli: [{ id: 'v1', type: 'text' as const, url: '', text: 'P' }],
      },
    };
    expect(sv.applyStudentVersion(base, served).text).toBe('Original words');
    expect(sv.applyStudentVersion({ ...base, id: 'qb' }, served)).toEqual({
      ...base,
      id: 'qb',
    });
    expect(sv.withStudentVersionStimuli([], served)).toEqual([
      { id: 'v1', type: 'text', url: '', label: '', text: 'P' },
    ]);
  });

  it('keeps the stored size of a student version picture', () => {
    const picture = { id: 'v2', type: 'image' as const, url: 'https://x/a' };
    expect(
      sv.withStudentVersionStimuli([], {
        qa: { text: 'x', stimuli: [{ ...picture, width: 800, height: 600 }] },
        qb: { text: 'y', stimuli: [picture] },
      })
    ).toEqual([
      { ...picture, label: '', width: 800, height: 600 },
      { ...picture, label: '' },
    ]);
  });

  it('refuses fill in the blank wording with a different number of blanks', () => {
    const fib = { ...base, type: 'FIB' as const, text: 'A ___ b' };
    expect(
      sv.applyStudentVersion(fib, { qa: { text: 'No blanks', stimuli: [] } })
        .text
    ).toBe('A ___ b');
  });
});
