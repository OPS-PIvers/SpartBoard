import { createHmac } from 'crypto';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLASSLINK_ORG_ID,
  computeStudentUid,
  computeTestStudentUid,
} from './classlinkShared';
import { OPERATOR_ORG_ID } from './authz';
import {
  ownerInStudentDistrict,
  reconcileRosterPinIndex,
} from './studentIdentity';

const SECRET = 'test-hmac-secret';
// HMAC-SHA256('sid:SID-1', SECRET), recorded from the formula before districts existed.
const GOLDEN_SID_1 =
  '14d3bd20231565b4111cb232c73c0d75094e3303bbae35fc3f30f2de1201f44d';
const hmac = (input: string, secret = SECRET) =>
  createHmac('sha256', secret).update(input).digest('hex');

describe('computeStudentUid: Orono uids never change', () => {
  it('matches a fixed uid recorded before districts were added', () => {
    expect(computeStudentUid('SID-1', SECRET, 'orono')).toBe(GOLDEN_SID_1);
  });

  it.each([
    'SID-1',
    '12345',
    'a1b2c3d4-0000-4000-8000-000000000000',
    'x:y',
    'test:kid@orono.k12.mn.us',
    '',
  ])('is HMAC("sid:" + %j) for Orono, byte for byte', (sid) => {
    expect(computeStudentUid(sid, SECRET, DEFAULT_CLASSLINK_ORG_ID)).toBe(
      hmac(`sid:${sid}`)
    );
  });

  it('keeps the Orono district id equal to the operator org', () => {
    expect(DEFAULT_CLASSLINK_ORG_ID).toBe(OPERATOR_ORG_ID);
  });

  it('keeps mock-class uids as HMAC("sid:test:" + email)', () => {
    expect(computeTestStudentUid('kid@orono.k12.mn.us', SECRET)).toBe(
      hmac('sid:test:kid@orono.k12.mn.us')
    );
  });
});

describe('computeStudentUid: other districts', () => {
  it('gives the same sourcedId a different uid in each district', () => {
    const orono = computeStudentUid('1001', SECRET, 'orono');
    const a = computeStudentUid('1001', SECRET, 'district-a');
    const b = computeStudentUid('1001', SECRET, 'district-b');
    expect(new Set([orono, a, b]).size).toBe(3);
    expect(a).toBe(hmac('org:district-a:sid:1001'));
  });

  it("can't be made to equal an Orono uid by an Orono sourcedId", () => {
    // An Orono input always starts "sid:", another district's always "org:".
    const other = computeStudentUid('1001', SECRET, 'test');
    expect(other).not.toBe(computeStudentUid('test:1001', SECRET, 'orono'));
    expect(other).not.toBe(computeTestStudentUid('1001', SECRET));
  });

  it.each(['', 'a:b', ':'])('refuses the district id %j', (org) => {
    expect(() => computeStudentUid('1001', SECRET, org)).toThrow(
      'invalid sourceOrgId'
    );
  });
});

describe('ownerInStudentDistrict', () => {
  it("keeps today's owner check for Orono and tokens with no district", () => {
    for (const owner of [null, 'orono', 'district-a']) {
      expect(ownerInStudentDistrict(owner, 'orono')).toBe(true);
      expect(ownerInStudentDistrict(owner, '')).toBe(true);
    }
  });

  it("counts only the student's own district's teachers elsewhere", () => {
    expect(ownerInStudentDistrict('district-a', 'district-a')).toBe(true);
    expect(ownerInStudentDistrict('orono', 'district-a')).toBe(false);
    expect(ownerInStudentDistrict(null, 'district-a')).toBe(false);
    expect(ownerInStudentDistrict('district-b', 'district-a')).toBe(false);
  });
});

describe('reconcileRosterPinIndex', () => {
  const run = async (sourceOrgId: string) => {
    const writes: Record<string, unknown>[] = [];
    const rosterRef = {
      collection: () => ({
        limit: () => ({ get: () => Promise.resolve({ docs: [] }) }),
        doc: (id: string) => ({ id }),
      }),
    };
    const db = {
      batch: () => ({
        delete: () => undefined,
        set: (_ref: unknown, payload: Record<string, unknown>) => {
          writes.push(payload);
        },
        commit: () => Promise.resolve(),
      }),
    };
    await reconcileRosterPinIndex(
      db as never,
      rosterRef as never,
      { classlinkClassId: 'C1', classlinkOrgId: 'orono' },
      [{ period: 'P1', pin: '123456', classlinkSourcedId: '1001' }],
      SECRET,
      sourceOrgId
    );
    return writes.map((w) => w.pseudonym);
  };

  it('mints the pseudonym in the district whose ClassLink listed the student', async () => {
    expect(await run('orono')).toEqual([hmac('sid:1001')]);
    expect(await run('district-a')).toEqual([hmac('org:district-a:sid:1001')]);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('every caller names the ClassLink district', () => {
  it('passes DEFAULT_CLASSLINK_ORG_ID or a resolved sourceOrgId', () => {
    const bad: string[] = [];
    for (const file of sourceFiles(__dirname)) {
      if (file.endsWith('classlinkShared.ts')) continue;
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/computeStudentUid\(([^;]*?)\)/g)) {
        const last = m[1].split(',').pop()?.trim() ?? '';
        if (!/^(DEFAULT_CLASSLINK_ORG_ID|[\w.]*sourceOrgId)$/.test(last)) {
          bad.push(`${file}: ${m[0]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
