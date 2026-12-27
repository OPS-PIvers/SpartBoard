import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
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

  it('keeps the split when the updater runs twice', () => {
    const { result } = renderHook(() => useRosterRowsState(roster), {
      wrapper: StrictMode,
    });
    act(() => result.current.handleToggleLastNames());
    act(() => result.current.handleToggleLastNames());
    expect(result.current.rows[0]).toMatchObject({
      firstName: 'Ann',
      lastName: 'De La Cruz',
    });
  });

  it('keeps a split edited after an earlier round trip', () => {
    const { result } = renderHook(() => useRosterRowsState(roster));
    act(() => result.current.handleToggleLastNames());
    act(() => result.current.handleToggleLastNames());
    act(() =>
      result.current.updateRow('s1', {
        firstName: 'Mary Jo',
        lastName: 'Van Dyke',
      })
    );
    act(() => result.current.handleToggleLastNames());
    act(() => result.current.handleToggleLastNames());
    expect(result.current.rows[0]).toMatchObject({
      firstName: 'Mary Jo',
      lastName: 'Van Dyke',
    });
  });
});
