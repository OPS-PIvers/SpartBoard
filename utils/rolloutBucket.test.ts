import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { inRollout, rolloutBucket, rolloutLimit } from './rolloutBucket';
import * as server from '@/functions/src/rolloutBucket';

const emails = Array.from(
  { length: 2000 },
  (_, i) => `teacher.${i}@orono.k12.mn.us`
);

describe('rolloutBucket', () => {
  it('gives the same bucket every time, ignoring case and spaces', () => {
    expect(rolloutBucket('flag', ' A.B@X.org ')).toBe(
      rolloutBucket('flag', 'a.b@x.org')
    );
  });

  it('spreads teachers evenly across the 100 buckets', () => {
    const inQuarter = emails.filter((e) => inRollout('flag', e, 25)).length;
    expect(inQuarter / emails.length).toBeGreaterThan(0.22);
    expect(inQuarter / emails.length).toBeLessThan(0.28);
  });

  it('keeps everyone already in when the percent rises', () => {
    for (const e of emails.filter((x) => inRollout('flag', x, 5)))
      expect(inRollout('flag', e, 25)).toBe(true);
  });

  it('picks different teachers for different flags', () => {
    const a = emails.filter((e) => inRollout('flag-a', e, 10));
    const both = a.filter((e) => inRollout('flag-b', e, 10)).length;
    expect(both / a.length).toBeLessThan(0.2);
  });

  it('treats unset and 100 as everyone', () => {
    expect(rolloutLimit(undefined)).toBeNull();
    expect(rolloutLimit(100)).toBeNull();
    expect(rolloutLimit('25')).toBeNull();
    expect(rolloutLimit(25)).toBe(25);
    expect(inRollout('flag', null, undefined)).toBe(true);
    expect(inRollout('flag', null, 50)).toBe(false);
    expect(inRollout('flag', 'a@b.c', 0)).toBe(false);
  });

  it('matches the functions copy exactly', () => {
    for (const e of emails.slice(0, 200))
      expect(server.rolloutBucket('f', e)).toBe(rolloutBucket('f', e));
    const strip = (path: string) =>
      readFileSync(path, 'utf8').replace(/must match .*exactly/, '');
    expect(strip('functions/src/rolloutBucket.ts')).toBe(
      strip('utils/rolloutBucket.ts')
    );
  });
});
