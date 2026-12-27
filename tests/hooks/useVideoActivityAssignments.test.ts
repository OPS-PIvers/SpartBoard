import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import type {
  SharedVideoActivityAssignment,
  VideoActivityAssignmentSettings,
  VideoActivityMetadata,
  VideoActivityQuestion,
  VideoActivitySession,
  VideoActivitySessionOptions,
} from '@/types';

const DELETE_FIELD_SENTINEL = { __deleteFieldSentinel: true };

vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  deleteField: vi.fn(() => DELETE_FIELD_SENTINEL),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

vi.mock('@/hooks/useSessionViewCount', () => ({
  invalidateSessionViewCount: vi.fn(),
}));

const mockCallJoin = vi.fn();
const mockCallLeave = vi.fn();
const mockCreateGroup = vi.fn();
const mockPullContent = vi.fn();
const mockIsParticipant = vi.fn();
vi.mock('@/hooks/useSyncedVideoActivityGroups', () => ({
  callJoinSyncedVideoActivityGroup: (shareId: string): unknown =>
    mockCallJoin(shareId) as unknown,
  callLeaveSyncedVideoActivityGroup: (groupId: string): unknown =>
    mockCallLeave(groupId) as unknown,
  createSyncedVideoActivityGroup: (input: unknown): unknown =>
    mockCreateGroup(input) as unknown,
  pullSyncedVideoActivityContent: (groupId: string): unknown =>
    mockPullContent(groupId) as unknown,
  isSyncedVideoActivityGroupParticipant: (
    groupId: string,
    uid: string
  ): unknown => mockIsParticipant(groupId, uid) as unknown,
}));

const mockAddDoc = addDoc as Mock;
const mockCollection = collection as Mock;
const mockDoc = doc as Mock;
const mockGetDoc = getDoc as Mock;
const mockGetDocs = getDocs as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockUpdateDoc = updateDoc as Mock;
const mockWriteBatch = writeBatch as Mock;

const TEACHER_UID = 'teacher-1';

const ACTIVITY = {
  id: 'activity-1',
  title: 'Why does the sun shine?',
  driveFileId: 'drive-1',
  youtubeUrl: 'https://youtube.com/watch?v=abc',
  questions: [],
};

function makeSessionOptions(
  overrides: Partial<VideoActivitySessionOptions> = {}
): VideoActivitySessionOptions {
  return {
    tabWarningsEnabled: true,
    showResultToStudent: true,
    showCorrectAnswerToStudent: true,
    showCorrectOnBoard: false,
    shuffleQuestions: false,
    shuffleAnswerOptions: true,
    attemptLimit: 2,
    rewindOnIncorrectSeconds: 30,
    pointPenaltyOnIncorrect: 1,
    scoreVisibility: 'score-and-responses',
    ...overrides,
  };
}

function makeSettings(
  overrides: Partial<VideoActivityAssignmentSettings> = {}
): VideoActivityAssignmentSettings {
  return {
    className: 'Period 1',
    sessionSettings: {
      autoPlay: true,
      requireCorrectAnswer: false,
      allowSkipping: false,
    },
    ...overrides,
  };
}

describe('useVideoActivityAssignments — createAssignment persists sessionOptions', () => {
  const batchSet = vi.fn();
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    mockGetDocs.mockResolvedValue({ docs: [], empty: true });
    batchSet.mockReset();
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      set: batchSet,
      update: batchUpdate,
      commit: batchCommit,
    });
  });

  it('writes sessionOptions onto BOTH the assignment doc and the session doc', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const sessionOptions = makeSessionOptions();
    const settings = makeSettings({ sessionOptions });

    await act(async () => {
      await result.current.createAssignment(ACTIVITY, settings);
    });

    expect(batchSet).toHaveBeenCalledTimes(3);

    const assignmentPayload = batchSet.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    const sessionPayload = batchSet.mock.calls[1][1] as VideoActivitySession;

    expect(assignmentPayload.sessionOptions).toEqual(sessionOptions);
    expect(sessionPayload.sessionOptions).toEqual({
      ...sessionOptions,
      studentTabRules: true,
    });
  });

  it('writes the window on both docs in the create batch', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    await act(async () => {
      await result.current.createAssignment(
        ACTIVITY,
        makeSettings(),
        'active',
        undefined,
        undefined,
        undefined,
        undefined,
        { openAt: 10, closeAt: 20, dueAt: 30 }
      );
    });

    expect(batchCommit).toHaveBeenCalledOnce();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
    const window = { openAt: 10, closeAt: 20, dueAt: 30 };
    expect(batchSet.mock.calls[0][1]).toMatchObject(window);
    expect(batchSet.mock.calls[1][1]).toMatchObject(window);
  });

  it('strips page protections the admin gate has off', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const settings = makeSettings({
      sessionOptions: makeSessionOptions({
        blockCopyPaste: true,
        focusLevel: 'lock',
      }),
    });

    await act(async () => {
      await result.current.createAssignment(ACTIVITY, settings);
    });

    const sessionPayload = batchSet.mock.calls[1][1] as VideoActivitySession;
    expect(sessionPayload.sessionOptions).not.toHaveProperty('blockCopyPaste');
    expect(sessionPayload.sessionOptions).not.toHaveProperty('focusLevel');
  });

  it('stamps only student tab rules when no sessionOptions are provided', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const settings = makeSettings();

    await act(async () => {
      await result.current.createAssignment(ACTIVITY, settings);
    });

    const assignmentPayload = batchSet.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    const sessionPayload = batchSet.mock.calls[1][1] as Record<string, unknown>;

    expect('sessionOptions' in assignmentPayload).toBe(false);
    expect(sessionPayload.sessionOptions).toEqual({ studentTabRules: true });
  });

  it('persists scoreVisibility and periodNames on the assignment when provided', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const settings = makeSettings({
      scoreVisibility: 'score-responses-and-answers',
      periodNames: ['Period 1', 'Period 2'],
    });

    await act(async () => {
      await result.current.createAssignment(ACTIVITY, settings);
    });

    const assignmentPayload = batchSet.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(assignmentPayload.scoreVisibility).toBe(
      'score-responses-and-answers'
    );
    expect(assignmentPayload.periodNames).toEqual(['Period 1', 'Period 2']);
  });

  it('dedupes duplicate question ids before writing session.questions (Drive-sync guard)', async () => {
    const dupQuestion = (id: string): VideoActivityQuestion => ({
      id,
      text: 'What?',
      timestamp: 30,
      timeLimit: 30,
      type: 'MC',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      points: 1,
    });
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const activity = {
      ...ACTIVITY,
      questions: [dupQuestion('q1'), dupQuestion('q1'), dupQuestion('q2')],
    };

    await act(async () => {
      await result.current.createAssignment(activity, makeSettings());
    });

    const sessionPayload = batchSet.mock.calls[1][1] as VideoActivitySession;
    expect(sessionPayload.questions).toEqual([]);
    expect(sessionPayload.publicQuestions?.map((q) => q.id)).toEqual([
      'q1',
      'q2',
    ]);
    expect(JSON.stringify(sessionPayload)).not.toContain('correctAnswer');
    const keyPayload = batchSet.mock.calls[2][1] as {
      questions: { id: string }[];
    };
    expect(keyPayload.questions.map((q) => q.id)).toEqual(['q1', 'q2']);
  });
});

describe('useVideoActivityAssignments — updateAssignmentSettings mirrors policy options to session', () => {
  const batchUpdate = vi.fn();
  const batchCommit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockReturnValue('coll-ref');
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      set: vi.fn(),
      update: batchUpdate,
      commit: batchCommit,
    });
  });

  it('mirrors a sessionOptions patch to the session doc', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const sessionOptions = makeSessionOptions({ attemptLimit: 5 });

    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        sessionOptions,
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);

    const sessionDocPath = batchUpdate.mock.calls[1][0] as string;
    const sessionPatch = batchUpdate.mock.calls[1][1] as Record<
      string,
      unknown
    >;
    expect(sessionDocPath).toContain('video_activity_sessions/assignment-1');
    expect(sessionPatch).toEqual({ sessionOptions, updatedBy: TEACHER_UID });
  });

  it('retargets classes on both docs with Edit classes', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    vi.mocked(getDoc).mockResolvedValueOnce({
      data: () => ({ classIds: ['old-cl', 'stale-cl', 'classroom:c1'] }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>);
    await act(async () => {
      await result.current.setAssignmentClasses('assignment-1', {
        rosterIds: ['r1', 'r2'],
        classIds: ['cl-1'],
        periodNames: ['Period 1', 'Period 2'],
        classPeriodByClassId: { 'cl-1': 'Period 1' },
        removedClassIds: ['old-cl'],
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);
    expect(batchUpdate.mock.calls[0][1]).toMatchObject({
      rosterIds: ['r1', 'r2'],
      periodNames: ['Period 1', 'Period 2'],
    });
    expect(batchUpdate.mock.calls[1][0]).toContain(
      'video_activity_sessions/assignment-1'
    );
    expect(batchUpdate.mock.calls[1][1]).toEqual({
      rosterIds: ['r1', 'r2'],
      classIds: ['cl-1', 'classroom:c1'],
      removedClasses: { classIds: ['old-cl'], periodNames: [] },
      classId: 'cl-1',
      periodNames: ['Period 1', 'Period 2'],
      classPeriodByClassId: { 'cl-1': 'Period 1' },
    });
    expect(batchCommit).toHaveBeenCalledTimes(1);
  });

  it('mirrors className to the session doc as assignmentName', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        className: 'Period 2 Renamed',
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);
    const sessionPatch = batchUpdate.mock.calls[1][1] as Record<
      string,
      unknown
    >;
    expect(sessionPatch).toEqual({
      assignmentName: 'Period 2 Renamed',
      updatedBy: TEACHER_UID,
    });
  });

  it('mirrors periodNames to the session doc', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        periodNames: ['Period 3', 'Period 4'],
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);
    const sessionPatch = batchUpdate.mock.calls[1][1] as Record<
      string,
      unknown
    >;
    expect(sessionPatch).toEqual({
      periodNames: ['Period 3', 'Period 4'],
      updatedBy: TEACHER_UID,
    });
  });

  it('writes changed rules by field path and the window on both docs', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        sessionOptionEdits: { attemptLimit: 3, showResultToStudent: false },
        openAt: 100,
        dueAt: null,
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);
    const assignmentPatch = batchUpdate.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(assignmentPatch).toMatchObject({
      'sessionOptions.attemptLimit': 3,
      'sessionOptions.showResultToStudent': false,
      openAt: 100,
      dueAt: null,
    });
    expect(assignmentPatch).not.toHaveProperty('sessionOptions');
    expect(batchUpdate.mock.calls[1][1]).toEqual({
      'sessionOptions.attemptLimit': 3,
      'sessionOptions.showResultToStudent': false,
      openAt: 100,
      dueAt: null,
      updatedBy: TEACHER_UID,
    });
  });

  it('writes per-period window edits as row field paths on both docs', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        periodAccessEdits: { 'cl.1': { closeAt: 500 } },
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(2);
    for (const call of batchUpdate.mock.calls) {
      const pathArg = call.find(
        (arg: unknown) =>
          typeof arg === 'object' && arg !== null && 'segments' in arg
      ) as { segments: string[] } | undefined;
      expect(pathArg?.segments).toEqual(['periodAccess', 'cl.1', 'closeAt']);
      expect(call[call.indexOf(pathArg) + 1]).toBe(500);
    }
  });

  it('does not touch the session doc when no student-visible field changes', async () => {
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );

    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        scoreVisibility: 'score-only',
        scorePublishedAt: 1700000000000,
      });
    });

    expect(batchUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('useVideoActivityAssignments — shareAssignment + import', () => {
  const batchSet = vi.fn();
  const batchCommit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, name: string) => name);
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchSet.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      set: batchSet,
      update: vi.fn(),
      commit: batchCommit,
    });
    mockAddDoc.mockReset();
    mockUpdateDoc.mockReset().mockResolvedValue(undefined);
    mockCreateGroup.mockReset().mockResolvedValue(undefined);
    mockCallJoin.mockReset();
    mockCallLeave.mockReset().mockResolvedValue({ remainingParticipants: 0 });
    mockPullContent.mockReset();
    mockIsParticipant.mockReset();
    mockIsParticipant.mockResolvedValue(true);
  });

  const ACTIVITY_DATA = {
    id: 'activity-1',
    title: 'Photosynthesis',
    youtubeUrl: 'https://youtube.com/watch?v=abc',
    questions: [],
    createdAt: 100,
    updatedAt: 200,
  };

  function seedAssignmentSnap(overrides: Record<string, unknown> = {}): {
    exists: () => boolean;
    data: () => Record<string, unknown>;
  } {
    return {
      exists: () => true,
      data: () => ({
        id: 'assign-1',
        activityId: 'activity-1',
        teacherUid: TEACHER_UID,
        sessionSettings: {
          autoPlay: false,
          requireCorrectAnswer: true,
          allowSkipping: false,
        },
        ...overrides,
      }),
    };
  }

  function seedMetadataSnap(overrides: Record<string, unknown> = {}): {
    exists: () => boolean;
    data: () => Record<string, unknown>;
  } {
    return {
      exists: () => true,
      data: () => ({
        id: 'activity-1',
        title: 'Photosynthesis',
        youtubeUrl: 'https://youtube.com/watch?v=abc',
        driveFileId: 'drive-1',
        questionCount: 0,
        createdAt: 100,
        updatedAt: 100,
        ...overrides,
      }),
    };
  }

  it('shareAssignment auto-creates a synced group when source has none', async () => {
    mockGetDoc
      .mockResolvedValueOnce(seedAssignmentSnap())
      .mockResolvedValueOnce(seedMetadataSnap());
    mockAddDoc.mockResolvedValue({ id: 'share-abc' });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    let url = '';
    await act(async () => {
      url = await result.current.shareAssignment('assign-1', ACTIVITY_DATA);
    });

    expect(mockCreateGroup).toHaveBeenCalledTimes(1);
    const groupArg = mockCreateGroup.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(groupArg.uid).toBe(TEACHER_UID);
    expect(groupArg.title).toBe('Photosynthesis');
    expect(typeof groupArg.groupId).toBe('string');

    expect(mockUpdateDoc).toHaveBeenCalledTimes(1);
    const linkagePatch = mockUpdateDoc.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    const sync = linkagePatch.sync as {
      groupId: string;
      lastSyncedVersion: number;
    };
    expect(sync.groupId).toBe(groupArg.groupId);
    expect(sync.lastSyncedVersion).toBe(1);

    expect(mockAddDoc).toHaveBeenCalledTimes(1);
    const sharePayload = mockAddDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(sharePayload.originalAuthor).toBe(TEACHER_UID);
    expect(sharePayload.syncGroupId).toBe(groupArg.groupId);
    expect(url).toContain('/share/video-activity/share-abc');
  });

  it('shareAssignment reuses an existing syncGroupId when source already has one', async () => {
    mockGetDoc
      .mockResolvedValueOnce(seedAssignmentSnap())
      .mockResolvedValueOnce(
        seedMetadataSnap({
          sync: { groupId: 'existing-group', lastSyncedVersion: 3 },
        })
      );
    mockAddDoc.mockResolvedValue({ id: 'share-xyz' });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.shareAssignment('assign-1', ACTIVITY_DATA);
    });

    expect(mockCreateGroup).not.toHaveBeenCalled();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
    const sharePayload = mockAddDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(sharePayload.syncGroupId).toBe('existing-group');
  });

  it('shareAssignment omits syncGroupId when the sharer has left the existing group', async () => {
    mockGetDoc
      .mockResolvedValueOnce(seedAssignmentSnap())
      .mockResolvedValueOnce(
        seedMetadataSnap({
          sync: { groupId: 'left-group', lastSyncedVersion: 3 },
        })
      );
    mockIsParticipant.mockResolvedValue(false);
    mockAddDoc.mockResolvedValue({ id: 'share-xyz' });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.shareAssignment('assign-1', ACTIVITY_DATA);
    });

    expect(mockIsParticipant).toHaveBeenCalledWith('left-group', TEACHER_UID);
    expect(mockCreateGroup).not.toHaveBeenCalled();
    const sharePayload = mockAddDoc.mock.calls[0][1] as Record<string, unknown>;
    expect(sharePayload).not.toHaveProperty('syncGroupId');
  });

  it('shareAssignment throws when source activity is missing from local library', async () => {
    mockGetDoc
      .mockResolvedValueOnce(seedAssignmentSnap())
      .mockResolvedValueOnce({ exists: () => false, data: () => ({}) });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await expect(
      result.current.shareAssignment('assign-1', ACTIVITY_DATA)
    ).rejects.toThrow(/Source activity is missing/);
  });

  it('shareAssignment rolls back the metadata sync linkage when addDoc fails', async () => {
    mockGetDoc
      .mockResolvedValueOnce(seedAssignmentSnap())
      .mockResolvedValueOnce(seedMetadataSnap());
    mockAddDoc.mockRejectedValue(new Error('share write denied'));

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await expect(
      result.current.shareAssignment('assign-1', ACTIVITY_DATA)
    ).rejects.toThrow(/share write denied/);

    expect(mockUpdateDoc).toHaveBeenCalledTimes(2);
    const rollbackPatch = mockUpdateDoc.mock.calls[1][1] as Record<
      string,
      unknown
    >;
    expect(rollbackPatch.sync).toBe(DELETE_FIELD_SENTINEL);
  });

  it('shareAssignment does NOT roll back metadata when source already had a syncGroupId', async () => {
    mockGetDoc
      .mockResolvedValueOnce(seedAssignmentSnap())
      .mockResolvedValueOnce(
        seedMetadataSnap({
          sync: { groupId: 'pre-existing', lastSyncedVersion: 5 },
        })
      );
    mockAddDoc.mockRejectedValue(new Error('share write denied'));

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await expect(
      result.current.shareAssignment('assign-1', ACTIVITY_DATA)
    ).rejects.toThrow(/share write denied/);

    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('peekSharedAssignment returns null for missing shareId', async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => false,
      data: () => ({}),
    });
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    const out = await result.current.peekSharedAssignment('nope');
    expect(out).toBeNull();
  });

  it.each([
    [true, 'group-1'],
    [false, undefined],
  ])(
    'peekSharedAssignment with author participant=%s offers syncGroupId %s',
    async (participant, expected) => {
      mockIsParticipant.mockResolvedValue(participant);
      mockGetDoc.mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          title: 'Shared Activity',
          originalAuthor: 'author-1',
          syncGroupId: 'group-1',
        }),
      });
      const { result } = renderHook(() =>
        useVideoActivityAssignments(TEACHER_UID)
      );
      const out = await result.current.peekSharedAssignment('share-1');
      expect(out?.syncGroupId).toBe(expected);
      expect(out?.title).toBe('Shared Activity');
      expect(mockIsParticipant).toHaveBeenCalledWith('group-1', 'author-1');
    }
  );

  it('importSharedAssignment in copy mode does not call sync-group join', async () => {
    const sharedDoc: SharedVideoActivityAssignment = {
      id: 'share-1',
      title: 'Shared Activity',
      youtubeUrl: 'https://youtube.com/watch?v=def',
      questions: [],
      createdAt: 100,
      updatedAt: 200,
      assignmentSettings: {
        sessionSettings: {
          autoPlay: false,
          requireCorrectAnswer: true,
          allowSkipping: false,
        },
      },
      originalAuthor: 'teacher-A',
      sharedAt: 300,
      syncGroupId: 'group-x',
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });

    const newMeta: VideoActivityMetadata = {
      id: 'imported-activity',
      title: 'Shared Activity',
      youtubeUrl: 'https://youtube.com/watch?v=def',
      driveFileId: 'imported-drive',
      questionCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const saveActivity = vi.fn().mockResolvedValue(newMeta);

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.importSharedAssignment('share-1', {
        mode: 'copy',
        saveActivity,
      });
    });
    expect(saveActivity).toHaveBeenCalledTimes(1);
    expect(mockCallJoin).not.toHaveBeenCalled();
    expect(mockPullContent).not.toHaveBeenCalled();
  });

  it.each([
    ['non-member', false],
    ['member', true],
  ])(
    'importSharedAssignment keeps plc linkage only for a PLC member (%s)',
    async (_l, member) => {
      mockGetDoc.mockResolvedValueOnce({
        exists: () => true,
        data: () =>
          ({
            id: 'share-plc',
            title: 'T',
            youtubeUrl: 'https://youtube.com/watch?v=def',
            questions: [],
            createdAt: 1,
            updatedAt: 1,
            assignmentSettings: {
              sessionSettings: {
                autoPlay: false,
                requireCorrectAnswer: true,
                allowSkipping: false,
              },
              plc: {
                id: 'plc-x',
                name: 'X',
                sheetUrl: 'https://docs.google.com/spreadsheets/d/s',
                memberEmails: ['a@b.c'],
              },
            },
            originalAuthor: 'teacher-A',
            sharedAt: 1,
          }) as unknown as SharedVideoActivityAssignment,
      });
      const set = vi.fn();
      mockWriteBatch.mockReturnValue({
        set,
        update: vi.fn(),
        commit: vi.fn().mockResolvedValue(undefined),
      });
      const saveActivity = vi.fn().mockResolvedValue({
        id: 'imp',
        title: 'T',
        youtubeUrl: 'https://youtube.com/watch?v=def',
        driveFileId: 'd',
        questionCount: 0,
        createdAt: 1,
        updatedAt: 1,
      });
      const { result } = renderHook(() =>
        useVideoActivityAssignments(TEACHER_UID)
      );
      await act(async () => {
        await result.current.importSharedAssignment('share-plc', {
          mode: 'copy',
          saveActivity,
          isPlcMember: (id) => member && id === 'plc-x',
          livePlcLinkage: (id) => ({
            id,
            name: 'X',
            sheetUrl: 'https://docs.google.com/spreadsheets/d/live',
            memberEmails: [],
          }),
        });
      });
      expect(set).toHaveBeenCalled();
      const written = JSON.stringify(set.mock.calls);
      if (member) expect(written).toContain('plc-x');
      else expect(written).not.toContain('plc-x');
      expect(written).not.toContain('spreadsheets/d/s"');
      if (member) expect(written).toContain('spreadsheets/d/live');
    }
  );

  it('importSharedAssignment in sync mode joins the group and attaches linkage', async () => {
    const sharedDoc: SharedVideoActivityAssignment = {
      id: 'share-2',
      title: 'Synced Activity',
      youtubeUrl: 'https://youtube.com/watch?v=ghi',
      questions: [],
      createdAt: 100,
      updatedAt: 200,
      assignmentSettings: {
        sessionSettings: {
          autoPlay: false,
          requireCorrectAnswer: true,
          allowSkipping: false,
        },
      },
      originalAuthor: 'teacher-A',
      sharedAt: 300,
      syncGroupId: 'group-sync',
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });
    mockCallJoin.mockResolvedValue({
      groupId: 'group-sync',
      version: 7,
      alreadyJoined: false,
    });
    mockPullContent.mockResolvedValue({
      title: 'Synced Activity',
      youtubeUrl: 'https://youtube.com/watch?v=ghi',
      questions: [],
      version: 7,
    });

    const newMeta: VideoActivityMetadata = {
      id: 'imported-2',
      title: 'Synced Activity',
      youtubeUrl: 'https://youtube.com/watch?v=ghi',
      driveFileId: 'imported-drive-2',
      questionCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const saveActivity = vi.fn().mockResolvedValue(newMeta);
    const attachSyncLinkage = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.importSharedAssignment('share-2', {
        mode: 'sync',
        saveActivity,
        attachSyncLinkage,
      });
    });

    expect(mockCallJoin).toHaveBeenCalledWith('share-2');
    expect(mockPullContent).toHaveBeenCalledWith('group-sync');
    expect(attachSyncLinkage).toHaveBeenCalledWith('imported-2', {
      groupId: 'group-sync',
      lastSyncedVersion: 7,
    });
  });

  it('importSharedAssignment rolls back the synced-group join when downstream save fails', async () => {
    const sharedDoc: SharedVideoActivityAssignment = {
      id: 'share-3',
      title: 'Failing import',
      youtubeUrl: 'https://youtube.com/watch?v=jkl',
      questions: [],
      createdAt: 100,
      updatedAt: 200,
      assignmentSettings: {
        sessionSettings: {
          autoPlay: false,
          requireCorrectAnswer: true,
          allowSkipping: false,
        },
      },
      originalAuthor: 'teacher-A',
      sharedAt: 300,
      syncGroupId: 'group-fail',
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });
    mockCallJoin.mockResolvedValue({
      groupId: 'group-fail',
      version: 1,
      alreadyJoined: false,
    });
    mockPullContent.mockRejectedValue(new Error('canonical fetch failed'));

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await expect(
      result.current.importSharedAssignment('share-3', {
        mode: 'sync',
        saveActivity: vi
          .fn<
            (
              activity: import('@/types').VideoActivityData
            ) => Promise<VideoActivityMetadata>
          >()
          .mockResolvedValue({
            id: 'imported-3',
            title: 'Failing import',
            youtubeUrl: 'https://youtube.com/watch?v=jkl',
            driveFileId: 'd',
            questionCount: 0,
            createdAt: 1,
            updatedAt: 1,
          }),
      })
    ).rejects.toThrow(/canonical fetch failed/);
    expect(mockCallLeave).toHaveBeenCalledWith('group-fail');
  });

  it('importSharedAssignment keeps an existing group membership when the import fails', async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        title: 'Again',
        youtubeUrl: 'https://youtube.com/watch?v=jkl',
        questions: [],
        assignmentSettings: { sessionSettings: {} },
        originalAuthor: 'teacher-A',
        syncGroupId: 'group-mine',
      }),
    });
    mockCallJoin.mockResolvedValue({
      groupId: 'group-mine',
      version: 1,
      alreadyJoined: true,
    });
    mockPullContent.mockRejectedValue(new Error('canonical fetch failed'));
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await expect(
      result.current.importSharedAssignment('share-5', {
        mode: 'sync',
        saveActivity: vi.fn(),
      })
    ).rejects.toThrow(/canonical fetch failed/);
    mockPullContent.mockResolvedValue({
      title: 'Again',
      youtubeUrl: 'https://youtube.com/watch?v=jkl',
      questions: [],
      version: 1,
    });
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        title: 'Again',
        youtubeUrl: 'https://youtube.com/watch?v=jkl',
        questions: [],
        assignmentSettings: { sessionSettings: {} },
        originalAuthor: 'teacher-A',
        syncGroupId: 'group-mine',
      }),
    });
    await expect(
      result.current.importSharedAssignment('share-5', {
        mode: 'sync',
        saveActivity: vi.fn().mockRejectedValue(new Error('drive full')),
      })
    ).rejects.toThrow(/drive full/);
    expect(mockCallLeave).not.toHaveBeenCalled();
  });

  it('importSharedAssignment rolls back the synced-group join when attachSyncLinkage fails', async () => {
    const sharedDoc: SharedVideoActivityAssignment = {
      id: 'share-4',
      title: 'Linkage-attach failure',
      youtubeUrl: 'https://youtube.com/watch?v=mno',
      questions: [],
      createdAt: 100,
      updatedAt: 200,
      assignmentSettings: {
        sessionSettings: {
          autoPlay: false,
          requireCorrectAnswer: true,
          allowSkipping: false,
        },
      },
      originalAuthor: 'teacher-A',
      sharedAt: 300,
      syncGroupId: 'group-attach-fail',
    };
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => sharedDoc,
    });
    mockCallJoin.mockResolvedValue({
      groupId: 'group-attach-fail',
      version: 4,
      alreadyJoined: false,
    });
    mockPullContent.mockResolvedValue({
      title: 'Linkage-attach failure',
      youtubeUrl: 'https://youtube.com/watch?v=mno',
      questions: [],
      version: 4,
    });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await expect(
      result.current.importSharedAssignment('share-4', {
        mode: 'sync',
        saveActivity: vi
          .fn<
            (
              activity: import('@/types').VideoActivityData
            ) => Promise<VideoActivityMetadata>
          >()
          .mockResolvedValue({
            id: 'imported-4',
            title: 'Linkage-attach failure',
            youtubeUrl: 'https://youtube.com/watch?v=mno',
            driveFileId: 'd',
            questionCount: 0,
            createdAt: 1,
            updatedAt: 1,
          }),
        attachSyncLinkage: vi
          .fn()
          .mockRejectedValue(new Error('metadata patch denied')),
      })
    ).rejects.toThrow(/metadata patch denied/);
    expect(mockCallLeave).toHaveBeenCalledWith('group-attach-fail');
  });
});

describe('useVideoActivityAssignments — publishAssignmentScores', () => {
  const batchUpdate = vi.fn();
  const batchSet = vi.fn();
  const batchCommit = vi.fn();

  const activityData = {
    id: 'act-pub-1',
    title: 'Score Publishing Test',
    youtubeUrl: 'https://youtube.com/watch?v=test',
    questions: [
      {
        id: 'q0',
        text: 'Q0',
        type: 'MC' as const,
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c'],
        timeLimit: 30,
        timestamp: 10,
        points: 1,
      },
      {
        id: 'q1',
        text: 'Q1',
        type: 'MC' as const,
        correctAnswer: 'b',
        incorrectAnswers: ['a', 'c'],
        timeLimit: 30,
        timestamp: 60,
        points: 1,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  };

  const ASSIGNMENT_ID = 'assign-pub-1';

  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockReturnValue(() => undefined);
    batchUpdate.mockReset();
    batchSet.mockReset();
    batchCommit.mockReset().mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      update: batchUpdate,
      set: batchSet,
      commit: batchCommit,
    });
    mockGetDoc.mockResolvedValue({ data: () => undefined });
  });

  it('writes each response score and verdicts to its grade doc too', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5000);
    const refStudent = { id: 's1' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          id: 's1',
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            completedAt: 9000,
            completedAttempts: 2,
            answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
          }),
        },
      ],
    });
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityData,
        'score-and-responses'
      );
    });
    const patch = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    )?.[1] as { score: number; answers: { isCorrect?: boolean }[] };
    expect(batchSet).toHaveBeenCalledWith(
      `video_activity_sessions/${ASSIGNMENT_ID}/grades/s1`,
      {
        score: patch.score,
        isCorrect: { q0: patch.answers[0].isCorrect },
        attempt: 2,
        updatedAt: 9000,
      }
    );
  });

  it('scores a live session over the asked questions only', async () => {
    mockGetDoc.mockResolvedValue({
      data: () => ({
        sessionMode: 'teacher',
        live: { askedQuestionIds: ['q1'], skippedQuestionIds: ['q0'] },
      }),
    });
    const refLive = { id: 'r-live' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refLive,
          data: () => ({
            studentUid: 's1',
            answers: [{ questionId: 'q1', answer: 'b', answeredAt: 1 }],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    let scored: { id: string }[] = [];
    await act(async () => {
      const out = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityData,
        'score-only'
      );
      scored = out.scoredQuestions;
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refLive
    );
    if (!responseCall) throw new Error('expected update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(100);
    expect(scored.map((q) => q.id)).toEqual(['q1']);
  });

  it('computes score correctly when activityData.questions has no duplicates', async () => {
    const refPartial = { id: 'r-partial' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refPartial,
          data: () => ({
            studentUid: 's1',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q1', answer: 'wrong', answeredAt: 2 },
            ],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityData,
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refPartial
    );
    if (!responseCall) throw new Error('expected update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('deduplicates duplicate question IDs before computing pointsMax for unanswered questions (Drive-sync duplication guard)', async () => {
    const activityWithDupQ0 = {
      ...activityData,
      questions: [...activityData.questions, { ...activityData.questions[0] }],
    };

    const refStudent = { id: 'r-student' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            answers: [{ questionId: 'q1', answer: 'b', answeredAt: 1 }],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityWithDupQ0,
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('deduplicates duplicate answers before computing pointsEarned/pointsMax in the grading loop', async () => {
    const refStudent = { id: 'r-dup-answer' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            answers: [
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
              { questionId: 'q1', answer: 'wrong', answeredAt: 2 },
            ],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityData,
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(50);
  });

  it('credits the first entry by list position, never a later duplicate with an earlier answeredAt', async () => {
    const refStudent = { id: 'r-reverse-order' };
    mockGetDocs.mockResolvedValueOnce({
      docs: [
        {
          ref: refStudent,
          data: () => ({
            studentUid: 's1',
            answers: [
              { questionId: 'q0', answer: 'b', answeredAt: 2 },
              { questionId: 'q0', answer: 'a', answeredAt: 1 },
            ],
          }),
        },
      ],
    });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityData,
        'score-only'
      );
    });

    const responseCall = batchUpdate.mock.calls.find(
      ([ref]) => ref === refStudent
    );
    if (!responseCall) throw new Error('expected update on response ref');
    expect((responseCall[1] as { score: number }).score).toBe(0);
  });

  it('scores every response across more than one page (limit + cursor paging)', async () => {
    const RESPONSES_PAGE_SIZE = 500;

    const makeDoc = (i: number) => {
      const ref = { id: `r-${i}` };
      return {
        ref,
        data: () => ({
          studentUid: `s${i}`,
          answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
        }),
      };
    };

    const page1 = Array.from({ length: RESPONSES_PAGE_SIZE }, (_, i) =>
      makeDoc(i)
    );
    const page2 = [
      makeDoc(RESPONSES_PAGE_SIZE),
      makeDoc(RESPONSES_PAGE_SIZE + 1),
    ];
    const totalResponses = page1.length + page2.length;

    mockGetDocs
      .mockResolvedValueOnce({ docs: page1 })
      .mockResolvedValueOnce({ docs: page2 });

    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    let publishResult: { responsesUpdated: number } | undefined;
    await act(async () => {
      publishResult = await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        activityData,
        'score-only'
      );
    });

    expect(mockGetDocs).toHaveBeenCalledTimes(2);

    expect(publishResult?.responsesUpdated).toBe(totalResponses);
    const scoredRefIds = new Set(
      batchUpdate.mock.calls
        .filter(([ref]) => (ref as { id?: string }).id?.startsWith('r-'))
        .map(([ref]) => (ref as { id: string }).id)
    );
    expect(scoredRefIds.size).toBe(totalResponses);
    for (let i = 0; i < totalResponses; i++) {
      expect(scoredRefIds.has(`r-${i}`)).toBe(true);
    }

    const firstPageCall = batchUpdate.mock.calls.find(
      ([ref]) => (ref as { id: string }).id === 'r-0'
    );
    const secondPageCall = batchUpdate.mock.calls.find(
      ([ref]) => (ref as { id: string }).id === `r-${RESPONSES_PAGE_SIZE}`
    );
    expect((firstPageCall?.[1] as { score: number }).score).toBe(50);
    expect((secondPageCall?.[1] as { score: number }).score).toBe(50);
  });
});

describe('useVideoActivityAssignments — deleteAssignment', () => {
  it('deletes each response grade doc with its response', async () => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockOnSnapshot.mockReturnValue(() => undefined);
    const batchDelete = vi.fn();
    mockWriteBatch.mockReturnValue({
      delete: batchDelete,
      commit: vi.fn().mockResolvedValue(undefined),
    });
    mockGetDocs.mockResolvedValueOnce({ docs: [{ id: 'r1', ref: 'resp-r1' }] });
    const { result } = renderHook(() =>
      useVideoActivityAssignments(TEACHER_UID)
    );
    await act(async () => {
      await result.current.deleteAssignment('a1');
    });
    expect(batchDelete).toHaveBeenCalledWith('resp-r1');
    expect(batchDelete).toHaveBeenCalledWith(
      'video_activity_sessions/a1/grades/r1'
    );
  });
});
