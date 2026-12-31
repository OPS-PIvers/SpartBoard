import { describe, expect, it } from 'vitest';
import {
  calcForLevel,
  compactLevel2,
  hasLevel2Version,
  hasModifiedVersion,
  modificationLevelFields,
  modificationLevelOf,
  modifiedPartsFor,
  modifiedTextFor,
  servedLevelOf,
  withModificationLevel,
  type LevelledQuestion,
} from '@/functions/src/shared/quizModificationLevels';

type Q = LevelledQuestion<string, { total: number }> & {
  id: string;
  text: string;
};

const l1: Q = {
  id: 'q1',
  text: 'Original',
  modifiedText: 'L1 words',
  modifiedStimulusIds: ['s1'],
  modifiedPromptAudio: 'l1.webm',
  modifiedRubricSnapshot: { total: 4 },
  modifiedRubricId: 'r1',
  calc: { modifiedAnswer: '7' },
};

describe('modificationLevelOf', () => {
  it('reads 0 without modified questions, even with a stray level', () => {
    expect(modificationLevelOf(undefined)).toBe(0);
    expect(modificationLevelOf({ modificationLevel: 2 })).toBe(0);
  });
  it('reads saved "on" settings as Level 1', () => {
    expect(modificationLevelOf({ modifiedQuestions: true })).toBe(1);
    expect(
      modificationLevelOf({ modifiedQuestions: true, modificationLevel: 1 })
    ).toBe(1);
  });
  it('reads Level 2', () => {
    expect(
      modificationLevelOf({ modifiedQuestions: true, modificationLevel: 2 })
    ).toBe(2);
  });
  it('round-trips through modificationLevelFields', () => {
    for (const level of [0, 1, 2] as const)
      expect(modificationLevelOf(modificationLevelFields(level))).toBe(level);
    expect(modificationLevelFields(2)).toEqual({
      modifiedQuestions: true,
      modificationLevel: 2,
    });
  });
});

describe('modifiedPartsFor', () => {
  it('gives Level 1 its flat fields', () => {
    expect(modifiedPartsFor(l1, 1)).toEqual({
      text: 'L1 words',
      stimulusIds: ['s1'],
      promptAudio: 'l1.webm',
      answer: '7',
      rubricSnapshot: { total: 4 },
      rubricId: 'r1',
    });
  });

  it('falls Level 2 back to Level 1 whole when Level 2 is unwritten', () => {
    expect(modifiedPartsFor(l1, 2)).toEqual(modifiedPartsFor(l1, 1));
  });

  it('falls back to nothing when neither level is written', () => {
    const plain: Q = { id: 'q', text: 'x' };
    expect(modifiedPartsFor(plain, 1)).toEqual({});
    expect(modifiedPartsFor(plain, 2)).toEqual({});
  });

  it('keeps Level 1 stimuli and rubric when Level 2 changes only the wording', () => {
    const q: Q = { ...l1, modifiedLevel2: { text: 'L2 words' } };
    expect(modifiedPartsFor(q, 2)).toEqual({
      text: 'L2 words',
      stimulusIds: ['s1'],
      rubricSnapshot: { total: 4 },
      rubricId: 'r1',
    });
  });

  it('keeps the wording with its recording and typed answer as one part', () => {
    const q: Q = {
      ...l1,
      modifiedLevel2: { text: 'L2 words', promptAudio: 'l2.webm', answer: '9' },
    };
    expect(modifiedPartsFor(q, 2)).toMatchObject({
      text: 'L2 words',
      promptAudio: 'l2.webm',
      answer: '9',
    });
  });

  it('owns the prompt with a recording alone', () => {
    const q: Q = { ...l1, modifiedLevel2: { promptAudio: 'l2.webm' } };
    const parts = modifiedPartsFor(q, 2);
    expect(parts.promptAudio).toBe('l2.webm');
    expect(parts.text).toBeUndefined();
    expect(parts.answer).toBeUndefined();
  });

  it('keeps Level 1 wording when Level 2 changes only stimuli', () => {
    const q: Q = { ...l1, modifiedLevel2: { stimulusIds: ['s2'] } };
    expect(modifiedPartsFor(q, 2)).toEqual({
      ...modifiedPartsFor(l1, 1),
      stimulusIds: ['s2'],
    });
  });

  it('keeps Level 1 wording and stimuli when Level 2 changes only the rubric', () => {
    const q: Q = {
      ...l1,
      modifiedLevel2: { rubricSnapshot: { total: 4 }, rubricId: 'r2' },
    };
    expect(modifiedPartsFor(q, 2)).toMatchObject({
      text: 'L1 words',
      stimulusIds: ['s1'],
      rubricId: 'r2',
    });
  });

  it('treats blank Level 2 wording and empty stimuli as unwritten', () => {
    const q: Q = { ...l1, modifiedLevel2: { text: '  ', stimulusIds: [] } };
    expect(modifiedPartsFor(q, 2)).toEqual(modifiedPartsFor(l1, 1));
  });

  it('serves Level 2 parts on a question with no Level 1', () => {
    const q: Q = {
      id: 'q',
      text: 'x',
      modifiedLevel2: { text: 'L2 only', stimulusIds: ['s2'] },
    };
    expect(modifiedPartsFor(q, 1)).toEqual({});
    expect(modifiedPartsFor(q, 2)).toEqual({
      text: 'L2 only',
      stimulusIds: ['s2'],
    });
  });
});

describe('withModificationLevel', () => {
  it('leaves the question alone at 0 and 1', () => {
    const q: Q = { ...l1, modifiedLevel2: { text: 'L2' } };
    expect(withModificationLevel(q, 0)).toBe(q);
    expect(withModificationLevel(q, 1)).toBe(q);
  });

  it('puts Level 2 on the flat fields and drops the nested copy', () => {
    const q: Q = {
      ...l1,
      modifiedLevel2: { text: 'L2', answer: '9', stimulusIds: ['s2'] },
    };
    const out = withModificationLevel(q, 2);
    expect(out.modifiedText).toBe('L2');
    expect(out.modifiedStimulusIds).toEqual(['s2']);
    expect(out.calc?.modifiedAnswer).toBe('9');
    expect(out.modifiedPromptAudio).toBeUndefined();
    expect(out.modifiedRubricId).toBe('r1');
    expect(out.modifiedLevel2).toBeUndefined();
  });

  it('drops Level 1 typed answer when Level 2 wording has none', () => {
    const q: Q = { ...l1, modifiedLevel2: { text: 'L2' } };
    expect(withModificationLevel(q, 2).calc).toEqual({});
  });
});

describe('calcForLevel', () => {
  it('grades Level 2 with level2Answer and Level 1 with modifiedAnswer', () => {
    const calc = { modifiedAnswer: '7', level2Answer: '9', expr: 'a+b' };
    expect(calcForLevel(calc, 1)).toBe(calc);
    expect(calcForLevel(calc, 2)).toEqual({ modifiedAnswer: '9', expr: 'a+b' });
    expect(calcForLevel({ modifiedAnswer: '7' }, 2)).toEqual({});
  });
});

describe('helpers', () => {
  it('compacts empty Level 2 parts', () => {
    expect(compactLevel2({ text: '', stimulusIds: [] })).toBeUndefined();
    expect(compactLevel2({ text: 'x', stimulusIds: [] })).toEqual({
      text: 'x',
    });
  });

  it('knows when a question has a Level 2 or any Modified version', () => {
    expect(hasLevel2Version(l1)).toBe(false);
    expect(hasModifiedVersion(l1)).toBe(true);
    const only2: Q = { id: 'q', text: 'x', modifiedLevel2: { text: 'L2' } };
    expect(hasLevel2Version(only2)).toBe(true);
    expect(hasModifiedVersion(only2)).toBe(true);
    expect(hasModifiedVersion({ modifiedLevel2: { answer: '3' } })).toBe(false);
  });

  it('gives each level its wording', () => {
    const q: Q = { ...l1, modifiedLevel2: { text: 'L2' } };
    expect(modifiedTextFor(q, 0)).toBeUndefined();
    expect(modifiedTextFor(q, 1)).toBe('L1 words');
    expect(modifiedTextFor(q, 2)).toBe('L2');
    expect(modifiedTextFor(l1, 2)).toBe('L1 words');
  });
});

describe('servedLevelOf', () => {
  const l2 = { modifiedQuestions: true, modificationLevel: 2 };
  it('prefers the level saved on the response', () => {
    expect(servedLevelOf({ modificationLevel: 1 }, l2)).toBe(1);
    expect(servedLevelOf({ modificationLevel: 0 }, l2)).toBe(0);
  });
  it('falls back to the override for an older response', () => {
    expect(servedLevelOf({}, l2)).toBe(2);
    expect(servedLevelOf(undefined, { modifiedQuestions: true })).toBe(1);
    expect(servedLevelOf({ modificationLevel: 'x' }, undefined)).toBe(0);
  });
});
