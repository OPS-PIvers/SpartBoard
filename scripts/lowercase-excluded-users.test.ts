import { describe, expect, it } from 'vitest';
import {
  excludedUsersFix,
  lowercasedList,
  resolveProject,
} from './lowercase-excluded-users.mjs';

describe('lowercasedList', () => {
  it('trims, lower-cases, de-duplicates and drops non-strings', () => {
    expect(
      lowercasedList([' Sub@Orono.k12.mn.us ', 'sub@orono.k12.mn.us', 3, ''])
    ).toEqual(['sub@orono.k12.mn.us']);
  });

  it('returns null for a missing or non-array list', () => {
    expect(lowercasedList(undefined)).toBeNull();
    expect(lowercasedList(null)).toBeNull();
    expect(lowercasedList('a@b.c')).toBeNull();
  });
});

describe('excludedUsersFix', () => {
  it('returns the fixed list for a mixed-case entry', () => {
    expect(
      excludedUsersFix({ excludedUsers: ['a@b.org', 'Sub@B.org'] })
    ).toEqual(['a@b.org', 'sub@b.org']);
  });

  it('leaves an already lower-case list and a doc without one alone', () => {
    expect(excludedUsersFix({ excludedUsers: ['a@b.org'] })).toBeNull();
    expect(excludedUsersFix({ excludedUsers: [] })).toBeNull();
    expect(excludedUsersFix({ enabled: true })).toBeNull();
  });

  it('fixes a list that only holds duplicates or blanks', () => {
    expect(excludedUsersFix({ excludedUsers: ['a@b.org', 'a@b.org'] })).toEqual(
      ['a@b.org']
    );
    expect(excludedUsersFix({ excludedUsers: ['  '] })).toEqual([]);
  });
});

describe('resolveProject', () => {
  it('maps dev and prod to their project ids', () => {
    expect(resolveProject('dev', undefined)).toEqual({
      projectId: 'spartboard-dev',
    });
    expect(resolveProject('prod', 'spartboard')).toEqual({
      projectId: 'spartboard',
    });
  });

  it('refuses a missing project, a raw id and a clash with GOOGLE_CLOUD_PROJECT', () => {
    expect(resolveProject(null, undefined).error).toBeTruthy();
    expect(resolveProject('spartboard', undefined).error).toBeTruthy();
    expect(resolveProject('prod', 'spartboard-dev').error).toMatch(/refusing/);
  });
});
