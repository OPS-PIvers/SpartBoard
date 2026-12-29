import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { useProjectRun } from '@/hooks/useProjectRun';
import type { ProjectDefinition } from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteField: vi.fn(() => ({ __deleteFieldSentinel: true })),
  doc: vi.fn(),
  getDoc: vi.fn(),
  onSnapshot: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
}));

const saveColumnTargets = vi.hoisted(() => vi.fn());
const loadColumnTargets = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/gradebook/useGradebookColumnWrites', () => ({
  saveColumnTargets,
  loadColumnTargets,
}));

const canAccessFeature = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature }),
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
}));

const mockCollection = collection as Mock;
const mockDoc = doc as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockSetDoc = setDoc as Mock;
const mockGetDoc = getDoc as Mock;

const TEACHER_UID = 'teacher-1';
const PROJECT_ID = 'proj-1';
const RUN_ID = `${TEACHER_UID}_${PROJECT_ID}`;

const baseProject: ProjectDefinition = {
  id: PROJECT_ID,
  title: 'Ecosystem project',
  steps: [{ id: 'step-1', title: 'Research' }],
  createdAt: 0,
  updatedAt: 0,
};

const rubric = {
  id: 'rubric-1',
  title: 'Ecosystem rubric',
  criteria: [
    {
      id: 'c1',
      name: 'Content',
      levels: [{ id: 'l1', label: 'Good', points: 4 }],
    },
  ],
  createdAt: 0,
  updatedAt: 0,
};

describe('useProjectRun — ensureRun clearing an already-imported rubric/dueAt', () => {
  let runDocListener: ((snapshot: unknown) => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    runDocListener = undefined;
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockImplementation(
      (ref: string, onNext: (snapshot: unknown) => void) => {
        if (ref === `project_runs/${RUN_ID}`) runDocListener = onNext;
        return () => undefined;
      }
    );
    mockSetDoc.mockResolvedValue(undefined);
    mockGetDoc.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
  });

  it('writes empty classIds only when the run does not exist yet', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(
      (mockSetDoc.mock.calls[0][1] as Record<string, unknown>).classIds
    ).toEqual([]);
  });

  it('creates the run when the first read is permission-denied (no doc yet)', async () => {
    mockGetDoc.mockRejectedValue({ code: 'permission-denied' });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(
      (mockSetDoc.mock.calls[0][1] as Record<string, unknown>).classIds
    ).toEqual([]);
  });

  it('rejects without writing when the read fails for another reason', async () => {
    mockGetDoc.mockRejectedValue({ code: 'unavailable' });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await expect(result.current.ensureRun(baseProject)).rejects.toEqual({
        code: 'unavailable',
      });
    });
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('shows a lakeview run by roster class ids and never writes them back', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    act(() =>
      runDocListener?.({
        exists: () => true,
        id: RUN_ID,
        data: () => ({
          orgId: 'lakeview',
          classIds: ['lakeview:class-a', 'local:r9'],
          classNames: { 'lakeview:class-a': 'Period 1' },
        }),
      })
    );
    expect(result.current.run).toMatchObject({
      classIds: ['class-a', 'local:r9'],
      classNames: { 'class-a': 'Period 1' },
    });
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(mockSetDoc.mock.calls[0][1]).not.toHaveProperty('classIds');
    expect(mockSetDoc.mock.calls[0][1]).not.toHaveProperty('classNames');
  });

  it('never resets classIds on a run whose snapshot has not arrived', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ id: RUN_ID, classIds: ['class-a'], createdAt: 42 }),
    });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('classIds');
    expect(payload.createdAt).toBe(42);
  });

  it('leaves classIds to the server on a loaded run', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    act(() => {
      runDocListener?.({
        exists: () => true,
        id: RUN_ID,
        data: () => ({ id: RUN_ID, classIds: ['class-a'], createdAt: 42 }),
      });
    });
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(mockGetDoc).not.toHaveBeenCalled();
    expect(mockSetDoc.mock.calls[0][1]).not.toHaveProperty('classIds');
  });

  it('does not clear rubric/rubricMaxPoints/dueAt on the first launch (nothing to clear)', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );

    await act(async () => {
      await result.current.ensureRun(baseProject);
    });

    const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.rubric).toBeUndefined();
    expect(payload.rubricMaxPoints).toBeUndefined();
    expect(payload.dueAt).toBeUndefined();
  });

  it('clears a rubric that was removed from the project definition after launch', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );

    act(() => {
      runDocListener?.({
        exists: () => true,
        id: RUN_ID,
        data: () => ({
          id: RUN_ID,
          projectId: PROJECT_ID,
          teacherUid: TEACHER_UID,
          title: baseProject.title,
          steps: baseProject.steps,
          classIds: [],
          approvalStepIds: [],
          showStatusToStudents: true,
          acceptingUpdates: true,
          rubric,
          rubricMaxPoints: 4,
          dueAt: 1000,
          updatedAt: 0,
        }),
      });
    });

    const projectWithoutRubric: ProjectDefinition = { ...baseProject };

    await act(async () => {
      await result.current.ensureRun(projectWithoutRubric);
    });

    const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.rubric).toEqual({ __deleteFieldSentinel: true });
    expect(payload.rubricMaxPoints).toEqual({ __deleteFieldSentinel: true });
    expect(payload.dueAt).toEqual({ __deleteFieldSentinel: true });
  });

  it('still writes a fresh rubric normally when the project has one', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );

    const projectWithRubric: ProjectDefinition = {
      ...baseProject,
      rubric,
      rubricMaxPoints: 4,
      dueAt: 2000,
    };

    await act(async () => {
      await result.current.ensureRun(projectWithRubric);
    });

    const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(payload.rubric).toEqual(rubric);
    expect(payload.rubricMaxPoints).toBe(4);
    expect(payload.dueAt).toBe(2000);
  });

  it('stamps createdAt on a new run and keeps it on an existing one (D42)', async () => {
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(
      (mockSetDoc.mock.calls[0][1] as Record<string, unknown>).createdAt
    ).toEqual(expect.any(Number));

    act(() => {
      runDocListener?.({
        exists: () => true,
        id: RUN_ID,
        data: () => ({ id: RUN_ID, classIds: [], createdAt: 42 }),
      });
    });
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(
      (mockSetDoc.mock.calls[1][1] as Record<string, unknown>).createdAt
    ).toBe(42);
  });

  describe('studentSubmit', () => {
    const existingRun = (acceptingUpdates: boolean) =>
      act(() => {
        runDocListener?.({
          exists: () => true,
          id: RUN_ID,
          data: () => ({
            id: RUN_ID,
            projectId: PROJECT_ID,
            teacherUid: TEACHER_UID,
            title: baseProject.title,
            steps: baseProject.steps,
            classIds: [],
            approvalStepIds: [],
            acceptingUpdates,
            updatedAt: 0,
          }),
        });
      });

    it('stamps a new run', async () => {
      const { result } = renderHook(() =>
        useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
      );
      await act(async () => {
        await result.current.ensureRun(baseProject);
      });
      const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
      expect(payload.studentSubmit).toBe(true);
    });

    it('never stamps a closed run, so its groups stay Turned in', async () => {
      const { result } = renderHook(() =>
        useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
      );
      existingRun(false);
      await act(async () => {
        await result.current.ensureRun(baseProject);
      });
      const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
      expect(payload.studentSubmit).toBeUndefined();
    });

    it('stamps an open run made before submissions existed', async () => {
      const { result } = renderHook(() =>
        useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
      );
      existingRun(true);
      await act(async () => {
        await result.current.ensureRun(baseProject);
      });
      const payload = mockSetDoc.mock.calls[0][1] as Record<string, unknown>;
      expect(payload.studentSubmit).toBe(true);
    });
  });
});

describe('useProjectRun - ensureRun copying the project standards', () => {
  const targets = [
    { id: 'std-1', kind: 'standard' as const, label: 'Standard A.1' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockImplementation(() => () => undefined);
    canAccessFeature.mockReturnValue(true);
    mockSetDoc.mockResolvedValue(undefined);
    saveColumnTargets.mockResolvedValue(undefined);
    loadColumnTargets.mockResolvedValue([]);
  });

  it('tags an empty column when the run is created', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun({ ...baseProject, targets });
    });
    expect(saveColumnTargets).toHaveBeenCalledWith(
      TEACHER_UID,
      RUN_ID,
      'projects',
      targets
    );
  });

  it('tags an empty column on a run that already exists', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ id: RUN_ID, classIds: [], createdAt: 42 }),
    });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun({ ...baseProject, targets });
    });
    expect(saveColumnTargets).toHaveBeenCalledOnce();
  });

  it('keeps tags already on the column, and when the read fails', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ id: RUN_ID, classIds: [], createdAt: 42 }),
    });
    loadColumnTargets.mockResolvedValueOnce([
      { id: 'other', kind: 'standard', label: 'Other' },
    ]);
    loadColumnTargets.mockResolvedValueOnce(null);
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun({ ...baseProject, targets });
      await result.current.ensureRun({ ...baseProject, targets });
    });
    expect(saveColumnTargets).not.toHaveBeenCalled();
  });

  it('writes no column when the analysis flag is off', async () => {
    canAccessFeature.mockReturnValue(false);
    mockGetDoc.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun({ ...baseProject, targets });
    });
    expect(saveColumnTargets).not.toHaveBeenCalled();
  });

  it('writes no column for an untagged project', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    const { result } = renderHook(() =>
      useProjectRun(TEACHER_UID, PROJECT_ID, TEACHER_UID)
    );
    await act(async () => {
      await result.current.ensureRun(baseProject);
    });
    expect(saveColumnTargets).not.toHaveBeenCalled();
  });
});
