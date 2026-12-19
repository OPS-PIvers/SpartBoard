import { describe, expect, it } from 'vitest';
import { serverTimestamp } from 'firebase/firestore';
import { toProgressDoc } from './progressWrite';

describe('toProgressDoc', () => {
  it('turns the server start marker into a server-timestamp sentinel', () => {
    const out = toProgressDoc({ attemptStartedAt: 'server', round: 1 });
    expect(out.attemptStartedAt).not.toBe('server');
    expect(
      (out.attemptStartedAt as ReturnType<typeof serverTimestamp>).isEqual(
        serverTimestamp()
      )
    ).toBe(true);
    expect(out.round).toBe(1);
  });

  it('leaves a payload without a start untouched', () => {
    expect(toProgressDoc({ round: 2 })).toEqual({ round: 2 });
  });
});
