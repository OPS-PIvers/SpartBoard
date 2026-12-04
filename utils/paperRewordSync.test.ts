import { describe, it, expect } from 'vitest';
import { newlySkippedRewords } from './paperRewordSync';

describe('newlySkippedRewords', () => {
  it('announces a skipped question once per quiz', () => {
    const seen = new Map<string, Set<string>>();
    expect(newlySkippedRewords(seen, 'z1', ['q1'])).toEqual(['q1']);
    expect(newlySkippedRewords(seen, 'z1', ['q1'])).toEqual([]);
    expect(newlySkippedRewords(seen, 'z1', ['q1', 'q2'])).toEqual(['q2']);
    expect(newlySkippedRewords(seen, 'z2', ['q1'])).toEqual(['q1']);
  });
});
