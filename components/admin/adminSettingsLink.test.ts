import { afterEach, describe, expect, it } from 'vitest';
import {
  adminSettingsHref,
  clearAdminTabParam,
  readAdminTabParam,
} from './adminSettingsLink';

describe('adminSettingsLink', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('round-trips the Playground tab', () => {
    const href = adminSettingsHref('playground');
    expect(readAdminTabParam(new URL(href, 'https://x').search)).toBe(
      'playground'
    );
  });

  it('ignores tabs a link may not open', () => {
    expect(readAdminTabParam('?admin-tab=users')).toBeNull();
    expect(readAdminTabParam('')).toBeNull();
  });

  it('clears only its own param', () => {
    window.history.replaceState(null, '', '/?admin-tab=playground&x=1#h');
    clearAdminTabParam();
    expect(window.location.search).toBe('?x=1');
    expect(window.location.hash).toBe('#h');
  });
});
