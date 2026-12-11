import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTargetLookup } from './useTargetLookup';

vi.mock('@/hooks/useStandardsCatalog', () => ({
  useStandardsCatalog: () => ({
    benchmarks: [{ id: 'std-1', code: '8.2.1.1', text: 'Density' }],
  }),
}));
vi.mock('@/hooks/useLearningTargets', () => ({
  useLearningTargetSources: () => ({
    sources: [
      {
        kind: 'personal',
        name: 'Mine',
        list: {
          targets: [
            {
              id: 'lt-a',
              code: 'LT1',
              label: 'Measure',
              createdAt: 0,
              updatedAt: 0,
            },
            { id: 'lt-b', label: 'No code', createdAt: 0, updatedAt: 0 },
          ],
          updatedAt: 0,
        },
      },
      {
        kind: 'plc',
        ownerId: 'plc-1',
        name: 'Science PLC',
        list: {
          targets: [
            {
              id: 'plc-t',
              code: 'PLC1',
              label: 'Shared',
              createdAt: 0,
              updatedAt: 0,
            },
          ],
          updatedAt: 0,
        },
      },
    ],
    loading: false,
  }),
}));

describe('useTargetLookup', () => {
  it('labels standards, personal and PLC targets by code, never by id', () => {
    const { result } = renderHook(() => useTargetLookup());
    const lookup = result.current;
    expect(lookup('std-1')).toMatchObject({
      code: '8.2.1.1',
      kind: 'standard',
    });
    expect(lookup('lt-a')).toMatchObject({ code: 'LT1', kind: 'personal' });
    expect(lookup('lt-b')).toMatchObject({ code: 'No code', label: 'No code' });
    expect(lookup('plc-t')).toMatchObject({
      code: 'PLC1',
      kind: 'plc',
      ownerId: 'plc-1',
    });
    expect(lookup('missing')).toBeUndefined();
  });
});
