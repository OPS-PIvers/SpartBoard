import { describe, it, expect } from 'vitest';
import {
  orgIdFromKey,
  orgSubscriptionKey,
  shouldClearOnOrgKeyChange,
} from './orgSubscriptionKey';

describe('orgSubscriptionKey', () => {
  it('builds a composite key from the subscribe flag and orgId', () => {
    expect(orgSubscriptionKey(true, 'org-a')).toBe('true:org-a');
    expect(orgSubscriptionKey(false, null)).toBe('false:');
  });
});

describe('orgIdFromKey', () => {
  it('recovers the orgId component', () => {
    expect(orgIdFromKey('true:org-a')).toBe('org-a');
    expect(orgIdFromKey('false:')).toBe('');
  });

  it('preserves a colon inside the orgId itself', () => {
    expect(orgIdFromKey('true:weird:org')).toBe('weird:org');
  });
});

describe('shouldClearOnOrgKeyChange', () => {
  it('clears when the subscription turns off', () => {
    expect(shouldClearOnOrgKeyChange(false, null, 'true:org-a')).toBe(true);
  });

  it('does NOT clear when re-subscribing to the same org after being off', () => {
    expect(shouldClearOnOrgKeyChange(true, 'org-a', 'false:org-a')).toBe(false);
  });

  it('clears when staying subscribed but switching to a different org', () => {
    expect(shouldClearOnOrgKeyChange(true, 'org-b', 'true:org-a')).toBe(true);
  });

  it('does NOT clear when the key changes but the org stays the same', () => {
    expect(shouldClearOnOrgKeyChange(true, 'org-a', 'true:org-a')).toBe(false);
  });
});
