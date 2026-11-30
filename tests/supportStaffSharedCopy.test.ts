import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { writeGenerated } from './helpers/writeGenerated';
import * as client from '@/utils/supportStaff/contract';

const SOURCE = 'utils/supportStaff/contract.ts';
const FILE = resolve(process.cwd(), 'functions/src/supportStaff/shared.gen.ts');

const generated = () =>
  [
    '// Generated from utils/supportStaff/contract.ts by tests/supportStaffSharedCopy.test.ts; rerun it with UPDATE_SUPPORT_STAFF_SHARED_COPY=1.',
    readFileSync(resolve(process.cwd(), SOURCE), 'utf8'),
  ].join('\n');

describe('functions copy of the support staff contract', () => {
  it('matches utils/supportStaff/contract.ts (UPDATE_SUPPORT_STAFF_SHARED_COPY=1 rewrites it)', async () => {
    const text = generated();
    if (process.env.UPDATE_SUPPORT_STAFF_SHARED_COPY) {
      await writeGenerated(FILE, text);
      return;
    }
    const config = await resolveConfig(FILE);
    const expected = await format(text, { ...config, filepath: FILE });
    expect(readFileSync(FILE, 'utf8')).toBe(expected);
  });

  it('has no imports, so functions/ can compile it on its own', () => {
    expect(readFileSync(FILE, 'utf8')).not.toMatch(/^import /m);
  });
});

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
