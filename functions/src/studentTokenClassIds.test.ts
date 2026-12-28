import { describe, expect, it } from 'vitest';
import {
  STUDENT_CLAIMS_MAX_BYTES,
  expandTokenClassIds,
  rawTokenClassIds,
} from './studentTokenClassIds';

const base = { studentRole: true, orgId: 'lakeview', sso: true };

describe('expandTokenClassIds', () => {
  it('returns Orono ids unchanged, in order, duplicates and all', () => {
    const ids = ['B', 'A', 'B', 'schoology:1'];
    expect(expandTokenClassIds('orono', ids, base)).toEqual(ids);
  });

  it('returns ids unchanged when the org is unknown', () => {
    for (const orgId of ['', null, undefined]) {
      expect(expandTokenClassIds(orgId, ['A'], base)).toEqual(['A']);
    }
  });

  it('carries the raw and the qualified id outside Orono', () => {
    expect(expandTokenClassIds('lakeview', ['A', 'B'], base)).toEqual([
      'A',
      'B',
      'lakeview:A',
      'lakeview:B',
    ]);
  });

  it('never qualifies schoology or classroom ids', () => {
    expect(
      expandTokenClassIds('lakeview', ['schoology:9', 'classroom:7', 'A'], base)
    ).toEqual(['schoology:9', 'classroom:7', 'A', 'lakeview:A']);
  });

  it('reads an already qualified id as its raw id without doubling it', () => {
    expect(expandTokenClassIds('lakeview', ['lakeview:A', 'A'], base)).toEqual([
      'A',
      'lakeview:A',
    ]);
  });

  it('fits 20 qualified 36-character ids under a 5-character district code', () => {
    const ids = Array.from(
      { length: 20 },
      (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`
    );
    const shortBase = { ...base, orgId: 'lakev', firstName: 'Christopher' };
    const claimed = expandTokenClassIds('lakev', ids, shortBase);
    expect(claimed.filter((id) => id.startsWith('lakev:'))).toEqual(
      ids.map((id) => `lakev:${id}`)
    );
    expect(
      Buffer.byteLength(JSON.stringify({ ...shortBase, classIds: claimed }))
    ).toBeLessThanOrEqual(STUDENT_CLAIMS_MAX_BYTES);
  });

  it('never exceeds the claims cap under a longer code', () => {
    const ids = Array.from(
      { length: 20 },
      (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`
    );
    const claimed = expandTokenClassIds('lakeview', ids, base);
    expect(claimed.length).toBeLessThan(20);
    expect(claimed.every((id) => id.startsWith('lakeview:'))).toBe(true);
    expect(
      Buffer.byteLength(JSON.stringify({ ...base, classIds: claimed }))
    ).toBeLessThanOrEqual(STUDENT_CLAIMS_MAX_BYTES);
  });

  it('keeps every qualified id first and still adds a shorter raw id after a longer one did not fit', () => {
    const long = 'x'.repeat(200);
    const ids = [long, 'y'.repeat(300), 'S'];
    const claimed = expandTokenClassIds('lakeview', ids, base);
    expect(claimed).toEqual([long, 'S', ...ids.map((id) => `lakeview:${id}`)]);
    expect(
      Buffer.byteLength(JSON.stringify({ ...base, classIds: claimed }))
    ).toBeLessThanOrEqual(STUDENT_CLAIMS_MAX_BYTES);
  });

  it('fits a full 20-class claim with short section ids', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `sec-${i}`);
    expect(expandTokenClassIds('lakeview', ids, base)).toHaveLength(40);
  });
});

describe('rawTokenClassIds', () => {
  it('keeps Orono ids as they are', () => {
    expect(rawTokenClassIds('orono', ['A', 'A'])).toEqual(['A', 'A']);
  });

  it('folds the two forms back to one raw id outside Orono', () => {
    expect(
      rawTokenClassIds('lakeview', ['A', 'lakeview:A', 'B', 'other:C'])
    ).toEqual(['A', 'B', 'other:C']);
  });
});
