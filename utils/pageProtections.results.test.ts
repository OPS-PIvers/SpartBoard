import { describe, expect, it } from 'vitest';
import { resultsRequireSchoolProfile } from '@/utils/pageProtections';

const focus = { requireSchoolProfile: true, tabWarningsEnabled: true };

describe('resultsRequireSchoolProfile', () => {
  it('follows the school profile rule of the work itself', () => {
    expect(resultsRequireSchoolProfile(focus)).toBe(true);
    expect(resultsRequireSchoolProfile({ tabWarningsEnabled: true })).toBe(
      false
    );
    expect(
      resultsRequireSchoolProfile({ ...focus, tabWarningsEnabled: false })
    ).toBe(false);
  });

  it('lets a per-student skip or a teacher any-browser pass through', () => {
    expect(
      resultsRequireSchoolProfile(focus, { skipSchoolProfile: true })
    ).toBe(false);
    expect(
      resultsRequireSchoolProfile(focus, undefined, { allowAnyBrowser: true })
    ).toBe(false);
  });
});
