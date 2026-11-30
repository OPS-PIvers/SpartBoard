import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => call }));
vi.mock('@/config/firebase', () => ({ functions: {} }));

import { useMyStudentVersions } from './useMyStudentVersions';

const served = { qa: { text: 'Mine', stimuli: [] } };

describe('useMyStudentVersions', () => {
  it('asks once the student joins a marked session, holding questions until it answers', async () => {
    call.mockResolvedValueOnce({ data: { versions: served } });
    const { result } = renderHook(() =>
      useMyStudentVersions('s1', true, 'uid')
    );
    expect(result.current.pending).toBe(true);
    await waitFor(() => expect(result.current.versions).toEqual(served));
    expect(result.current.pending).toBe(false);
  });

  it('never asks or holds back when the marker lands after the student joined (S18)', () => {
    call.mockClear();
    const { result, rerender } = renderHook(
      ({ marked }) => useMyStudentVersions('s2', marked, 'uid'),
      { initialProps: { marked: false } }
    );
    rerender({ marked: true });
    expect(result.current).toEqual({ versions: undefined, pending: false });
    expect(call).not.toHaveBeenCalled();
  });

  it('falls back to the class wording when the call fails', async () => {
    call.mockRejectedValueOnce(new Error('down'));
    const { result } = renderHook(() =>
      useMyStudentVersions('s3', true, 'uid')
    );
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.versions).toEqual({});
  });
});
