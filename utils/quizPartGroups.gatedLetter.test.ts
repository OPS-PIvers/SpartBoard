import { describe, expect, it } from 'vitest';
import { gatedPartLetter } from './quizPartGroups';

const a = { id: 'a', type: 'MC' as const, partGroup: 'g' };
const b = { id: 'b', type: 'MC' as const, partGroup: 'g', needsPartA: true };

describe('gatedPartLetter', () => {
  it('names the part that needs Part A', () => {
    expect(gatedPartLetter(b, [a, b])).toBe('B');
  });

  it('is empty for Part A and for a part without the rule', () => {
    const free = { ...b, needsPartA: undefined };
    expect(gatedPartLetter(a, [a, b])).toBeUndefined();
    expect(gatedPartLetter(free, [a, free])).toBeUndefined();
  });
});
