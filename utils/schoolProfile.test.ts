import { describe, expect, it, vi } from 'vitest';
import type { ExtensionStatus } from '@/components/tours/web/extensionClient';
import {
  browserName,
  checkSchoolProfile,
  schoolProfileState,
} from './schoolProfile';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const EDGE = `${CHROME} Edg/141.0.0.0`;
const SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const ready = (
  profile: 'staff' | 'other' | 'none',
  install?: 'policy' | 'user' | 'dev'
): ExtensionStatus => ({
  kind: 'ready',
  protocol: 15,
  version: '0.1.14',
  profile,
  ...(install ? { install } : {}),
});

describe('schoolProfileState', () => {
  it('passes any district-account profile, however the extension was added', () => {
    for (const install of ['policy', 'user', 'dev'] as const)
      expect(schoolProfileState(ready('staff', install), CHROME)).toBe('ok');
    expect(schoolProfileState(ready('staff'), CHROME)).toBe('ok');
  });

  it('fails Chrome with another profile or no extension', () => {
    expect(schoolProfileState(ready('other', 'user'), CHROME)).toBe(
      'wrong-profile'
    );
    expect(schoolProfileState(ready('none'), CHROME)).toBe('wrong-profile');
    expect(schoolProfileState({ kind: 'none' }, CHROME)).toBe('wrong-profile');
  });

  it('sends every other browser to Chrome', () => {
    expect(schoolProfileState({ kind: 'none' }, SAFARI)).toBe('other-browser');
    expect(schoolProfileState({ kind: 'none' }, EDGE)).toBe('other-browser');
  });
});

describe('checkSchoolProfile', () => {
  it('asks twice before believing silence', async () => {
    const ping = vi
      .fn<() => Promise<ExtensionStatus>>()
      .mockResolvedValueOnce({ kind: 'none' })
      .mockResolvedValueOnce(ready('staff', 'policy'));
    await expect(checkSchoolProfile(ping, CHROME)).resolves.toBe('ok');
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it('never asks outside Chrome', async () => {
    const ping = vi.fn<() => Promise<ExtensionStatus>>();
    await expect(checkSchoolProfile(ping, SAFARI)).resolves.toBe(
      'other-browser'
    );
    expect(ping).not.toHaveBeenCalled();
  });
});

describe('browserName', () => {
  it('names the browser for the cover', () => {
    expect(browserName(SAFARI)).toBe('Safari');
    expect(browserName(EDGE)).toBe('Edge');
    expect(browserName(CHROME)).toBe('Chrome');
    expect(browserName('curl/8')).toBeNull();
  });
});
