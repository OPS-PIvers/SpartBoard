import { describe, expect, it } from 'vitest';
import * as client from '@/functions/src/shared/supportStaff';

describe('support staff ids and school year', () => {
  it('rolls the school year over on 1 August, Central', () => {
    expect(client.schoolYearOf(Date.UTC(2026, 6, 31, 12))).toBe('2025-26');
    expect(client.schoolYearOf(Date.UTC(2026, 7, 1, 4))).toBe('2025-26');
    expect(client.schoolYearOf(Date.UTC(2026, 7, 1, 6))).toBe('2026-27');
    expect(client.schoolYearOf(Date.UTC(2027, 0, 15))).toBe('2026-27');
    expect(client.schoolYearOf(Date.UTC(2099, 8, 1))).toBe('2099-00');
  });

  it('lowercases emails and never puts a slash in an id', () => {
    expect(
      client.supportStaffGrantId('Pat.Staff@X.org', 't1', 'r/1', 's1')
    ).toBe('t1__r_1__s1__pat.staff@x.org');
    expect(client.supportAccommodationsId('s1', null)).toBe('s1___all');
    expect(client.supportAccommodationsId('s1', 'c1')).toBe('s1__c1');
    expect(client.supportStaffCaseloadId(' A@B.org ', 's1')).toBe(
      's1__a@b.org'
    );
  });
});
