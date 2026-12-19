import { describe, expect, it } from 'vitest';
import { districtPackageOrg } from './useDistrictPackage';

const base = {
  bypass: false,
  signedIn: true,
  isStudentRole: false,
  userTier: 'org' as const,
  orgId: 'district-b',
  membershipResolved: true,
};

describe('districtPackageOrg', () => {
  it('never reads a package for Orono staff, Orono members or students', () => {
    expect(districtPackageOrg({ ...base, userTier: 'internal' })).toBeNull();
    expect(
      districtPackageOrg({ ...base, userTier: 'internal', orgId: null })
    ).toBeNull();
    expect(districtPackageOrg({ ...base, orgId: 'orono' })).toBeNull();
    expect(districtPackageOrg({ ...base, isStudentRole: true })).toBeNull();
    expect(districtPackageOrg({ ...base, bypass: true })).toBeNull();
    expect(districtPackageOrg({ ...base, signedIn: false })).toBeNull();
  });

  it('changes nothing while membership is still loading', () => {
    expect(
      districtPackageOrg({ ...base, membershipResolved: false, orgId: null })
    ).toBeNull();
  });

  it("reads another district's doc", () => {
    expect(districtPackageOrg(base)).toBe('district-b');
  });

  it('leaves a user with no district to the existing tier gates', () => {
    expect(
      districtPackageOrg({ ...base, userTier: 'free', orgId: null })
    ).toBeNull();
  });
});
