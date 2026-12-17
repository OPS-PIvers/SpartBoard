import { describe, it, expect } from 'vitest';
import { resolveBuildingContent } from './talkingToolData';

const set = { starters: [{ id: 's', text: 'x' }], signals: [] };

describe('resolveBuildingContent', () => {
  it('returns null with no sets', () => {
    expect(resolveBuildingContent(undefined, ['schumann'])).toBeNull();
  });

  it('matches a legacy stored key to the canonical building', () => {
    expect(
      resolveBuildingContent({ 'schumann-elementary': set }, ['schumann'])
    ).toBe(set);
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
