import { describe, expect, it } from 'vitest';
import { releasedUnheard } from './pointerRelease';

describe('missed mouse release', () => {
  it('ends a mouse drag once no button is held', () => {
    expect(releasedUnheard({ pointerType: 'mouse', buttons: 0 })).toBe(true);
    expect(releasedUnheard({ pointerType: 'mouse', buttons: 1 })).toBe(false);
  });

  it('leaves pen and touch drags to their own release', () => {
    expect(releasedUnheard({ pointerType: 'touch', buttons: 0 })).toBe(false);
    expect(releasedUnheard({ pointerType: 'pen', buttons: 0 })).toBe(false);
  });
});
