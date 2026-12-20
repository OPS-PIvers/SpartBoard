import { describe, it, expect } from 'vitest';
import {
  byRawClassId,
  rawClassIdSet,
  sameClassId,
} from '@/utils/districtClassMatch';

describe('districtClassMatch', () => {
  it('matches a qualified id to its raw id for the issuing district only', () => {
    expect(sameClassId('lakeview:sec-1', 'sec-1', 'lakeview')).toBe(true);
    expect(sameClassId('other:sec-1', 'sec-1', 'lakeview')).toBe(false);
    expect(sameClassId('lakeview:sec-1', 'sec-1', null)).toBe(false);
  });

  it('keeps Orono ids exact', () => {
    expect(sameClassId('sec-1', 'sec-1', 'orono')).toBe(true);
    expect(sameClassId('sec-1', 'sec-2', 'orono')).toBe(false);
    expect([...rawClassIdSet(['sec-1', 'schoology:2'], 'orono')]).toEqual([
      'sec-1',
      'schoology:2',
    ]);
    expect(byRawClassId({ 'sec-1': 'P1' }, 'orono')).toEqual({ 'sec-1': 'P1' });
  });

  it('keys a record by raw id, preferring an exact raw key', () => {
    expect(
      byRawClassId(
        { 'sec-1': 'raw', 'lakeview:sec-1': 'qualified' },
        'lakeview'
      )
    ).toEqual({ 'sec-1': 'raw' });
    expect(byRawClassId({ 'lakeview:sec-1': 'P2' }, 'lakeview')).toEqual({
      'sec-1': 'P2',
    });
    expect(byRawClassId(undefined, 'lakeview')).toEqual({});
  });
});
