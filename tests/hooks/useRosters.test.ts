import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  deleteField,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { useRosters, ROSTER_DRIVE_CONCURRENCY } from '@/hooks/useRosters';
import { resolveStudentTargetRef } from '@/utils/studentTargetRef';
import type { ClassRoster, ClassRosterMeta, Student } from '@/types';

vi.mock('@/utils/verifiedClassesRefresh', () => ({
  refreshVerifiedClassesIfStale: vi.fn(() => Promise.resolve()),
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  onSnapshot: vi.fn(),
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn((_ref, ...constraints) => ({ __query: constraints })),
  orderBy: vi.fn((field: string) => ({ __orderBy: field })),
  deleteField: vi.fn(() => ({ __sentinel: 'deleteField' })),
}));

let lastCallableName: string | null = null;
let lastCallablePayload: unknown = null;
let callableImpl: (data: unknown) => Promise<{ data: unknown }> = () =>
  Promise.resolve({ data: { wrote: 0, deleted: 0 } });

vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => {
    return (data: unknown) => {
      lastCallableName = name;
      lastCallablePayload = data;
      return callableImpl(data);
    };
  },
}));

vi.mock('@/config/firebase', () => ({
  db: { __mock: 'db' },
  functions: { __mock: 'functions' },
  isAuthBypass: false,
}));

let currentDriveService: MockDriveService | null = null;
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: currentDriveService }),
}));

const mockCollection = collection as Mock;
const mockDoc = doc as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockAddDoc = addDoc as Mock;
const mockUpdateDoc = updateDoc as Mock;
const mockDeleteDoc = deleteDoc as Mock;
const mockQuery = query as Mock;
const mockOrderBy = orderBy as Mock;

interface MockDriveService {
  uploadFile: Mock;
  updateFileContent: Mock;
  downloadFile: Mock;
  deleteFile: Mock;
}

const makeDriveService = (
  overrides: Partial<MockDriveService> = {}
): MockDriveService => ({
  uploadFile: vi.fn().mockResolvedValue({ id: 'drive-file-new' }),
  updateFileContent: vi.fn().mockResolvedValue(undefined),
  downloadFile: vi
    .fn()
    .mockResolvedValue({ text: () => Promise.resolve('[]') }),
  deleteFile: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});

const driveBlob = (payload: unknown) => ({
  text: () => Promise.resolve(JSON.stringify(payload)),
});

const readBlobText = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () =>
      reject(reader.error ?? new Error('blob read failed'));
    reader.readAsText(blob);
  });

interface RosterFileBody {
  version: number;
  students: Student[];
  groups: Array<{ id: string; name: string; studentIds: string[] }>;
  defaultOverridesByStudentId: Record<string, unknown>;
}

const readBlobBody = async (blob: Blob): Promise<RosterFileBody> =>
  JSON.parse(await readBlobText(blob)) as RosterFileBody;

const student = (overrides: Partial<Student> = {}): Student => ({
  id: 's1',
  firstName: 'Ada',
  lastName: 'Lovelace',
  pin: '01',
  ...overrides,
});

const metaDoc = (
  id: string,
  data: Partial<ClassRosterMeta> & Record<string, unknown> = {}
) => ({
  id,
  data: () => ({ name: `Roster ${id}`, ...data }),
});

interface SnapHandler {
  ref: unknown;
  onNext: (snap: { docs: Array<{ id: string; data: () => unknown }> }) => void;
  onError?: (err: { code?: string }) => void;
  unsub: Mock;
}
let snapHandlers: SnapHandler[] = [];

const emitSnapshot = (
  handlerIndex: number,
  docs: Array<{ id: string; data: () => unknown }>
) => {
  act(() => {
    snapHandlers[handlerIndex].onNext({ docs });
  });
};

const TEACHER_UID = 'teacher-1';
const mockUser = { uid: TEACHER_UID } as User;

const migrationKey = (uid: string) => `spart_roster_pii_migrated_v1_${uid}`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  localStorage.clear();
  localStorage.setItem(migrationKey(TEACHER_UID), '1');

  snapHandlers = [];
  lastCallableName = null;
  lastCallablePayload = null;
  callableImpl = () => Promise.resolve({ data: { wrote: 0, deleted: 0 } });
  currentDriveService = makeDriveService();

  mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
    segs.join('/')
  );
  mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
    segs.join('/')
  );
  mockAddDoc.mockResolvedValue({ id: 'new-roster-id' });
  mockUpdateDoc.mockResolvedValue(undefined);
  mockDeleteDoc.mockResolvedValue(undefined);
  mockOnSnapshot.mockImplementation(
    (
      ref: unknown,
      onNext: SnapHandler['onNext'],
      onError?: SnapHandler['onError']
    ) => {
      const unsub = vi.fn();
      snapHandlers.push({ ref, onNext, onError, unsub });
      return unsub;
    }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ROSTER_DRIVE_CONCURRENCY', () => {
  it('is a small positive integer bound for the Drive fan-out', () => {
    expect(ROSTER_DRIVE_CONCURRENCY).toBe(4);
    expect(Number.isInteger(ROSTER_DRIVE_CONCURRENCY)).toBe(true);
    expect(ROSTER_DRIVE_CONCURRENCY).toBeGreaterThan(0);
  });
});

describe('useRosters — subscription', () => {
  it('does not subscribe when there is no user', () => {
    const { result } = renderHook(() => useRosters(null));
    expect(mockOnSnapshot).not.toHaveBeenCalled();
    expect(result.current.rosters).toEqual([]);
    expect(result.current.viewerRosterId).toBeNull();
  });

  it('subscribes to the user rosters collection ordered by name', () => {
    renderHook(() => useRosters(mockUser));
    expect(mockCollection).toHaveBeenCalledWith(
      { __mock: 'db' },
      'users',
      TEACHER_UID,
      'rosters'
    );
    expect(mockOrderBy).toHaveBeenCalledWith('name');
    expect(mockQuery).toHaveBeenCalled();
    expect(snapHandlers).toHaveLength(1);
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useRosters(mockUser));
    const unsub = snapHandlers[0].unsub;
    unmount();
    expect(unsub).toHaveBeenCalledTimes(1);
  });

  it('validates metadata and drops docs without a name', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { studentCount: 3 }),
      { id: 'bad', data: () => ({ studentCount: 9 }) },
    ]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(result.current.rosters[0].id).toBe('r1');
    expect(result.current.rosters[0].name).toBe('Roster r1');
    expect(result.current.rosters[0].studentCount).toBe(3);
  });

  it('carries numeric retiredPinsAt stamps from the roster doc', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', {
        retiredPinsAt: { '01': 1234, '07': 'bad' } as unknown as Record<
          string,
          number
        >,
      }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(result.current.rosters[0].retiredPinsAt).toEqual({ '01': 1234 });
  });

  it('carries the Google Classroom link and nightly-sync fields from the roster doc', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', {
        googleClassroomCourseId: 'course-9',
        classlinkSyncSummary: { at: 5, addedCount: 2, removedCount: 1 },
        classlinkSyncBlocked: { reason: 'mass-removal', at: 6 },
      }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(result.current.rosters[0].googleClassroomCourseId).toBe('course-9');
    expect(result.current.rosters[0].classlinkSyncSummary).toEqual({
      at: 5,
      addedCount: 2,
      removedCount: 1,
    });
    expect(result.current.rosters[0].classlinkSyncBlocked).toEqual({
      reason: 'mass-removal',
      at: 6,
    });
  });

  it('merges Drive students into roster metadata and caches on success', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob([
          { id: 'a', firstName: 'Al', lastName: 'Pha', pin: '01' },
          { id: 'b', firstName: 'Be', lastName: 'Ta' }, // no pin → assigned
        ])
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 2 }),
    ]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    const roster = result.current.rosters[0];
    expect(roster.students.map((s) => s.id)).toEqual(['a', 'b']);
    expect(roster.students[1].pin).toBe('02');
    expect(roster.loadError).toBeUndefined();
    expect(currentDriveService.downloadFile).toHaveBeenCalledWith('file-1');
  });

  it('keeps student email from Drive so test-class students stay targetable', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob([
          {
            id: 'a',
            firstName: 'sstudent25',
            lastName: '',
            pin: '01',
            email: 'sstudent25@example.org',
          },
        ])
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', testClassId: 'mock-period-1' }),
    ]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    const roster = result.current.rosters[0];
    expect(roster.students[0].email).toBe('sstudent25@example.org');
    expect(resolveStudentTargetRef(roster.students[0], roster)).toEqual({
      kind: 'test',
      email: 'sstudent25@example.org',
    });
  });

  it('surfaces loadError and does not cache when a Drive download fails', async () => {
    const downloadFile = vi
      .fn()
      .mockRejectedValueOnce(new Error('token expired'))
      .mockResolvedValue(driveBlob([student()]));
    currentDriveService = makeDriveService({ downloadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() =>
      expect(result.current.rosters[0]?.loadError).toBe('token expired')
    );
    expect(result.current.rosters[0].students).toEqual([]);

    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0].students).toHaveLength(1)
    );
    expect(result.current.rosters[0].loadError).toBeUndefined();
    expect(downloadFile).toHaveBeenCalledTimes(2);
  });

  it('treats a non-array Drive payload as a load failure', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(driveBlob({ not: 'an array' })),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() =>
      expect(result.current.rosters[0]?.loadError).toMatch(/not an array/)
    );
    expect(result.current.rosters[0].students).toEqual([]);
  });

  it('flags loadError when a roster has a Drive file but Drive is unavailable', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() =>
      expect(result.current.rosters[0]?.loadError).toMatch(
        /Google Drive not available/
      )
    );
    expect(result.current.rosters[0].students).toEqual([]);
  });

  it('invalidates the students cache when a roster driveFileId changes', async () => {
    const downloadFile = vi
      .fn()
      .mockResolvedValueOnce(driveBlob([student({ id: 'old' })]))
      .mockResolvedValueOnce(driveBlob([student({ id: 'new' })]));
    currentDriveService = makeDriveService({ downloadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0].students[0].id).toBe('old')
    );

    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-2' })]);
    await waitFor(() =>
      expect(result.current.rosters[0].students[0].id).toBe('new')
    );
    expect(downloadFile).toHaveBeenCalledTimes(2);
    expect(downloadFile).toHaveBeenLastCalledWith('file-2');
  });

  it('re-downloads a roster after the nightly ClassLink sync rewrites it', async () => {
    const downloadFile = vi
      .fn()
      .mockResolvedValueOnce(driveBlob([student({ id: 'before' })]))
      .mockResolvedValueOnce(driveBlob([student({ id: 'after' })]));
    currentDriveService = makeDriveService({ downloadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0].students[0].id).toBe('before')
    );

    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', classlinkSyncedAt: 123 }),
    ]);
    await waitFor(() =>
      expect(result.current.rosters[0].students[0].id).toBe('after')
    );
    expect(downloadFile).toHaveBeenCalledTimes(2);
  });

  it('serves a cached roster without re-downloading when driveFileId is unchanged', async () => {
    const downloadFile = vi
      .fn()
      .mockResolvedValue(driveBlob([student({ id: 'cached' })]));
    currentDriveService = makeDriveService({ downloadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0].students[0].id).toBe('cached')
    );

    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 1 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });

  it('falls back to an unordered listener on a failed-precondition error', () => {
    renderHook(() => useRosters(mockUser));
    expect(snapHandlers).toHaveLength(1);

    act(() => {
      snapHandlers[0].onError?.({ code: 'failed-precondition' });
    });

    expect(snapHandlers).toHaveLength(2);
    expect(snapHandlers[1].ref).toBe('users/teacher-1/rosters');
  });

  it('does not arm a fallback listener for other snapshot errors', () => {
    renderHook(() => useRosters(mockUser));
    act(() => {
      snapHandlers[0].onError?.({ code: 'permission-denied' });
    });
    expect(snapHandlers).toHaveLength(1);
  });
});

describe('useRosters — addRoster', () => {
  it('throws when there is no user', async () => {
    const { result } = renderHook(() => useRosters(null));
    await expect(result.current.addRoster('New', [])).rejects.toThrow(
      'No user'
    );
  });

  it('writes metadata-only to Firestore, uploads students to Drive, and back-fills the driveFileId', async () => {
    currentDriveService = makeDriveService({
      uploadFile: vi.fn().mockResolvedValue({ id: 'drive-file-42' }),
    });
    const { result } = renderHook(() => useRosters(mockUser));

    let newId = '';
    await act(async () => {
      newId = await result.current.addRoster('Period 1', [
        student({ id: 's1', pin: '' }),
      ]);
    });

    expect(newId).toBe('new-roster-id');
    const firestoreData = mockAddDoc.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(firestoreData).toMatchObject({
      name: 'Period 1',
      driveFileId: null,
      studentCount: 1,
    });
    expect(firestoreData).not.toHaveProperty('students');
    expect(typeof firestoreData.createdAt).toBe('number');

    expect(currentDriveService.uploadFile).toHaveBeenCalledTimes(1);
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/new-roster-id',
      { driveFileId: 'drive-file-42' }
    );
  });

  it('passes ClassLink provenance metadata through to the Firestore doc', async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await result.current.addRoster('CL', [], {
        origin: 'classlink',
        classlinkClassId: 'cl-123',
        classlinkClassCode: 'MATH-7',
      });
    });
    const [, firestoreData] = mockAddDoc.mock.calls[0];
    expect(firestoreData).toMatchObject({
      origin: 'classlink',
      classlinkClassId: 'cl-123',
      classlinkClassCode: 'MATH-7',
    });
  });

  it('rejects and removes the new doc when the Drive upload fails', async () => {
    currentDriveService = makeDriveService({
      uploadFile: vi.fn().mockRejectedValue(new Error('drive down')),
    });
    const { result } = renderHook(() => useRosters(mockUser));

    await act(async () => {
      await expect(
        result.current.addRoster('P', [
          student({ pin: '100001', classLinkSourcedId: 'cl-a' }),
        ])
      ).rejects.toThrow('Failed to save the new class to Drive');
    });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
    expect(currentDriveService.deleteFile).not.toHaveBeenCalled();
    expect(mockDeleteDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/new-roster-id'
    );
    expect(lastCallableName).toBeNull();
  });

  it('removes the Drive file and the new doc when saving the file id fails', async () => {
    mockUpdateDoc.mockRejectedValue(new Error('firestore down'));
    const { result } = renderHook(() => useRosters(mockUser));

    await act(async () => {
      await expect(result.current.addRoster('P', [student()])).rejects.toThrow(
        'Failed to save the new class to Drive'
      );
    });
    expect(currentDriveService?.deleteFile).toHaveBeenCalledWith(
      'drive-file-new'
    );
    expect(mockDeleteDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/new-roster-id'
    );
  });

  it('rejects before creating a doc when students are added without Drive', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    await expect(result.current.addRoster('P', [student()])).rejects.toThrow(
      'Google Drive is not connected'
    );
    expect(mockAddDoc).not.toHaveBeenCalled();
  });

  it('creates an empty class without Drive', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await expect(result.current.addRoster('Empty', [])).resolves.toBe(
        'new-roster-id'
      );
    });
  });

  it('does not attempt a Drive upload for an empty roster', async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await result.current.addRoster('Empty', []);
    });
    expect(currentDriveService?.uploadFile).not.toHaveBeenCalled();
  });

  it('syncs the pin-index sidecar for students carrying a ClassLink id + PIN', async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await result.current.addRoster('CL', [
        student({ id: 's1', pin: '100001', classLinkSourcedId: 'cl-a' }),
        student({ id: 's2', pin: '02' }), // no classlink id → excluded
      ]);
    });
    expect(lastCallableName).toBe('commitRosterPinIndexV1');
    const payload = lastCallablePayload as {
      rosterId: string;
      entries: Array<{
        period: string;
        pin: string;
        classlinkSourcedId: string;
      }>;
    };
    expect(payload.rosterId).toBe('new-roster-id');
    expect(payload.entries).toEqual([
      { period: 'CL', pin: '100001', classlinkSourcedId: 'cl-a' },
    ]);
    expect(payload).toMatchObject({ retiredPinsComplete: true });
  });

  it("sends a linked student's retired PINs with the pin-index sync", async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await result.current.addRoster('CL', [
        student({
          id: 's1',
          pin: '100001',
          classLinkSourcedId: 'cl-a',
          formerPins: ['01'],
        }),
      ]);
    });
    expect(lastCallablePayload).toMatchObject({
      entries: [
        {
          period: 'CL',
          pin: '100001',
          classlinkSourcedId: 'cl-a',
          formerPins: ['01'],
        },
      ],
    });
  });

  it('skips the pin-index round-trip for a purely local roster', async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await result.current.addRoster('Local', [student({ id: 's1' })]);
    });
    expect(lastCallableName).toBeNull();
  });
});

describe('useRosters — updateRoster', () => {
  it('is a no-op when there is no user', async () => {
    const { result } = renderHook(() => useRosters(null));
    await act(async () => {
      await result.current.updateRoster('r1', { name: 'x' });
    });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('uploads students in-place to the existing Drive file and patches count', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi
        .fn()
        .mockResolvedValue(driveBlob([student({ id: 's1' })])),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 1 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' }), student({ id: 's2', pin: '' })],
      });
    });

    expect(updateFileContent).toHaveBeenCalledWith('file-1', expect.anything());
    expect(currentDriveService.uploadFile).not.toHaveBeenCalled();
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/r1',
      expect.objectContaining({ driveFileId: 'file-1', studentCount: 2 })
    );
    expect(result.current.rosters[0].students).toHaveLength(2);
    expect(result.current.rosters[0].students[1].pin).toBe('02');
  });

  it('preserves the sync summary through a teacher edit', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    const lastSync = {
      at: 123,
      added: ['Zoe Quinn'],
      removed: ['Alan Turing'],
    };
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [],
          defaultOverridesByStudentId: {},
          lastSync,
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 1 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' }), student({ id: 's2', pin: '' })],
      });
    });

    const body = (await readBlobBody(
      updateFileContent.mock.calls[0][1] as Blob
    )) as RosterFileBody & { lastSync?: unknown };
    expect(body.lastSync).toEqual(lastSync);
  });

  it('reverts the optimistic update and throws when the Drive upload fails', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi
        .fn()
        .mockResolvedValue(driveBlob([student({ id: 's1' })])),
      updateFileContent: vi.fn().mockRejectedValue(new Error('drive fail')),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 1 }),
    ]);
    await waitFor(() =>
      expect(result.current.rosters[0].students).toHaveLength(1)
    );

    await act(async () => {
      await expect(
        result.current.updateRoster('r1', {
          students: [
            student({ id: 's1' }),
            student({ id: 's2' }),
            student({ id: 's3' }),
          ],
        })
      ).rejects.toThrow('Failed to save roster changes to Drive');
    });

    await waitFor(() =>
      expect(result.current.rosters[0].students).toHaveLength(1)
    );
    expect(result.current.rosters[0].students[0].id).toBe('s1');
  });

  it('refuses a student change while Drive is unavailable and writes nothing', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { studentCount: 0 })]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await expect(
        result.current.updateRoster('r1', {
          name: 'Renamed',
          students: [student({ id: 's1' })],
        })
      ).rejects.toThrow('Google Drive is not connected');
    });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
    expect(result.current.rosters[0].students).toHaveLength(0);
  });

  it.each(['students', 'groups', 'defaultOverridesByStudentId'] as const)(
    'refuses a %s change on a loaded class after the Drive sign-in lapses',
    async (field) => {
      currentDriveService = makeDriveService({
        downloadFile: vi
          .fn()
          .mockResolvedValue(
            driveBlob([student({ id: 's1' }), student({ id: 's2' })])
          ),
      });
      const { result, rerender } = renderHook(() => useRosters(mockUser));
      emitSnapshot(0, [
        metaDoc('r1', { driveFileId: 'file-1', studentCount: 2 }),
      ]);
      await waitFor(() =>
        expect(result.current.rosters[0]?.students).toHaveLength(2)
      );
      currentDriveService = null;
      rerender();
      emitSnapshot(snapHandlers.length - 1, [
        metaDoc('r1', { driveFileId: 'file-1', studentCount: 2 }),
      ]);
      await waitFor(() =>
        expect(result.current.rosters[0]?.students).toHaveLength(2)
      );

      const change = {
        students: [student({ id: 's1' })],
        groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
        defaultOverridesByStudentId: { s1: { timeMultiplier: 1.5 } },
      };
      await act(async () => {
        await expect(
          result.current.updateRoster('r1', { [field]: change[field] })
        ).rejects.toThrow('Google Drive is not connected');
      });
      expect(mockUpdateDoc).not.toHaveBeenCalled();
      expect(result.current.rosters[0].students).toHaveLength(2);
      expect(result.current.rosters[0].groups ?? []).toHaveLength(0);

      await act(async () => {
        await result.current.updateRoster('r1', {
          name: 'Renamed',
          students: result.current.rosters[0].students,
        });
      });
      expect(mockUpdateDoc).toHaveBeenCalledWith('users/teacher-1/rosters/r1', {
        name: 'Renamed',
        studentCount: 2,
      });
    }
  );

  it('writes metadata-only when no students are supplied', async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    await act(async () => {
      await result.current.updateRoster('r1', { name: 'Just a rename' });
    });
    expect(mockUpdateDoc).toHaveBeenCalledWith('users/teacher-1/rosters/r1', {
      name: 'Just a rename',
    });
  });

  it('re-hydrates from Drive before a students-less write when the cache is cold', async () => {
    const downloadFile = vi
      .fn()
      .mockRejectedValueOnce(new Error('token expired'))
      .mockResolvedValue(
        driveBlob([student({ id: 's1' }), student({ id: 's2' })])
      );
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({ downloadFile, updateFileContent });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 2 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(result.current.rosters[0].students).toHaveLength(0);

    await act(async () => {
      await result.current.updateRoster('r1', {
        groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
      });
    });

    expect(downloadFile).toHaveBeenLastCalledWith('file-1');
    const body = await readBlobBody(updateFileContent.mock.calls[0][1] as Blob);
    expect(body.students.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(body.groups).toHaveLength(1);
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/r1',
      expect.objectContaining({ studentCount: 2 })
    );
  });

  it('re-hydrates groups from Drive before a students-only write when the cache is cold', async () => {
    const downloadFile = vi
      .fn()
      .mockRejectedValueOnce(new Error('token expired'))
      .mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
          defaultOverridesByStudentId: { s1: { timeMultiplier: 2 } },
        })
      );
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({ downloadFile, updateFileContent });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 1 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(result.current.rosters[0].students).toHaveLength(0);

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' }), student({ id: 's2' })],
      });
    });

    expect(downloadFile).toHaveBeenLastCalledWith('file-1');
    const body = await readBlobBody(updateFileContent.mock.calls[0][1] as Blob);
    expect(body.students.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(body.groups).toEqual([
      { id: 'g1', name: 'Reds', studentIds: ['s1'] },
    ]);
    expect(body.defaultOverridesByStudentId).toEqual({
      s1: { timeMultiplier: 2 },
    });
  });

  it('throws rather than writing an empty roster when the cache is cold and Drive is unavailable', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 2 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await expect(
        result.current.updateRoster('r1', {
          groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
        })
      ).rejects.toThrow(/saved contents are not loaded/);
    });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('treats a cold cache as genuinely empty when the roster has no Drive file yet', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({ updateFileContent });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { studentCount: 0 })]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await result.current.updateRoster('r1', {
        groups: [{ id: 'g1', name: 'Reds', studentIds: [] }],
      });
    });

    expect(currentDriveService.downloadFile).not.toHaveBeenCalled();
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/r1',
      expect.objectContaining({ studentCount: 0 })
    );
  });
});

describe('useRosters — saves from another tab', () => {
  const override = { s1: { timeMultiplier: 1.5 } } as NonNullable<
    ClassRoster['defaultOverridesByStudentId']
  >;
  const oldFile = () => driveBlob([student({ id: 's1' })]);
  const newFile = () =>
    driveBlob({
      version: 2,
      students: [student({ id: 's1' }), student({ id: 's2', pin: '02' })],
      groups: [{ id: 'g1', name: 'Reds', studentIds: ['s2'] }],
      defaultOverridesByStudentId: {},
    });
  const holdDownload = () => {
    let release: (blob: ReturnType<typeof driveBlob>) => void = () => undefined;
    const held = new Promise<ReturnType<typeof driveBlob>>((resolve) => {
      release = resolve;
    });
    return { held, release: () => release(oldFile()) };
  };
  const lastUploadedBody = (updateFileContent: Mock) =>
    readBlobBody(updateFileContent.mock.lastCall?.[1] as Blob);

  it('keeps students and groups another tab saved to the same file', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi
        .fn()
        .mockResolvedValueOnce(oldFile())
        .mockResolvedValue(newFile()),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(1)
    );

    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', contentRev: 'other-tab' }),
    ]);
    await waitFor(() =>
      expect(result.current.rosters[0].students).toHaveLength(2)
    );

    await act(async () => {
      await result.current.updateRoster('r1', {
        defaultOverridesByStudentId: override,
      });
    });

    const body = await lastUploadedBody(updateFileContent);
    expect(body.students.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(body.groups.map((g) => g.id)).toEqual(['g1']);
    expect(body.defaultOverridesByStudentId).toHaveProperty('s1');
  });

  it('does not re-download its own save', async () => {
    const downloadFile = vi.fn().mockResolvedValue(oldFile());
    currentDriveService = makeDriveService({ downloadFile });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(1)
    );

    mockUpdateDoc.mockImplementation(
      (_ref: string, updates: Partial<ClassRosterMeta>) => {
        snapHandlers[0].onNext({
          docs: [metaDoc('r1', { ...updates, name: 'Own save' })],
        });
        return Promise.resolve();
      }
    );
    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' }), student({ id: 's2', pin: '02' })],
      });
    });

    await waitFor(() =>
      expect(result.current.rosters[0].name).toBe('Own save')
    );
    expect(result.current.rosters[0].contentRev).toEqual(expect.any(String));
    expect(result.current.rosters[0].students).toHaveLength(2);
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });

  it('ignores a slow old download that finishes after a save', async () => {
    const { held, release } = holdDownload();
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi
        .fn()
        .mockReturnValueOnce(held)
        .mockResolvedValue(oldFile()),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(currentDriveService?.downloadFile).toHaveBeenCalledTimes(1)
    );

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' }), student({ id: 's2', pin: '02' })],
      });
    });
    release();
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(2)
    );

    await act(async () => {
      await result.current.updateRoster('r1', {
        defaultOverridesByStudentId: override,
      });
    });
    const body = await lastUploadedBody(updateFileContent);
    expect(body.students.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it("ignores a slow old download that finishes after another tab's save arrives", async () => {
    const { held, release } = holdDownload();
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi
        .fn()
        .mockReturnValueOnce(held)
        .mockResolvedValue(newFile()),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', contentRev: 'first' }),
    ]);
    await waitFor(() =>
      expect(currentDriveService?.downloadFile).toHaveBeenCalledTimes(1)
    );
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', contentRev: 'second' }),
    ]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(2)
    );

    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await result.current.updateRoster('r1', {
        defaultOverridesByStudentId: override,
      });
    });
    const body = await lastUploadedBody(updateFileContent);
    expect(body.students.map((s) => s.id)).toEqual(['s1', 's2']);
  });
});

describe('useRosters — setAbsentStudents', () => {
  it('is a no-op when there is no user', async () => {
    const { result } = renderHook(() => useRosters(null));
    await act(async () => {
      await result.current.setAbsentStudents('r1', ['s1']);
    });
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('optimistically sets the absent list and persists it', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1')]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await result.current.setAbsentStudents('r1', ['s1', 's2']);
    });

    expect(result.current.rosters[0].absent?.studentIds).toEqual(['s1', 's2']);
    const path = mockUpdateDoc.mock.calls[0][0] as string;
    const payload = mockUpdateDoc.mock.calls[0][1] as {
      absent: { studentIds: string[]; date: string };
    };
    expect(path).toBe('users/teacher-1/rosters/r1');
    expect(payload.absent.studentIds).toEqual(['s1', 's2']);
    expect(typeof payload.absent.date).toBe('string');
  });

  it('reverts the absent list and rethrows when the write fails', async () => {
    currentDriveService = null;
    mockUpdateDoc.mockRejectedValueOnce(new Error('write denied'));
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1')]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await expect(
        result.current.setAbsentStudents('r1', ['s1'])
      ).rejects.toThrow('write denied');
    });

    expect(result.current.rosters[0].absent).toBeUndefined();
  });

  it('does not clobber a later successful toggle when an earlier write fails', async () => {
    currentDriveService = null;
    let rejectFirst: (e: Error) => void = () => undefined;
    mockUpdateDoc.mockImplementationOnce(
      () =>
        new Promise((_res, rej) => {
          rejectFirst = rej;
        })
    );
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1')]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.setAbsentStudents('r1', ['s1']);
      first.catch(() => undefined);
    });
    await act(async () => {
      await result.current.setAbsentStudents('r1', ['s1', 's2']);
    });
    await act(async () => {
      rejectFirst(new Error('write denied'));
      await expect(first).rejects.toThrow('write denied');
    });

    expect(result.current.rosters[0].absent?.studentIds).toEqual(['s1', 's2']);
  });
});

describe('useRosters — deleteRoster & setViewerRoster', () => {
  it('is a no-op when there is no user', async () => {
    const { result } = renderHook(() => useRosters(null));
    await act(async () => {
      await result.current.deleteRoster('r1');
    });
    expect(mockDeleteDoc).not.toHaveBeenCalled();
  });

  it('deletes the Drive file and Firestore doc, and clears the viewer pick', async () => {
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({ deleteFile });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    act(() => result.current.setViewerRoster('r1'));
    expect(result.current.viewerRosterId).toBe('r1');

    await act(async () => {
      await result.current.deleteRoster('r1');
    });

    expect(deleteFile).toHaveBeenCalledWith('file-1');
    expect(mockDeleteDoc).toHaveBeenCalledWith('users/teacher-1/rosters/r1');
    expect(lastCallableName).toBe('commitRosterPinIndexV1');
    expect(lastCallablePayload).toEqual({
      rosterId: 'r1',
      entries: [],
      rosterDeleted: true,
    });
    expect(result.current.viewerRosterId).toBeNull();
  });

  it('leaves the viewer pick untouched when a different roster is deleted', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1'), metaDoc('r2')]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(2));

    act(() => result.current.setViewerRoster('r2'));
    await act(async () => {
      await result.current.deleteRoster('r1');
    });
    expect(result.current.viewerRosterId).toBe('r2');
  });

  it('keeps the viewer pick in memory only', () => {
    localStorage.setItem('spart_active_roster_id', 'persisted-r');
    const { result } = renderHook(() => useRosters(mockUser));
    expect(result.current.viewerRosterId).toBeNull();
    act(() => result.current.setViewerRoster('r2'));
    expect(result.current.viewerRosterId).toBe('r2');
    expect(localStorage.getItem('spart_active_roster_id')).toBe('persisted-r');
  });
});

describe('useRosters — PII migration', () => {
  it('moves students[] out of Firestore into Drive and removes the field', async () => {
    localStorage.removeItem(migrationKey(TEACHER_UID));
    const uploadFile = vi
      .fn()
      .mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ id: 'migrated-file' }), 0)
          )
      );
    currentDriveService = makeDriveService({ uploadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', {
        studentCount: 1,
        students: [{ id: 's1', firstName: 'Ada', lastName: 'L', pin: '01' }],
      }),
    ]);

    await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalled());
    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      'users/teacher-1/rosters/r1',
      expect.objectContaining({
        driveFileId: 'migrated-file',
        studentCount: 1,
        students: { __sentinel: 'deleteField' },
      })
    );
    expect(deleteField).toHaveBeenCalled();
    await waitFor(() =>
      expect(localStorage.getItem(migrationKey(TEACHER_UID))).toBe('1')
    );
    await waitFor(() =>
      expect(result.current.rosters[0]?.students[0]?.id).toBe('s1')
    );
  });

  it('syncs the pin-index sidecar for ClassLink students freshly pinned during migration', async () => {
    localStorage.removeItem(migrationKey(TEACHER_UID));
    currentDriveService = makeDriveService();

    renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', {
        studentCount: 1,
        students: [
          {
            id: 's1',
            firstName: 'Ada',
            lastName: 'L',
            classLinkSourcedId: 'cl-a',
          },
        ],
      }),
    ]);

    await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalled());
    await waitFor(() =>
      expect(lastCallableName).toBe('commitRosterPinIndexV1')
    );
    const payload = lastCallablePayload as {
      rosterId: string;
      entries: Array<{
        period: string;
        pin: string;
        classlinkSourcedId: string;
      }>;
    };
    expect(payload.rosterId).toBe('r1');
    expect(payload.entries).toEqual([
      {
        period: 'Roster r1',
        pin: expect.stringMatching(/^\d{6}$/),
        classlinkSourcedId: 'cl-a',
      },
    ]);
  });

  it('skips the pin-index callable entirely for a migrated roster with no ClassLink students', async () => {
    localStorage.removeItem(migrationKey(TEACHER_UID));
    currentDriveService = makeDriveService();

    renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', {
        studentCount: 1,
        students: [{ id: 's1', firstName: 'Ada', lastName: 'L' }],
      }),
    ]);

    await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalled());
    await waitFor(() =>
      expect(localStorage.getItem(migrationKey(TEACHER_UID))).toBe('1')
    );
    expect(lastCallableName).toBeNull();
  });

  it('warns instead of syncing silently when a migrated roster has no name', async () => {
    localStorage.removeItem(migrationKey(TEACHER_UID));
    currentDriveService = makeDriveService();

    renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      {
        id: 'r1',
        data: () => ({
          studentCount: 1,
          students: [
            {
              id: 's1',
              firstName: 'Ada',
              lastName: 'L',
              classLinkSourcedId: 'cl-a',
            },
          ],
        }),
      },
    ]);

    await waitFor(() => expect(mockUpdateDoc).toHaveBeenCalled());
    await waitFor(() =>
      expect(vi.mocked(console.warn)).toHaveBeenCalledWith(
        expect.stringContaining('skipped pin_index sync')
      )
    );
    expect(lastCallableName).toBeNull();
  });

  it('does not re-run migration once the per-user flag is set', async () => {
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', {
        students: [{ id: 's1', firstName: 'Ada', lastName: 'L', pin: '01' }],
      }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });
});

describe('useRosters — roster file envelope (M17 A4)', () => {
  it('reads a legacy bare-array Drive file identically to before (v1 back-compat)', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob([
          { id: 'a', firstName: 'Al', lastName: 'Pha', pin: '01' },
          { id: 'b', firstName: 'Be', lastName: 'Ta', pin: '02' },
        ])
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    const roster = result.current.rosters[0];
    expect(roster.students.map((s) => s.id)).toEqual(['a', 'b']);
    expect(roster.groups).toEqual([]);
    expect(roster.defaultOverridesByStudentId).toEqual({});
    expect(roster.loadError).toBeUndefined();
  });

  it('round-trips a standing default override written by the roster editor', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [],
          defaultOverridesByStudentId: {},
        })
      ),
      updateFileContent,
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    const standing = {
      timeMultiplier: 1.5 as const,
      readAloud: true,
      speechToText: true,
      tabWarningThreshold: 'off' as const,
      openAt: 1_700_000_000_000,
    };
    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' })],
        defaultOverridesByStudentId: { s1: standing },
      });
    });

    const body = await readBlobBody(updateFileContent.mock.calls[0][1] as Blob);
    expect(body.defaultOverridesByStudentId).toEqual({ s1: standing });

    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(driveBlob(body)),
    });
    const reload = renderHook(() => useRosters(mockUser));
    emitSnapshot(snapHandlers.length - 1, [
      metaDoc('r1', { driveFileId: 'file-1' }),
    ]);
    await waitFor(() => expect(reload.result.current.rosters).toHaveLength(1));
    expect(
      reload.result.current.rosters[0].defaultOverridesByStudentId
    ).toEqual({ s1: standing });
  });

  it('reads a v2 envelope, surfacing groups and default overrides', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' }), student({ id: 's2' })],
          groups: [{ id: 'g1', name: 'Reading Group', studentIds: ['s1'] }],
          defaultOverridesByStudentId: {
            s1: { timeMultiplier: 1.5, tabWarningThreshold: 'off' },
          },
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    const roster = result.current.rosters[0];
    expect(roster.groups).toEqual([
      { id: 'g1', name: 'Reading Group', studentIds: ['s1'] },
    ]);
    expect(roster.defaultOverridesByStudentId).toEqual({
      s1: { timeMultiplier: 1.5, tabWarningThreshold: 'off' },
    });
  });

  it('round-trips a standing `language` and drops a malformed tag', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' }), student({ id: 's2' })],
          groups: [],
          defaultOverridesByStudentId: {
            s1: { language: ' es ' },
            s2: { language: 'not a tag!' },
            s3: { language: 'aa' + '-abcdefgh'.repeat(4) },
          },
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    const overrides = result.current.rosters[0].defaultOverridesByStudentId;
    expect(overrides?.s1).toEqual({ language: 'es' });
    expect(overrides?.s2).toEqual({});
    expect(overrides?.s3).toEqual({});
  });

  it('drops malformed rubric snapshots but keeps points mode and valid ones', async () => {
    const validRubric = {
      id: 'r1',
      title: 'Essay rubric',
      criteria: [],
      createdAt: 1,
      updatedAt: 2,
    };
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [],
          defaultOverridesByStudentId: {
            s1: {
              rubricOverrideByQuestion: {
                q1: validRubric,
                q2: 'points',
                q3: {}, // no criteria/id/title — would throw on snapshot.criteria
                q4: { id: 'r4', title: 'No criteria', createdAt: 1 },
                q5: { ...validRubric, criteria: 'not-an-array' },
                q6: 'nonsense',
              },
            },
          },
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(
      result.current.rosters[0].defaultOverridesByStudentId?.s1
        ?.rubricOverrideByQuestion
    ).toEqual({ q1: validRubric, q2: 'points' });
  });

  it('drops non-string-array hiddenOptionIdsByQuestion entries from a hand-edited Drive file', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [],
          defaultOverridesByStudentId: {
            s1: {
              hiddenOptionIdsByQuestion: {
                q1: 'not-an-array',
                q2: [1, 'opt-a', null, 'opt-b'],
                q3: ['opt-c'],
              },
            },
          },
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() => expect(result.current.rosters).toHaveLength(1));
    expect(
      result.current.rosters[0].defaultOverridesByStudentId?.s1
        ?.hiddenOptionIdsByQuestion
    ).toEqual({ q2: ['opt-a', 'opt-b'], q3: ['opt-c'] });
  });

  it('writes the v2 envelope (not a bare array) on every save', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi
        .fn()
        .mockResolvedValue(driveBlob([student({ id: 's1' })])),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [
      metaDoc('r1', { driveFileId: 'file-1', studentCount: 1 }),
    ]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' })],
      });
    });

    const [, blob] = updateFileContent.mock.calls[0] as [string, Blob];
    const body = await readBlobBody(blob);
    expect(body).toMatchObject({
      version: 2,
      students: [expect.objectContaining({ id: 's1' })],
      groups: [],
      defaultOverridesByStudentId: {},
    });
  });

  it('round-trips a v1 file to v2 on the next save without dropping students', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi
        .fn()
        .mockResolvedValue(driveBlob([student({ id: 's1' })])),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(1)
    );

    await act(async () => {
      await result.current.updateRoster('r1', {
        groups: [{ id: 'g1', name: 'Group A', studentIds: ['s1'] }],
      });
    });

    const [, blob] = updateFileContent.mock.calls[0] as [string, Blob];
    const body = await readBlobBody(blob);
    expect(body.version).toBe(2);
    expect(body.students).toEqual([expect.objectContaining({ id: 's1' })]);
    expect(body.groups).toEqual([
      { id: 'g1', name: 'Group A', studentIds: ['s1'] },
    ]);
  });

  it('prunes dangling group and default-override entries when a student is deleted', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' }), student({ id: 's2' })],
          groups: [{ id: 'g1', name: 'G', studentIds: ['s1', 's2'] }],
          defaultOverridesByStudentId: {
            s1: { timeMultiplier: 2 },
            s2: { timeMultiplier: 1.5 },
          },
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(2)
    );

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' })],
      });
    });

    expect(result.current.rosters[0].groups).toEqual([
      { id: 'g1', name: 'G', studentIds: ['s1'] },
    ]);
    expect(result.current.rosters[0].defaultOverridesByStudentId).toEqual({
      s1: { timeMultiplier: 2 },
    });

    const [, blob] = updateFileContent.mock.calls[0] as [string, Blob];
    const body = await readBlobBody(blob);
    expect(body.groups[0].studentIds).toEqual(['s1']);
    expect(Object.keys(body.defaultOverridesByStudentId)).toEqual(['s1']);
  });

  it('prunes dangling entries after a ClassLink re-sync writes an updated student list', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [{ id: 'g1', name: 'G', studentIds: ['s1', 'stale-id'] }],
          defaultOverridesByStudentId: { 'stale-id': { timeMultiplier: 2 } },
        })
      ),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(1)
    );

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [
          student({ id: 's1' }),
          student({ id: 's3', classLinkSourcedId: 'cl-3' }),
        ],
      });
    });

    expect(result.current.rosters[0].groups?.[0]?.studentIds).toEqual(['s1']);
    expect(result.current.rosters[0].defaultOverridesByStudentId).toEqual({});
  });

  it('preserves groups and defaults when Drive read fails to parse (non-array, non-envelope)', async () => {
    currentDriveService = makeDriveService({
      downloadFile: vi.fn().mockResolvedValue(driveBlob({ not: 'valid' })),
    });
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);

    await waitFor(() =>
      expect(result.current.rosters[0]?.loadError).toBeTruthy()
    );
    expect(result.current.rosters[0].students).toEqual([]);
    expect(result.current.rosters[0].groups).toEqual([]);
  });
});

describe('useRosters — appendRosterGroups', () => {
  it('keeps a group another writer added after this tab loaded', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    const downloadFile = vi
      .fn()
      // Initial load: one group.
      .mockResolvedValueOnce(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
          defaultOverridesByStudentId: {},
        })
      )
      // The re-read: another tab has since saved 'g2'.
      .mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [
            { id: 'g1', name: 'Reds', studentIds: ['s1'] },
            { id: 'g2', name: 'Blues', studentIds: ['s1'] },
          ],
          defaultOverridesByStudentId: {},
        })
      );
    currentDriveService = makeDriveService({ updateFileContent, downloadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.groups).toHaveLength(1)
    );

    await act(async () => {
      await result.current.appendRosterGroups('r1', [
        { id: 'g3', name: 'Greens', studentIds: ['s1'] },
      ]);
    });

    const [, blob] = updateFileContent.mock.calls[0] as [string, Blob];
    const body = await readBlobBody(blob);
    expect(body.groups.map((g) => g.id)).toEqual(['g1', 'g2', 'g3']);
    expect(body.students).toEqual([expect.objectContaining({ id: 's1' })]);
    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    expect(mockUpdateDoc).toHaveBeenCalledWith('users/teacher-1/rosters/r1', {
      contentRev: expect.any(String) as string,
    });
  });

  it('drops ids already present rather than writing a duplicate', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
          defaultOverridesByStudentId: {},
        })
      ),
    });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.groups).toHaveLength(1)
    );

    await act(async () => {
      await result.current.appendRosterGroups('r1', [
        { id: 'g1', name: 'Reds renamed', studentIds: [] },
      ]);
    });

    expect(updateFileContent).not.toHaveBeenCalled();
  });

  it('prunes members who left the roster before writing', async () => {
    const updateFileContent = vi.fn().mockResolvedValue(undefined);
    currentDriveService = makeDriveService({
      updateFileContent,
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [],
          defaultOverridesByStudentId: {},
        })
      ),
    });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.students).toHaveLength(1)
    );

    await act(async () => {
      await result.current.appendRosterGroups('r1', [
        { id: 'g1', name: 'Mixed', studentIds: ['s1', 'gone'] },
      ]);
    });

    const [, blob] = updateFileContent.mock.calls[0] as [string, Blob];
    const body = await readBlobBody(blob);
    expect(body.groups[0].studentIds).toEqual(['s1']);
  });

  it('restores the previous groups when the Drive write fails', async () => {
    currentDriveService = makeDriveService({
      updateFileContent: vi.fn().mockRejectedValue(new Error('drive down')),
      downloadFile: vi.fn().mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
          defaultOverridesByStudentId: {},
        })
      ),
    });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.groups).toHaveLength(1)
    );

    await act(async () => {
      await expect(
        result.current.appendRosterGroups('r1', [
          { id: 'g2', name: 'Blues', studentIds: ['s1'] },
        ])
      ).rejects.toThrow('Failed to save groups to Drive');
    });

    expect(result.current.rosters[0].groups?.map((g) => g.id)).toEqual(['g1']);
  });

  it('refuses new groups while Drive is unavailable', async () => {
    currentDriveService = null;
    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: null })]);
    await waitFor(() => expect(result.current.rosters).toHaveLength(1));

    await act(async () => {
      await expect(
        result.current.appendRosterGroups('r1', [
          { id: 'g1', name: 'Reds', studentIds: ['s1'] },
        ])
      ).rejects.toThrow('Drive is unavailable');
    });
    expect(result.current.rosters[0].groups ?? []).toEqual([]);
  });

  it('leaves no stale cache behind for the next write when the Drive write fails', async () => {
    const updateFileContent = vi
      .fn()
      .mockRejectedValueOnce(new Error('drive down'))
      .mockResolvedValue(undefined);
    const downloadFile = vi
      .fn()
      // Initial load: this tab only knows about g1.
      .mockResolvedValueOnce(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
          defaultOverridesByStudentId: {},
        })
      )
      // The re-read inside appendRosterGroups: another tab has added g2.
      .mockResolvedValue(
        driveBlob({
          version: 2,
          students: [student({ id: 's1' })],
          groups: [
            { id: 'g1', name: 'Reds', studentIds: ['s1'] },
            { id: 'g2', name: 'Blues', studentIds: ['s1'] },
          ],
          defaultOverridesByStudentId: {},
        })
      );
    currentDriveService = makeDriveService({ updateFileContent, downloadFile });

    const { result } = renderHook(() => useRosters(mockUser));
    emitSnapshot(0, [metaDoc('r1', { driveFileId: 'file-1' })]);
    await waitFor(() =>
      expect(result.current.rosters[0]?.groups).toHaveLength(1)
    );

    await act(async () => {
      await expect(
        result.current.appendRosterGroups('r1', [
          { id: 'g3', name: 'Greens', studentIds: ['s1'] },
        ])
      ).rejects.toThrow('Failed to save groups to Drive');
    });

    await act(async () => {
      await result.current.updateRoster('r1', {
        students: [student({ id: 's1' })],
      });
    });

    const [, blob] = updateFileContent.mock.calls[1] as [string, Blob];
    const body = await readBlobBody(blob);
    expect(body.groups.map((g) => g.id)).toEqual(['g1', 'g2']);
  });
});
