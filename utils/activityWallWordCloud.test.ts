import { describe, expect, it } from 'vitest';
import {
  WORD_CLOUD_MAX_WORDS,
  buildWordCloud,
  wordColor,
} from './activityWallWordCloud';

describe('buildWordCloud', () => {
  it('counts words, drops stop words, and normalizes weights', () => {
    const cloud = buildWordCloud([
      { content: 'the brave brave fox' },
      { content: 'fox' },
    ]);
    expect(cloud.map((entry) => entry.word)).toEqual(['brave', 'fox']);
    expect(cloud[0]).toMatchObject({ count: 2, weight: 1 });
    expect(cloud.some((entry) => entry.word === 'the')).toBe(false);
  });

  it('caps the cloud at 80 words', () => {
    const content = Array.from(
      { length: 120 },
      (_, i) => `word${'x'.repeat(i + 1)}`
    ).join(' ');
    expect(buildWordCloud([{ content }])).toHaveLength(WORD_CLOUD_MAX_WORDS);
  });
});

describe('buildWordCloud prototype-named words', () => {
  it('counts "constructor" like any other word', () => {
    const result = buildWordCloud([
      { content: 'constructor constructor class' },
    ]);
    expect(result.find((w) => w.word === 'constructor')).toMatchObject({
      count: 2,
      weight: 1,
    });
  });
});

describe('wordColor', () => {
  it('is deterministic per word', () => {
    expect(wordColor('fox')).toBe(wordColor('fox'));
    expect(wordColor('fox')).toMatch(/^hsl\(\d+, 65%, 38%\)$/);
  });
});

describe('buildWordCloud in other languages', () => {
  const words = (content: string) =>
    buildWordCloud([{ content }])
      .map((entry) => entry.word)
      .sort();

  it('keeps accented words whole', () => {
    expect(words('El niño café está')).toEqual(['café', 'el', 'está', 'niño']);
  });

  it('counts composed and decomposed accents as one word', () => {
    expect(
      buildWordCloud([{ content: 'café' }, { content: 'cafe\u0301' }])
    ).toMatchObject([{ word: 'café', count: 2 }]);
  });

  it('keeps words in other scripts', () => {
    expect(words('水 привет 日本')).toEqual(['привет', '日本', '水'].sort());
  });

  it('still skips single letters and parts of numbers', () => {
    expect(words("x 3rd b2b don't 'quoted'")).toEqual(["don't", 'quoted']);
  });
});
