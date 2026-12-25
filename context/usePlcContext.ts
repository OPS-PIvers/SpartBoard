import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  flattenSearchGroups,
  searchPlcRecords,
  type PlcSearchGroup,
  type PlcSearchRecord,
  type PlcSearchResult,
} from '@/components/plc/search/plcSearchIndex';
import { useAuth } from '@/context/useAuth';
import { usePlcShownKinds } from '@/hooks/usePlcShownKinds';
import { withShownPlcKinds } from '@/utils/plcVideoResults';
import { usePlcSharedBoards } from '@/hooks/usePlcSharedBoards';
import type {
  Plc,
  PlcActivityEvent,
  PlcActivityType,
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcDoc,
  PlcMeeting,
  PlcMember,
  PlcNote,
  PlcPresence,
  PlcQuizEntry,
  PlcRole,
  PlcVideoActivityEntry,
} from '@/types';
import { getPlcMembers, getPlcRole } from '@/utils/plc';
import { filterWhoIsHere } from '@/hooks/usePlcPresence';
import type { PlcSectionId } from '@/components/plc/sections';

export interface PlcSlice<T> {
  data: T;
  loading: boolean;
  error: Error | null;
  enabled: boolean;
}

export interface PlcPresenceEntry extends Omit<PlcPresence, 'section'> {
  section: PlcSectionId | 'meeting';
}

export type PlcActivityEntry = PlcActivityEvent;

export type { PlcActivityType };

export interface PlcStoreState {
  root: Plc | null;
  members: PlcMember[];
  notes: PlcSlice<PlcNote[]>;
  docs: PlcSlice<PlcDoc[]>;
  quizzes: PlcSlice<PlcQuizEntry[]>;
  videoActivities: PlcSlice<PlcVideoActivityEntry[]>;
  assessments: PlcSlice<PlcCommonAssessment[]>;
  aggregates: PlcSlice<PlcAssessmentAggregate[]>;
  meetings: PlcSlice<PlcMeeting[]>;
  presence: PlcPresenceEntry[];
  activity: PlcActivityEntry[];
}

export interface PlcActions {
  setMemberRole: (uid: string, role: PlcRole) => Promise<void>;
  transferLead: (toUid: string) => Promise<void>;
  removeMember: (uid: string) => Promise<void>;
  leavePlc: () => Promise<void>;
  renamePlc: (name: string) => Promise<void>;
  createNote: (input: {
    title: string;
    body: string;
    kind?: 'freeform' | 'meeting';
    meetingId?: string | null;
    actionItems?: PlcNote['actionItems'];
  }) => Promise<string>;
  updateNote: (
    noteId: string,
    patch: {
      title?: string;
      body?: string;
      kind?: 'freeform' | 'meeting';
      meetingId?: string | null;
      actionItems?: PlcNote['actionItems'];
      deletedAt?: number | null;
    },
    options?: { expectedVersion?: number }
  ) => Promise<void>;
  deleteNote: (noteId: string, expectedVersion?: number) => Promise<void>;
  restoreNote: (noteId: string, expectedVersion?: number) => Promise<void>;
  createDoc: (input: { title: string; url: string }) => Promise<string>;
  updateDoc: (
    docId: string,
    patch: { title?: string; url?: string }
  ) => Promise<void>;
  deleteDoc: (docId: string) => Promise<void>;
  restoreDoc: (docId: string) => Promise<void>;
  updateAssessment: (
    assessmentId: string,
    patch: {
      title?: string;
      unitLabel?: string;
      opensAt?: number | null;
      dueAt?: number | null;
      status?: PlcCommonAssessment['status'];
    }
  ) => Promise<void>;
  deleteAssessment: (assessmentId: string) => Promise<void>;
  restoreAssessment: (assessmentId: string) => Promise<void>;
  archiveQuiz: (target: {
    plcQuizId: string | null;
    assessmentId: string | null;
  }) => Promise<void>;
  restoreQuiz: (target: {
    plcQuizId: string | null;
    assessmentId: string | null;
  }) => Promise<void>;
  createMeeting: (input?: {
    facilitatorUid?: string;
    assessmentIds?: string[];
    attendeeUids?: string[];
    agenda?: string;
  }) => Promise<string>;
  updateMeeting: (
    meetingId: string,
    patch: {
      attendeeUids?: string[];
      assessmentIds?: string[];
      agenda?: string;
      decisions?: PlcMeeting['decisions'];
      actionItems?: PlcMeeting['actionItems'];
      notesBody?: string;
      status?: PlcMeeting['status'];
    }
  ) => Promise<void>;
  saveMeeting: (
    meetingId: string,
    input?: {
      attendeeUids?: string[];
      assessmentIds?: string[];
      agenda?: string;
      decisions?: PlcMeeting['decisions'];
      actionItems?: PlcMeeting['actionItems'];
      notesBody?: string;
    }
  ) => Promise<string[]>;
  deleteMeeting: (meetingId: string) => Promise<void>;
  restoreMeeting: (meetingId: string) => Promise<void>;
  promoteMeetingActionItems: (meetingId: string) => Promise<string[]>;
}

export interface PlcStore {
  plcId: string;
  getState: () => PlcStoreState;
  subscribe: (listener: () => void) => () => void;
  setState: (next: PlcStoreState) => void;
}

export function createPlcStore(
  plcId: string,
  initial: PlcStoreState
): PlcStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    plcId,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState: (next) => {
      state = next;
      for (const listener of listeners) listener();
    },
  };
}

export const PlcStoreContext = createContext<PlcStore | null>(null);
export const PlcActionsContext = createContext<PlcActions | null>(null);

export const PlcStartSearchContext = createContext<() => void>(() => undefined);

const noopSubscribe = (): (() => void) => () => undefined;
const getNullSnapshot = (): null => null;

export function usePlcStore(): PlcStore | null {
  return useContext(PlcStoreContext);
}

export function usePlcSelector<T>(
  selector: (s: PlcStoreState) => T
): T | undefined {
  const store = useContext(PlcStoreContext);
  const lastSnapshotRef = useRef<{ value: T } | null>(null);

  return useSyncExternalStore<T | undefined>(
    store ? store.subscribe : noopSubscribe,
    store
      ? () => {
          const next = selector(store.getState());
          const cached = lastSnapshotRef.current;
          if (cached && Object.is(cached.value, next)) return cached.value;
          lastSnapshotRef.current = { value: next };
          return next;
        }
      : (getNullSnapshot as () => T | undefined)
  );
}

export function usePlcSubcollection<T>(
  plcId: string | null,
  pick: (s: PlcStoreState) => PlcSlice<T> | null
): PlcSlice<T> | null {
  const store = useContext(PlcStoreContext);
  const matches = !!store && !!plcId && store.plcId === plcId;
  const slice = usePlcSelector((s) => pick(s));
  if (!matches) return null;
  if (!slice || !slice.enabled) return null;
  return slice;
}

export function usePlcRootDoc(): Plc | null {
  return usePlcSelector((s) => s.root) ?? null;
}

export function usePlcMembers(): PlcMember[] {
  return usePlcSelector((s) => s.members) ?? EMPTY_MEMBERS;
}

export function usePlcRole(uid: string | null | undefined): PlcRole | null {
  const root = usePlcSelector((s) => s.root) ?? null;
  if (!root || !uid) return null;
  return getPlcRole(root, uid);
}

export function useCanEditPlcContent(): boolean {
  const { user } = useAuth();
  const role = usePlcRole(user?.uid);
  return role !== null && role !== 'viewer';
}

export function usePlcNotesData(): PlcSlice<PlcNote[]> {
  return usePlcSelector((s) => s.notes) ?? EMPTY_NOTES_SLICE;
}

export function usePlcDocsData(): PlcSlice<PlcDoc[]> {
  return usePlcSelector((s) => s.docs) ?? EMPTY_DOCS_SLICE;
}

function useShownKindsSlice<T extends { kind?: string }>(
  slice: PlcSlice<T[]>,
  flashcards: boolean
): PlcSlice<T[]> {
  const shownKinds = usePlcShownKinds(flashcards);
  return useMemo(() => {
    const data = withShownPlcKinds(slice.data, shownKinds);
    return data === slice.data ? slice : { ...slice, data };
  }, [slice, shownKinds]);
}

export function usePlcAssessmentsData({
  flashcards = false,
}: { flashcards?: boolean } = {}): PlcSlice<PlcCommonAssessment[]> {
  return useShownKindsSlice(
    usePlcSelector((s) => s.assessments) ?? EMPTY_ASSESSMENTS_SLICE,
    flashcards
  );
}

export function usePlcAggregatesData({
  flashcards = false,
}: { flashcards?: boolean } = {}): PlcSlice<PlcAssessmentAggregate[]> {
  return useShownKindsSlice(
    usePlcSelector((s) => s.aggregates) ?? EMPTY_AGGREGATES_SLICE,
    flashcards
  );
}

export function usePlcMeetingsData(): PlcSlice<PlcMeeting[]> {
  return usePlcSelector((s) => s.meetings) ?? EMPTY_MEETINGS_SLICE;
}

export function usePlcPresence(): PlcPresenceEntry[] {
  return usePlcSelector((s) => s.presence) ?? EMPTY_PRESENCE;
}

export function usePlcWhoIsHere(): PlcPresenceEntry[] {
  const presence = usePlcPresence();
  return useMemo(() => filterWhoIsHere(presence), [presence]);
}

export function usePlcActivity(): PlcActivityEntry[] {
  return usePlcSelector((s) => s.activity) ?? EMPTY_ACTIVITY;
}

export interface PlcSearchState {
  groups: PlcSearchGroup[];
  flat: PlcSearchResult[];
  loading: boolean;
  startSearch: () => void;
}

const EMPTY_SEARCH_GROUPS: PlcSearchGroup[] = [];
const EMPTY_SEARCH_FLAT: PlcSearchResult[] = [];

function buildPlcSearchRecords(input: {
  assessments: PlcCommonAssessment[];
  quizzes: PlcQuizEntry[];
  videoActivities: PlcVideoActivityEntry[];
  docs: PlcDoc[];
  notes: PlcNote[];
  boards: { id: string; name: string }[];
}): PlcSearchRecord[] {
  const records: PlcSearchRecord[] = [];

  for (const a of input.assessments) {
    records.push({
      id: a.id,
      kind: 'assessment',
      section: 'assessments',
      title: a.title,
      ...(a.unitLabel ? { snippet: a.unitLabel } : {}),
    });
  }
  for (const q of input.quizzes) {
    records.push({
      id: q.id,
      kind: 'quiz',
      section: 'assessments',
      title: q.title,
    });
  }
  for (const v of input.videoActivities) {
    records.push({
      id: v.id,
      kind: 'video-activity',
      section: 'assessments',
      title: v.title,
    });
  }
  for (const n of input.notes) {
    records.push({
      id: n.id,
      kind: 'note',
      section: 'docs',
      title: n.title,
      ...(n.body ? { snippet: n.body } : {}),
    });
  }
  for (const d of input.docs) {
    records.push({
      id: d.id,
      kind: 'doc',
      section: 'docs',
      title: d.title,
      ...(d.url ? { snippet: d.url } : {}),
    });
  }
  for (const b of input.boards) {
    records.push({
      id: b.id,
      kind: 'board',
      section: 'sharedBoards',
      title: b.name,
    });
  }
  return records;
}

export function usePlcSearch(plcId: string, query: string): PlcSearchState {
  const assessments = usePlcAssessmentsData();
  const quizzes = usePlcSelector((s) => s.quizzes) ?? EMPTY_QUIZZES_SLICE;
  const videoActivities =
    usePlcSelector((s) => s.videoActivities) ?? EMPTY_VIDEO_ACTIVITIES_SLICE;
  const docs = usePlcDocsData();
  const notes = usePlcNotesData();

  const startSearch = useContext(PlcStartSearchContext);
  const { boards, loading: loadingBoards } = usePlcSharedBoards(plcId);
  const loading =
    loadingBoards ||
    assessments.loading ||
    quizzes.loading ||
    videoActivities.loading;

  const boardRecords = useMemo(
    () => boards.map((b) => ({ id: b.id, name: b.name })),
    [boards]
  );

  const records = useMemo(
    () =>
      buildPlcSearchRecords({
        assessments: assessments.data,
        quizzes: quizzes.data,
        videoActivities: videoActivities.data,
        docs: docs.data,
        notes: notes.data,
        boards: boardRecords,
      }),
    [
      assessments.data,
      quizzes.data,
      videoActivities.data,
      docs.data,
      notes.data,
      boardRecords,
    ]
  );

  const groups = useMemo(
    () => searchPlcRecords(records, query),
    [records, query]
  );
  const flat = useMemo(() => flattenSearchGroups(groups), [groups]);

  return useMemo(
    () => ({
      groups: groups.length > 0 ? groups : EMPTY_SEARCH_GROUPS,
      flat: flat.length > 0 ? flat : EMPTY_SEARCH_FLAT,
      loading,
      startSearch,
    }),
    [groups, flat, loading, startSearch]
  );
}

export function usePlcActions(): PlcActions {
  const actions = useContext(PlcActionsContext);
  if (!actions) {
    throw new Error('usePlcActions must be used within a PlcProvider');
  }
  return actions;
}

export function emptyPlcSlice<T>(empty: T, enabled: boolean): PlcSlice<T> {
  return { data: empty, loading: enabled, error: null, enabled };
}

const EMPTY_MEMBERS: PlcMember[] = [];
const EMPTY_PRESENCE: PlcPresenceEntry[] = [];
const EMPTY_ACTIVITY: PlcActivityEntry[] = [];
const EMPTY_NOTES_SLICE: PlcSlice<PlcNote[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};
const EMPTY_DOCS_SLICE: PlcSlice<PlcDoc[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};
const EMPTY_QUIZZES_SLICE: PlcSlice<PlcQuizEntry[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};
const EMPTY_VIDEO_ACTIVITIES_SLICE: PlcSlice<PlcVideoActivityEntry[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};
const EMPTY_ASSESSMENTS_SLICE: PlcSlice<PlcCommonAssessment[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};
const EMPTY_AGGREGATES_SLICE: PlcSlice<PlcAssessmentAggregate[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};
const EMPTY_MEETINGS_SLICE: PlcSlice<PlcMeeting[]> = {
  data: [],
  loading: false,
  error: null,
  enabled: false,
};

export { getPlcMembers };
