import { describe, it, expect } from 'vitest';
import { emailDomain, tallyMembers, parseArgs } from './recount-org-members';

describe('emailDomain', () => {
  it('returns lowercase domain with no leading @', () => {
    expect(emailDomain('Paul.Ivers@Orono.K12.MN.US')).toBe('orono.k12.mn.us');
  });

  it('returns empty string for a missing @', () => {
    expect(emailDomain('no-at-sign')).toBe('');
  });

  it('takes the portion after the last @ (defensive against multi-@ inputs)', () => {
    expect(emailDomain('a@b@example.com')).toBe('example.com');
  });

  it('trims incidental whitespace around the domain (parity with the CF trigger)', () => {
    expect(emailDomain('teacher@ orono.k12.mn.us')).toBe('orono.k12.mn.us');
    expect(emailDomain('teacher@orono.k12.mn.us ')).toBe('orono.k12.mn.us');
  });
});

describe('tallyMembers', () => {
  it('counts org total, per-building, and per-domain buckets', () => {
    const members = [
      { email: 'a@orono.k12.mn.us', buildingIds: ['hs'], status: 'active' },
      {
        email: 'b@orono.k12.mn.us',
        buildingIds: ['hs', 'ms'],
        status: 'active',
      },
      { email: 'c@other.org', buildingIds: [], status: 'active' },
    ];
    const { orgTotal, byBuilding, byDomain } = tallyMembers(members, false);
    expect(orgTotal).toBe(3);
    expect(byBuilding.get('hs')).toBe(2);
    expect(byBuilding.get('ms')).toBe(1);
    expect(byDomain.get('orono.k12.mn.us')).toBe(2);
    expect(byDomain.get('other.org')).toBe(1);
  });

  it('buckets a whitespace-polluted email the same as a clean one', () => {
    const members = [
      { email: 'a@orono.k12.mn.us', buildingIds: [], status: 'active' },
      { email: 'b@ orono.k12.mn.us', buildingIds: [], status: 'active' },
    ];
    const { byDomain } = tallyMembers(members, false);
    expect(byDomain.get('orono.k12.mn.us')).toBe(2);
    expect(byDomain.size).toBe(1);
  });

  it('ignores non-string / empty building ids and members with no email', () => {
    const members = [
      { buildingIds: ['', 42, null, 'hs'], status: 'active' },
      { email: 42, buildingIds: [], status: 'active' },
    ];
    const { orgTotal, byBuilding, byDomain } = tallyMembers(members, false);
    expect(orgTotal).toBe(2);
    expect(byBuilding.get('hs')).toBe(1);
    expect(byDomain.size).toBe(0);
  });
});

describe('tallyMembers member status', () => {
  it('counts only active members; invited, inactive and missing status are skipped', () => {
    const members = [
      { email: 'a@orono.k12.mn.us', buildingIds: ['hs'], status: 'active' },
      { email: 'b@orono.k12.mn.us', buildingIds: ['hs'], status: 'invited' },
      { email: 'c@orono.k12.mn.us', buildingIds: ['ms'], status: 'inactive' },
      { email: 'd@orono.k12.mn.us', buildingIds: ['ms'] },
    ];
    const { orgTotal, byBuilding, byDomain } = tallyMembers(members, false);
    expect(orgTotal).toBe(1);
    expect(byBuilding.get('hs')).toBe(1);
    expect(byBuilding.has('ms')).toBe(false);
    expect(byDomain.get('orono.k12.mn.us')).toBe(1);
  });
});

describe('parseArgs', () => {
  it('defaults to org "orono", no dry-run, no verbose', () => {
    expect(parseArgs([])).toEqual({
      dryRun: false,
      orgId: 'orono',
      verbose: false,
      help: false,
    });
  });

  it('parses --dry-run, --org, and --verbose', () => {
    expect(parseArgs(['--dry-run', '--org', 'other-org', '--verbose'])).toEqual(
      {
        dryRun: true,
        orgId: 'other-org',
        verbose: true,
        help: false,
      }
    );
  });
});
