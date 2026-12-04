import { describe, expect, it } from 'vitest';
import { presetSubEmailSet } from './usePresetSubEmails';

describe('presetSubEmailSet', () => {
  it('merges every building, trimmed and lowercased', () => {
    const set = presetSubEmailSet([
      { emails: [' OHSSub@orono.k12.mn.us', 'sub1@orono.k12.mn.us'] },
      { emails: ['sub1@orono.k12.mn.us', '   ', 42] },
      {},
    ]);
    expect([...set].sort()).toEqual([
      'ohssub@orono.k12.mn.us',
      'sub1@orono.k12.mn.us',
    ]);
  });
});
