import { act, renderHook } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
  type GradebookMark,
} from '@/functions/src/shared/gradebookCore';
import type { GradebookSource } from '@/hooks/useGradebookSource';
import { GradebookProvider } from './GradebookProvider';
import { useGradebook, type GradebookMarkWriter } from './GradebookContext';

const student: Student = {
  id: 's1',
  firstName: 'Ana',
  lastName: 'Ruiz',
  pin: '1',
};
const roster: ClassRoster = {
  id: 'r1',
  name: 'Period 1',
  driveFileId: null,
  studentCount: 1,
  createdAt: 0,
  classlinkClassId: 'c1',
  students: [student],
};
const studentByUid = new Map([['u1', student]]);
const rosters = [roster];
const resolved = () => Promise.resolve();

const setup = () => {
  const toast = vi.fn<(message: string, undo?: () => void) => void>();
  const saveMarks = vi.fn<GradebookSource['saveMarks']>(resolved);
  const Wrapper = ({ children }: { children: ReactNode }) => {
    const [marks, setMarks] = useState<GradebookMark[]>([]);
    const source: GradebookSource = {
      status: 'ready',
      rows: [],
      marks,
      columnConfigs: [],
      classState: null,
      settings: DEFAULT_GRADEBOOK_SETTINGS,
      scale: DEFAULT_PROFICIENCY_SCALE,
      periods: [],
      saveMarks: (items, batchId) => {
        setMarks(items.map((i) => i.mark));
        return saveMarks(items, batchId);
      },
      saveColumn: resolved,
      saveClassState: resolved,
    };
    return (
      <GradebookProvider
        uid="t"
        source={source}
        roster={roster}
        rosters={rosters}
        studentByUid={studentByUid}
        toast={toast}
        now={1}
      >
        {children}
      </GradebookProvider>
    );
  };
  const { result } = renderHook(() => useGradebook().marks, {
    wrapper: Wrapper,
  });
  const run = (fn: (w: GradebookMarkWriter) => unknown) =>
    act(async () => {
      await fn(result.current);
    });
  const mark = () => saveMarks.mock.lastCall?.[0][0].mark;
  return { toast, run, mark };
};

describe('Gradebook undo', () => {
  it('undoes the change named on the message, not a later one', async () => {
    const { toast, run, mark } = setup();
    await run((w) =>
      w.update('q1', 'u1', { flags: ['late'] }, { label: 'Marked Late' })
    );
    await run((w) => w.update('q1', 'u1', { publishOverride: 'published' }));
    expect(mark()).toMatchObject({
      flags: ['late'],
      publishOverride: 'published',
    });

    await run(() => toast.mock.calls[0][1]?.());
    expect(mark()).toMatchObject({ flags: [], publishOverride: 'published' });

    await run((w) => w.undo());
    expect(mark()).toMatchObject({ flags: [], publishOverride: null });
  });

  it('keeps a flag added after the one being undone', async () => {
    const { toast, run, mark } = setup();
    await run((w) =>
      w.update('q1', 'u1', { flags: ['late'] }, { label: 'Marked Late' })
    );
    await run((w) => w.update('q1', 'u1', { flags: ['late', 'missing'] }));
    await run(() => toast.mock.calls[0][1]?.());
    expect(mark()?.flags).toEqual(['missing']);
  });

  it('does nothing when the same message is undone twice', async () => {
    const { toast, run, mark } = setup();
    await run((w) =>
      w.update('q1', 'u1', { flags: ['late'] }, { label: 'Marked Late' })
    );
    await run(() => toast.mock.calls[0][1]?.());
    await run((w) => w.update('q1', 'u1', { publishOverride: 'published' }));
    await run(() => toast.mock.calls[0][1]?.());
    expect(mark()).toMatchObject({ flags: [], publishOverride: 'published' });
  });
});
