import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SCHUMANN_DISCOURSE_SEED,
  resolveBuildingContent,
} from './talkingToolData';

describe('SCHUMANN_DISCOURSE_SEED', () => {
  it('points every picture at a bundled file', () => {
    const urls = [
      ...SCHUMANN_DISCOURSE_SEED.starters,
      ...SCHUMANN_DISCOURSE_SEED.signals,
    ]
      .map((item) => item.imageUrl)
      .filter((u): u is string => Boolean(u));
    expect(urls).toHaveLength(7);
    for (const url of urls) {
      expect(existsSync(resolve(__dirname, '../public', `.${url}`))).toBe(true);
    }
  });
});

const set = { starters: [{ id: 's', text: 'x' }], signals: [] };

describe('resolveBuildingContent', () => {
  it('returns null with no sets', () => {
    expect(resolveBuildingContent(undefined, ['schumann'])).toBeNull();
  });

  it('matches a legacy stored key to the canonical building', () => {
    expect(
      resolveBuildingContent({ 'schumann-elementary': set }, ['schumann'])
    ).toEqual(set);
  });

  it('ignores buildings the teacher is not in', () => {
    expect(resolveBuildingContent({ schumann: set }, ['high'])).toBeNull();
  });

  it('skips an empty set', () => {
    expect(
      resolveBuildingContent({ schumann: { starters: [], signals: [] } }, [
        'schumann',
      ])
    ).toBeNull();
  });
});

describe('resolveBuildingContent with a partial set', () => {
  it('treats a missing array as empty instead of throwing', () => {
    const partial = {
      schumann: { starters: [{ id: 'a', text: 'Hi' }] },
    } as unknown as Parameters<typeof resolveBuildingContent>[0];
    expect(resolveBuildingContent(partial, ['schumann'])).toEqual({
      starters: [{ id: 'a', text: 'Hi' }],
      signals: [],
    });
  });
});

describe('resolveBuildingContent with its own categories', () => {
  it('returns a set that only holds Arts & Letters categories', () => {
    const categories = [
      { id: 'c', label: 'Listen', color: '#000000', icon: 'Ear', stems: [] },
    ];
    expect(
      resolveBuildingContent(
        { schumann: { starters: [], signals: [], categories } },
        ['schumann']
      )
    ).toEqual({ starters: [], signals: [], categories });
  });
});
