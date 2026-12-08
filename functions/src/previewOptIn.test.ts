import { describe, it, expect, vi } from 'vitest';

vi.mock('./functionsInit', () => ({}));

import {
  MAX_OPT_IN_BETA_USERS,
  optInOpen,
  parseOptInRequest,
  planOptIn,
} from './previewOptIn';

const open = (extra: Record<string, unknown> = {}) => ({
  featureId: 'scoreboard-custom-points',
  enabled: true,
  accessLevel: 'beta',
  userOptIn: true,
  betaUsers: ['a@x.org'],
  ...extra,
});

describe('parseOptInRequest', () => {
  it('accepts a feature id and a boolean', () => {
    expect(parseOptInRequest({ featureId: 'quiz', optIn: true })).toEqual({
      featureId: 'quiz',
      optIn: true,
    });
  });
  it.each([
    [{ featureId: '../admins', optIn: true }],
    [{ featureId: 'a/b', optIn: true }],
    [{ featureId: '', optIn: true }],
    [{ featureId: 'quiz', optIn: 'yes' }],
    [null],
  ])('rejects %j', (data) => {
    expect(() => parseOptInRequest(data)).toThrow();
  });
});

describe('optInOpen', () => {
  it('needs the admin switch, enabled, Beta level and not graduated', () => {
    expect(optInOpen(open())).toBe(true);
    expect(optInOpen(open({ userOptIn: false }))).toBe(false);
    expect(optInOpen(open({ userOptIn: undefined }))).toBe(false);
    expect(optInOpen(open({ enabled: false }))).toBe(false);
    expect(optInOpen(open({ accessLevel: 'admin' }))).toBe(false);
    expect(optInOpen(open({ accessLevel: 'public' }))).toBe(false);
    expect(optInOpen(open({ graduated: true }))).toBe(false);
    expect(optInOpen(undefined)).toBe(false);
  });
});

describe('planOptIn', () => {
  it('adds only the caller, lowercased', () => {
    expect(planOptIn(open(), 'me@x.org', true)).toEqual({
      kind: 'write',
      betaUsers: ['a@x.org', 'me@x.org'],
    });
  });
  it('removes only the caller, any case', () => {
    expect(
      planOptIn(
        open({ betaUsers: ['a@x.org', ' Me@X.org'] }),
        'me@x.org',
        false
      )
    ).toEqual({ kind: 'write', betaUsers: ['a@x.org'] });
  });
  it('leaves a list that already matches alone', () => {
    expect(
      planOptIn(open({ betaUsers: ['ME@x.org'] }), 'me@x.org', true).kind
    ).toBe('unchanged');
    expect(planOptIn(open(), 'me@x.org', false).kind).toBe('unchanged');
  });
  it('refuses an excluded person', () => {
    const plan = planOptIn(
      open({ excludedUsers: ['Me@x.org'] }),
      'me@x.org',
      true
    );
    expect(plan).toMatchObject({ kind: 'deny', code: 'permission-denied' });
  });
  it('lets an excluded person leave', () => {
    expect(
      planOptIn(
        open({ betaUsers: ['me@x.org'], excludedUsers: ['me@x.org'] }),
        'me@x.org',
        false
      )
    ).toEqual({ kind: 'write', betaUsers: [] });
  });
  it('refuses both ways when opt-in is off', () => {
    for (const optIn of [true, false])
      expect(
        planOptIn(
          open({ userOptIn: false, betaUsers: ['me@x.org'] }),
          'me@x.org',
          optIn
        )
      ).toMatchObject({ kind: 'deny', code: 'failed-precondition' });
  });
  it('refuses a missing doc', () => {
    expect(planOptIn(undefined, 'me@x.org', true).kind).toBe('deny');
  });
  it('caps the list', () => {
    const full = Array.from(
      { length: MAX_OPT_IN_BETA_USERS },
      (_, i) => `t${i}@x.org`
    );
    expect(
      planOptIn(open({ betaUsers: full }), 'me@x.org', true)
    ).toMatchObject({ kind: 'deny', code: 'resource-exhausted' });
  });
  it('drops non-string junk it never wrote', () => {
    expect(
      planOptIn(open({ betaUsers: ['a@x.org', 7, null] }), 'me@x.org', true)
    ).toEqual({ kind: 'write', betaUsers: ['a@x.org', 'me@x.org'] });
  });
});
