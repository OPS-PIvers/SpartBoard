import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { usePaperRosterIds } from './usePaperRosterIds';

const getPaperBatch = vi.fn();
vi.mock('@/utils/paperBatchStore', () => ({
  getPaperBatch: (...args: unknown[]) => getPaperBatch(...args) as unknown,
}));

const assignments = [
  { id: 'A1', paper: true, paperBatchId: 'b1' },
  { id: 'A2', paperBatchId: 'b2' },
];

describe('usePaperRosterIds', () => {
  it('reads the printed stack’s classes on a paper assignment’s Results', async () => {
    getPaperBatch.mockResolvedValue({ rosterIds: ['r-1', 'r-2'] });
    const { result } = renderHook(() =>
      usePaperRosterIds(
        'u1',
        { view: 'results', activeAssignmentId: 'A1' },
        assignments
      )
    );
    await waitFor(() => expect(result.current).toEqual(['r-1', 'r-2']));
    expect(getPaperBatch).toHaveBeenCalledWith('u1', 'b1');
  });

  it('reads nothing for a device assignment or another view', () => {
    getPaperBatch.mockClear();
    renderHook(() =>
      usePaperRosterIds(
        'u1',
        { view: 'results', activeAssignmentId: 'A2' },
        assignments
      )
    );
    renderHook(() =>
      usePaperRosterIds(
        'u1',
        { view: 'manager', activeAssignmentId: 'A1' },
        assignments
      )
    );
    expect(getPaperBatch).not.toHaveBeenCalled();
  });
});
