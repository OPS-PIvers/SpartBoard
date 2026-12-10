import { describe, expect, it } from 'vitest';
import { testMemberName } from './testClassNames';

describe('testMemberName', () => {
  it('uses the memberNames entry when there is one', () => {
    expect(
      testMemberName(
        { 'a.b@x.invalid': { givenName: 'Amara', familyName: 'Peterson' } },
        'a.b@x.invalid'
      )
    ).toEqual({ givenName: 'Amara', familyName: 'Peterson' });
  });
  it('falls back to the email local-part', () => {
    expect(testMemberName(undefined, 'a.b@x.invalid')).toEqual({
      givenName: 'a.b',
      familyName: '',
    });
    expect(
      testMemberName({ 'a.b@x.invalid': { givenName: 7 } }, 'a.b@x.invalid')
    ).toEqual({
      givenName: 'a.b',
      familyName: '',
    });
  });
});
