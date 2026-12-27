import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ClassRoster } from '@/types';
import { useRosterRowsState } from '@/components/classes/useRosterRowsState';

const roster = {
  id: 'r1',
  name: 'Period 1',
  students: [{ id: 's1', firstName: 'Ann', lastName: 'De La Cruz', pin: '1' }],
} as ClassRoster;

describe('useRosterRowsState last name toggle', () => {
  it('keeps a multi word last name after off then on', () => {
    const { result } = renderHook(() => useRosterRowsState(roster));
    act(() => result.current.handleToggleLastNames());
    act(() => result.current.handleToggleLastNames());
    expect(result.current.rows[0]).toMatchObject({
      firstName: 'Ann',
      lastName: 'De La Cruz',
    });
  });

  it('splits a name edited while the column is off', () => {
    const { result } = renderHook(() => useRosterRowsState(roster));
    act(() => result.current.handleToggleLastNames());
    act(() => result.current.updateRow('s1', { firstName: 'Ann Lee' }));
    act(() => result.current.handleToggleLastNames());
    expect(result.current.rows[0]).toMatchObject({
      firstName: 'Ann',
      lastName: 'Lee',
    });
  });
});
