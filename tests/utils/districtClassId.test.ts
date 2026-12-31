import { describe, it, expect } from 'vitest';
import * as mod from '@/functions/src/shared/districtClassId';

describe('districtClassId', () => {
  it('keeps Orono ids raw', () => {
    expect(mod.qualifyClassId('orono', 'sec-123')).toBe('sec-123');
    expect(mod.rawClassId('sec-123', 'orono')).toBe('sec-123');
  });

  it('keeps ids raw with an empty or missing orgId', () => {
    for (const orgId of ['', null, undefined]) {
      expect(mod.qualifyClassId(orgId, 'sec-123')).toBe('sec-123');
      expect(mod.rawClassId('sec-123', orgId)).toBe('sec-123');
    }
  });

  it('prefixes another district and strips it back', () => {
    expect(mod.qualifyClassId('acme', 'sec-123')).toBe('acme:sec-123');
    expect(mod.rawClassId('acme:sec-123', 'acme')).toBe('sec-123');
  });

  it('never prefixes twice', () => {
    expect(mod.qualifyClassId('acme', 'acme:sec-123')).toBe('acme:sec-123');
    expect(
      mod.qualifyClassId('acme', mod.qualifyClassId('acme', 'sec-123'))
    ).toBe('acme:sec-123');
  });

  it('leaves raw and other-district ids unchanged', () => {
    expect(mod.rawClassId('sec-123', 'acme')).toBe('sec-123');
    expect(mod.rawClassId('other:sec-123', 'acme')).toBe('other:sec-123');
  });

  it('never qualifies schoology:, classroom:, local: or roster: ids', () => {
    for (const id of ['schoology:42', 'classroom:7', 'local:3', 'roster:9']) {
      expect(mod.qualifyClassId('acme', id)).toBe(id);
      expect(mod.rawClassId(id, 'acme')).toBe(id);
    }
  });

  it('rejects an orgId with a colon', () => {
    expect(() => mod.qualifyClassId('a:b', 'x')).toThrow();
    expect(() => mod.rawClassId('x', 'a:b')).toThrow();
  });
});
