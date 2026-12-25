import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Query,
} from 'firebase/firestore';
import { writePlcActivityEvent } from '@/utils/plcActivity';
import {
  plcNotesCreate,
  plcNotesUpdate,
  plcNotesWrite,
  type PlcNotesWrite,
} from '@/utils/plcNotesWrite';
import {
  PLC_SERVER_TIME,
  setPlcContentDoc,
  updatePlcContentDoc,
  writePlcContent,
  type PlcContentWrite,
} from '@/utils/plcContentWrites';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { usePlcs } from '@/hooks/usePlcs';
import { parseNote, PlcNoteVersionConflictError } from '@/hooks/usePlcNotes';
import { parseDoc } from '@/hooks/usePlcDocs';
import { parsePlcQuizEntry } from '@/hooks/usePlcQuizzes';
import { parsePlcVideoActivityEntry } from '@/hooks/usePlcVideoActivities';
import { parsePlcAssessment } from '@/hooks/usePlcAssessments';
import { parsePlcAggregate } from '@/hooks/usePlcAggregate';
import {
  actionItemsNeedingTodos,
  applyTodoBackLinks,
  captureAttendeeUids,
  parsePlcMeeting,
  sanitizeActionItemsForWrite as sanitizeMeetingActionItemsForWrite,
} from '@/hooks/usePlcMeetings';
import {
  actionItemFromMeetingItem,
  mergeActionItems,
  sanitizeActionItemsForWrite,
} from '@/utils/plcActionItems';
import { logError } from '@/utils/logError';
import { getPlcMembers } from '@/utils/plc';
import { parsePresence, type PlcPresenceEntry } from '@/hooks/usePlcPresence';
import { parseActivity } from '@/utils/plcActivity';
import type { PlcSectionId } from '@/components/plc/sections';
import type {
  Plc,
  PlcActivityEvent,
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcDoc,
  PlcMeeting,
  PlcMember,
  PlcNote,
  PlcRole,
  PlcQuizEntry,
  PlcVideoActivityEntry,
} from '@/types';
import {
  PlcActionsContext,
  PlcStartSearchContext,
  PlcStoreContext,
  createPlcStore,
  emptyPlcSlice,
  type PlcActions,
  type PlcSlice,
  type PlcStoreState,
} from '@/context/usePlcContext';

const PLCS_COLLECTION = 'plcs';

function resolveActorName(user: {
  displayName?: string | null;
  email?: string | null;
  uid: string;
}): string {
  const displayName = user.displayName?.trim() ?? '';
  const email = user.email?.trim() ?? '';
  return displayName || email || user.uid;
}

const SLICE_SECTIONS: Record<
  keyof Pick<
    PlcStoreState,
    | 'notes'
    | 'docs'
    | 'quizzes'
    | 'videoActivities'
    | 'assessments'
    | 'aggregates'
    | 'meetings'
  >,
  ReadonlySet<PlcSectionId>
> = {
  notes: new Set<PlcSectionId>(['docs']),
  docs: new Set<PlcSectionId>(['docs']),
  quizzes: new Set<PlcSectionId>(['assessments']),
  videoActivities: new Set<PlcSectionId>(['assessments']),
  assessments: new Set<PlcSectionId>([
    'home',
    'meeting',
    'assessments',
    'dataOverview',
  ]),
  aggregates: new Set<PlcSectionId>([
    'assessments',
    'meeting',
    'home',
    'dataOverview',
  ]),
  meetings: new Set<PlcSectionId>(['meeting']),
};

const SEARCHED_SLICES: ReadonlySet<keyof typeof SLICE_SECTIONS> = new Set([
  'quizzes',
  'videoActivities',
  'assessments',
]);

interface PlcProviderProps {
  plcId: string;
  plc: Plc | null;
  activeSection: PlcSectionId;
  children: ReactNode;
}

type SnapshotState<T> = PlcSlice<T[]>;

function useSubcollection<T>(
  plcId: string,
  subcollection: string,
  enabled: boolean,
  buildQuery: (ref: ReturnType<typeof collection>, uid: string) => Query,
  parse: (id: string, data: Record<string, unknown>) => T | null,
  postProcess?: (list: T[]) => T[]
): SnapshotState<T> {
  const { user } = useAuth();
  const [state, setState] = useState<SnapshotState<T>>(() =>
    emptyPlcSlice<T[]>([], enabled)
  );

  const [prevKey, setPrevKey] = useState(`${plcId}:${enabled}`);
  const key = `${plcId}:${enabled}`;
  if (key !== prevKey) {
    setPrevKey(key);
    setState(emptyPlcSlice<T[]>([], enabled));
  }

  useEffect(() => {
    if (!enabled || !user || isAuthBypass) return;
    const ref = collection(db, PLCS_COLLECTION, plcId, subcollection);
    const unsub = onSnapshot(
      buildQuery(ref, user.uid),
      (snap) => {
        const list: T[] = [];
        snap.forEach((d) => {
          const parsed = parse(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        const finalList = postProcess ? postProcess(list) : list;
        setState({
          data: finalList,
          loading: false,
          error: null,
          enabled: true,
        });
      },
      (err) => {
        logError(`PlcProvider.${subcollection}`, err, { plcId });
        setState({
          data: [],
          loading: false,
          error: err instanceof Error ? err : new Error(String(err)),
          enabled: true,
        });
      }
    );
    return () => unsub();
    // `buildQuery`/`parse`/`postProcess` are module-stable callbacks passed by
    // the provider; only plcId/enabled/user drive resubscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plcId, subcollection, enabled, user]);

  return state;
}

const orderByLastEdited = (ref: ReturnType<typeof collection>): Query =>
  query(ref, orderBy('lastEditedAt', 'desc'));
const orderByCreatedAtDesc = (ref: ReturnType<typeof collection>): Query =>
  query(ref, orderBy('createdAt', 'desc'));
const orderByUpdatedAtDesc = (ref: ReturnType<typeof collection>): Query =>
  query(ref, orderBy('updatedAt', 'desc'));
const orderByHeldAtDesc = (ref: ReturnType<typeof collection>): Query =>
  query(ref, orderBy('heldAt', 'desc'));
const noOrder = (ref: ReturnType<typeof collection>): Query => query(ref);

function filterLive<T extends { deletedAt?: number | null }>(list: T[]): T[] {
  return list.filter((item) => item.deletedAt == null);
}

function sortAggregates(
  list: PlcAssessmentAggregate[]
): PlcAssessmentAggregate[] {
  return [...list].sort((a, b) => a.assessmentId.localeCompare(b.assessmentId));
}

const EMPTY_MEMBERS: PlcMember[] = [];
const EMPTY_PRESENCE: PlcPresenceEntry[] = [];
const EMPTY_ACTIVITY: PlcActivityEvent[] = [];

const PRESENCE_HEARTBEAT_MS = 45_000;

const ACTIVITY_PAGE_SIZE = 50;

function usePresenceListener(plcId: string): PlcPresenceEntry[] {
  const { user } = useAuth();
  const [presence, setPresence] = useState<PlcPresenceEntry[]>(EMPTY_PRESENCE);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setPresence(EMPTY_PRESENCE);
  }

  useEffect(() => {
    if (!user || isAuthBypass) return;
    const ref = collection(db, PLCS_COLLECTION, plcId, 'presence');
    const unsub = onSnapshot(
      query(ref, orderBy('lastActiveAt', 'desc')),
      (snap) => {
        const list: PlcPresenceEntry[] = [];
        snap.forEach((d) => {
          const parsed = parsePresence(
            d.id,
            d.data({ serverTimestamps: 'estimate' })
          );
          if (parsed) list.push(parsed);
        });
        setPresence(list);
      },
      (err) => {
        logError('PlcProvider.presence', err, { plcId });
        setPresence(EMPTY_PRESENCE);
      }
    );
    return () => unsub();
  }, [plcId, user]);

  return presence;
}

function useActivityListener(plcId: string): PlcActivityEvent[] {
  const { user } = useAuth();
  const [activity, setActivity] = useState<PlcActivityEvent[]>(EMPTY_ACTIVITY);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setActivity(EMPTY_ACTIVITY);
  }

  useEffect(() => {
    if (!user || isAuthBypass) return;
    const ref = collection(db, PLCS_COLLECTION, plcId, 'activity');
    const unsub = onSnapshot(
      query(ref, orderBy('createdAt', 'desc'), limit(ACTIVITY_PAGE_SIZE)),
      (snap) => {
        const list: PlcActivityEvent[] = [];
        snap.forEach((d) => {
          const parsed = parseActivity(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        setActivity(list);
      },
      (err) => {
        logError('PlcProvider.activity', err, { plcId });
        setActivity(EMPTY_ACTIVITY);
      }
    );
    return () => unsub();
  }, [plcId, user]);

  return activity;
}

function usePresenceHeartbeat(
  plcId: string,
  activeSection: PlcSectionId
): void {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const displayName = user?.displayName ?? '';

  const latest = useRef({ displayName, section: activeSection });
  // eslint-disable-next-line react-hooks/refs
  latest.current = { displayName, section: activeSection };

  useEffect(() => {
    if (!uid || isAuthBypass) return;
    const ref = doc(db, PLCS_COLLECTION, plcId, 'presence', uid);

    const beat = (): void => {
      void setDoc(ref, {
        uid,
        displayName: latest.current.displayName,
        section: latest.current.section,
        lastActiveAt: serverTimestamp(),
      }).catch((err) => {
        logError('PlcProvider.presence.heartbeat', err, { plcId });
      });
    };

    beat();
    const interval = window.setInterval(beat, PRESENCE_HEARTBEAT_MS);

    const clearPresence = (): void => {
      void deleteDoc(ref).catch(() => undefined);
    };
    const onPageHide = (): void => clearPresence();
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') clearPresence();
      else beat();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      clearPresence();
    };
  }, [plcId, uid]);

  useEffect(() => {
    if (!uid || isAuthBypass) return;
    const ref = doc(db, PLCS_COLLECTION, plcId, 'presence', uid);
    void setDoc(ref, {
      uid,
      displayName: latest.current.displayName,
      section: activeSection,
      lastActiveAt: serverTimestamp(),
    }).catch((err) => {
      logError('PlcProvider.presence.section', err, { plcId });
    });
  }, [plcId, uid, activeSection]);
}

export function PlcProvider({
  plcId,
  plc,
  activeSection,
  children,
}: PlcProviderProps) {
  const { user } = useAuth();
  const {
    setMemberRole: setMemberRoleMut,
    transferLead: transferLeadMut,
    removeMember: removeMemberMut,
    leavePlc: leavePlcMut,
    renamePlc: renamePlcMut,
  } = usePlcs({ enabled: false });

  const [searchPlcId, setSearchPlcId] = useState<string | null>(null);
  const startSearch = useCallback(() => setSearchPlcId(plcId), [plcId]);

  const isSectionActive = (slice: keyof typeof SLICE_SECTIONS): boolean =>
    SLICE_SECTIONS[slice].has(activeSection) ||
    (searchPlcId === plcId && SEARCHED_SLICES.has(slice)) ||
    slice === 'notes' ||
    slice === 'docs';

  const notes = useSubcollection<PlcNote>(
    plcId,
    'notes',
    isSectionActive('notes'),
    orderByLastEdited,
    parseNote,
    filterLive
  );
  const docs = useSubcollection<PlcDoc>(
    plcId,
    'docs',
    isSectionActive('docs'),
    orderByCreatedAtDesc,
    parseDoc,
    filterLive
  );
  const quizzes = useSubcollection<PlcQuizEntry>(
    plcId,
    'quizzes',
    isSectionActive('quizzes'),
    orderByUpdatedAtDesc,
    parsePlcQuizEntry,
    filterLive
  );
  const videoActivities = useSubcollection<PlcVideoActivityEntry>(
    plcId,
    'video_activities',
    isSectionActive('videoActivities'),
    orderByUpdatedAtDesc,
    parsePlcVideoActivityEntry,
    filterLive
  );
  const assessments = useSubcollection<PlcCommonAssessment>(
    plcId,
    'assessments',
    isSectionActive('assessments'),
    orderByUpdatedAtDesc,
    parsePlcAssessment,
    filterLive
  );
  const aggregates = useSubcollection<PlcAssessmentAggregate>(
    plcId,
    'aggregates',
    isSectionActive('aggregates'),
    noOrder,
    parsePlcAggregate,
    sortAggregates
  );
  const meetings = useSubcollection<PlcMeeting>(
    plcId,
    'meetings',
    isSectionActive('meetings'),
    orderByHeldAtDesc,
    parsePlcMeeting,
    filterLive
  );

  const members = useMemo(
    () => (plc ? getPlcMembers(plc) : EMPTY_MEMBERS),
    [plc]
  );

  const presence = usePresenceListener(plcId);
  usePresenceHeartbeat(plcId, activeSection);

  const activity = useActivityListener(plcId);

  const [store, setStore] = useState(() =>
    createPlcStore(plcId, {
      root: plc,
      members,
      notes,
      docs,
      quizzes,
      videoActivities,
      assessments,
      aggregates,
      meetings,
      presence,
      activity,
    })
  );
  const [storedPlcId, setStoredPlcId] = useState(plcId);
  if (storedPlcId !== plcId) {
    setStoredPlcId(plcId);
    setStore(
      createPlcStore(plcId, {
        root: plc,
        members,
        notes,
        docs,
        quizzes,
        videoActivities,
        assessments,
        aggregates,
        meetings,
        presence,
        activity,
      })
    );
  }

  useEffect(() => {
    store.setState({
      root: plc,
      members,
      notes,
      docs,
      quizzes,
      videoActivities,
      assessments,
      aggregates,
      meetings,
      presence,
      activity,
    });
  }, [
    store,
    plc,
    members,
    notes,
    docs,
    quizzes,
    videoActivities,
    assessments,
    aggregates,
    meetings,
    presence,
    activity,
  ]);

  const latest = useRef({
    plcId,
    user,
    setMemberRoleMut,
    transferLeadMut,
    removeMemberMut,
    leavePlcMut,
    renamePlcMut,
    presence,
  });
  // Assigned in the render body (per CLAUDE.md house rules — see usePlcs.ts's
  // `plcsRef.current = plcs`) so the stable action wrappers always dispatch to
  // the freshest plcId / user / membership-mutator / presence without
  // re-creating the actions object (which would re-render every action
  // consumer). `presence` rides the ref so `saveMeeting` captures attendees from
  // the live "who's here" list at save time (§6.2 Save / §11).
  // eslint-disable-next-line react-hooks/refs
  latest.current = {
    plcId,
    user,
    setMemberRoleMut,
    transferLeadMut,
    removeMemberMut,
    leavePlcMut,
    renamePlcMut,
    presence,
  };

  const actions = useStableActions(latest);

  return (
    <PlcStoreContext.Provider value={store}>
      <PlcActionsContext.Provider value={actions}>
        <PlcStartSearchContext.Provider value={startSearch}>
          {children}
        </PlcStartSearchContext.Provider>
      </PlcActionsContext.Provider>
    </PlcStoreContext.Provider>
  );
}

function useStableActions(
  latest: React.MutableRefObject<{
    plcId: string;
    user: ReturnType<typeof useAuth>['user'];
    setMemberRoleMut: (
      plcId: string,
      uid: string,
      role: PlcRole
    ) => Promise<void>;
    transferLeadMut: (plcId: string, toUid: string) => Promise<void>;
    removeMemberMut: (plcId: string, uid: string) => Promise<void>;
    leavePlcMut: (plcId: string) => Promise<void>;
    renamePlcMut: (plcId: string, name: string) => Promise<void>;
    presence: PlcPresenceEntry[];
  }>
): PlcActions {
  const notesRef = () =>
    collection(db, PLCS_COLLECTION, latest.current.plcId, 'notes');
  const meetingRef = (meetingId: string) =>
    doc(db, PLCS_COLLECTION, latest.current.plcId, 'meetings', meetingId);

  const requireUser = () => {
    const u = latest.current.user;
    if (!u) throw new Error('Not signed in');
    return u;
  };

  const setMemberRole = useCallback(
    (uid: string, role: PlcRole) =>
      latest.current.setMemberRoleMut(latest.current.plcId, uid, role),
    [latest]
  );
  const transferLead = useCallback(
    (toUid: string) =>
      latest.current.transferLeadMut(latest.current.plcId, toUid),
    [latest]
  );
  const removeMember = useCallback(
    (uid: string) => latest.current.removeMemberMut(latest.current.plcId, uid),
    [latest]
  );
  const leavePlc = useCallback(
    () => latest.current.leavePlcMut(latest.current.plcId),
    [latest]
  );
  const renamePlc = useCallback(
    (name: string) => latest.current.renamePlcMut(latest.current.plcId, name),
    [latest]
  );

  const createNote = useCallback(
    async (input: {
      title: string;
      body: string;
      kind?: 'freeform' | 'meeting';
      meetingId?: string | null;
      actionItems?: PlcNote['actionItems'];
    }): Promise<string> => {
      const u = requireUser();
      const ref = doc(
        collection(db, PLCS_COLLECTION, latest.current.plcId, 'notes')
      );
      const payload: Record<string, unknown> = {
        id: ref.id,
        title: input.title,
        body: input.body,
        createdBy: u.uid,
        createdAt: serverTimestamp(),
        lastEditedBy: u.uid,
        lastEditedAt: serverTimestamp(),
        version: 0,
      };
      if (input.kind) payload.kind = input.kind;
      if (input.meetingId !== undefined) payload.meetingId = input.meetingId;
      if (input.actionItems !== undefined) {
        payload.actionItems = sanitizeActionItemsForWrite(input.actionItems);
      }
      await plcNotesCreate(latest.current.plcId, 'notes', ref.id, payload);

      const actorName = resolveActorName(u);
      void writePlcActivityEvent(latest.current.plcId, {
        type: 'note_created',
        actorUid: u.uid,
        actorName,
        targetType: 'note',
        targetId: ref.id,
        ...(input.title.trim() ? { targetTitle: input.title.trim() } : {}),
      });
      return ref.id;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const updateNote = useCallback(
    async (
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
    ): Promise<void> => {
      const u = requireUser();
      const expectedVersion = options?.expectedVersion;
      const fields: Record<string, unknown> = {
        lastEditedBy: u.uid,
        lastEditedAt: serverTimestamp(),
      };
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.body !== undefined) fields.body = patch.body;
      if (patch.kind !== undefined) fields.kind = patch.kind;
      if (patch.meetingId !== undefined) fields.meetingId = patch.meetingId;
      if (patch.actionItems !== undefined) {
        fields.actionItems = sanitizeActionItemsForWrite(patch.actionItems);
      }
      if (patch.deletedAt !== undefined) fields.deletedAt = patch.deletedAt;
      if (expectedVersion !== undefined) {
        fields.version = expectedVersion + 1;
      }
      await plcNotesUpdate(latest.current.plcId, 'notes', noteId, fields).catch(
        (err: unknown) => {
          if (err instanceof PlcNoteVersionConflictError) throw err;
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String(err.code)
              : '';
          if (code === 'permission-denied' || code === 'failed-precondition') {
            throw new PlcNoteVersionConflictError(
              noteId,
              expectedVersion ?? null,
              null
            );
          }
          throw err instanceof Error ? err : new Error(String(err));
        }
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const deleteNote = useCallback(
    async (noteId: string, expectedVersion?: number): Promise<void> => {
      await updateNote(noteId, { deletedAt: Date.now() }, { expectedVersion });
    },
    [updateNote]
  );
  const restoreNote = useCallback(
    async (noteId: string, expectedVersion?: number): Promise<void> => {
      await updateNote(noteId, { deletedAt: null }, { expectedVersion });
    },
    [updateNote]
  );

  const createDoc = useCallback(
    async (input: { title: string; url: string }): Promise<string> => {
      const u = requireUser();
      const plcId = latest.current.plcId;
      const ref = doc(collection(db, PLCS_COLLECTION, plcId, 'docs'));
      await setPlcContentDoc(plcId, 'docs', ref.id, {
        id: ref.id,
        title: input.title,
        url: input.url,
        createdBy: u.uid,
        createdByName: u.displayName ?? '',
        createdAt: PLC_SERVER_TIME,
        updatedAt: PLC_SERVER_TIME,
      });
      return ref.id;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const updateDocAction = useCallback(
    async (
      docId: string,
      patch: { title?: string; url?: string }
    ): Promise<void> => {
      requireUser();
      const fields: Record<string, unknown> = {
        updatedAt: PLC_SERVER_TIME,
      };
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.url !== undefined) fields.url = patch.url;
      await updatePlcContentDoc(latest.current.plcId, 'docs', docId, fields);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const deleteDocAction = useCallback(
    async (docId: string): Promise<void> => {
      requireUser();
      await updatePlcContentDoc(latest.current.plcId, 'docs', docId, {
        deletedAt: PLC_SERVER_TIME,
        updatedAt: PLC_SERVER_TIME,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const restoreDocAction = useCallback(
    async (docId: string): Promise<void> => {
      requireUser();
      await updatePlcContentDoc(latest.current.plcId, 'docs', docId, {
        deletedAt: null,
        updatedAt: PLC_SERVER_TIME,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );

  const updateAssessment = useCallback(
    async (
      assessmentId: string,
      patch: {
        title?: string;
        unitLabel?: string;
        opensAt?: number | null;
        dueAt?: number | null;
        status?: PlcCommonAssessment['status'];
      }
    ): Promise<void> => {
      requireUser();
      const fields: Record<string, unknown> = {
        updatedAt: PLC_SERVER_TIME,
      };
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.unitLabel !== undefined) fields.unitLabel = patch.unitLabel;
      if (patch.opensAt !== undefined) fields.opensAt = patch.opensAt;
      if (patch.dueAt !== undefined) fields.dueAt = patch.dueAt;
      if (patch.status !== undefined) fields.status = patch.status;
      await updatePlcContentDoc(
        latest.current.plcId,
        'assessments',
        assessmentId,
        fields
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const deleteAssessment = useCallback(
    async (assessmentId: string): Promise<void> => {
      requireUser();
      await updatePlcContentDoc(
        latest.current.plcId,
        'assessments',
        assessmentId,
        { deletedAt: Date.now(), updatedAt: PLC_SERVER_TIME }
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const restoreAssessment = useCallback(
    async (assessmentId: string): Promise<void> => {
      requireUser();
      await updatePlcContentDoc(
        latest.current.plcId,
        'assessments',
        assessmentId,
        { deletedAt: null, updatedAt: PLC_SERVER_TIME }
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const archiveQuiz = useCallback(
    async (target: {
      plcQuizId: string | null;
      assessmentId: string | null;
    }): Promise<void> => {
      requireUser();
      const writes: PlcContentWrite[] = [];
      if (target.plcQuizId) {
        writes.push({
          op: 'update',
          coll: 'quizzes',
          id: target.plcQuizId,
          data: { archived: true, updatedAt: Date.now() },
        });
      }
      if (target.assessmentId) {
        writes.push({
          op: 'update',
          coll: 'assessments',
          id: target.assessmentId,
          data: { status: 'closed', updatedAt: PLC_SERVER_TIME },
        });
      }
      if (writes.length > 0)
        await writePlcContent(latest.current.plcId, writes);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const restoreQuiz = useCallback(
    async (target: {
      plcQuizId: string | null;
      assessmentId: string | null;
    }): Promise<void> => {
      requireUser();
      const writes: PlcContentWrite[] = [];
      if (target.plcQuizId) {
        writes.push({
          op: 'update',
          coll: 'quizzes',
          id: target.plcQuizId,
          data: { archived: false, updatedAt: Date.now() },
        });
      }
      if (target.assessmentId) {
        writes.push({
          op: 'update',
          coll: 'assessments',
          id: target.assessmentId,
          data: { status: 'active', updatedAt: PLC_SERVER_TIME },
        });
      }
      if (writes.length > 0)
        await writePlcContent(latest.current.plcId, writes);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const createMeeting = useCallback(
    async (input?: {
      facilitatorUid?: string;
      assessmentIds?: string[];
      attendeeUids?: string[];
      agenda?: string;
    }): Promise<string> => {
      const u = requireUser();
      const ref = doc(
        collection(db, PLCS_COLLECTION, latest.current.plcId, 'meetings')
      );
      const payload: Record<string, unknown> = {
        id: ref.id,
        heldAt: serverTimestamp(),
        facilitatorUid: input?.facilitatorUid ?? u.uid,
        attendeeUids: input?.attendeeUids ?? [],
        assessmentIds: input?.assessmentIds ?? [],
        decisions: [],
        actionItems: [],
        status: 'in-progress',
        createdBy: u.uid,
        updatedAt: serverTimestamp(),
      };
      if (input?.agenda !== undefined) payload.agenda = input.agenda;
      await plcNotesCreate(latest.current.plcId, 'meetings', ref.id, payload);
      return ref.id;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const updateMeeting = useCallback(
    async (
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
    ): Promise<void> => {
      requireUser();
      const fields: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.attendeeUids !== undefined) {
        fields.attendeeUids = patch.attendeeUids;
      }
      if (patch.assessmentIds !== undefined) {
        fields.assessmentIds = patch.assessmentIds;
      }
      if (patch.agenda !== undefined) fields.agenda = patch.agenda;
      if (patch.decisions !== undefined) fields.decisions = patch.decisions;
      if (patch.actionItems !== undefined) {
        fields.actionItems = sanitizeMeetingActionItemsForWrite(
          patch.actionItems
        );
      }
      if (patch.notesBody !== undefined) fields.notesBody = patch.notesBody;
      if (patch.status !== undefined) fields.status = patch.status;
      await plcNotesUpdate(latest.current.plcId, 'meetings', meetingId, fields);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const promoteMeetingActionItems = useCallback(
    async (meetingId: string): Promise<string[]> => {
      const u = requireUser();
      const ref = meetingRef(meetingId);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Meeting not found');
      const meeting = parsePlcMeeting(snap.id, snap.data());
      if (!meeting) throw new Error('Meeting record is malformed');
      const pending = actionItemsNeedingTodos(meeting.actionItems);
      if (pending.length === 0) return [];

      const now = Date.now();
      const writes: PlcNotesWrite[] = [];

      const notesSnap = await getDocs(
        query(notesRef(), where('meetingId', '==', meetingId))
      );
      let noteId: string | null = null;
      let existingActionItems: PlcNote['actionItems'] = [];
      let existingVersion: number | undefined;
      for (const d of notesSnap.docs) {
        const parsed = parseNote(d.id, d.data());
        if (parsed && parsed.deletedAt == null) {
          noteId = parsed.id;
          existingActionItems = parsed.actionItems ?? [];
          existingVersion = parsed.version;
          break;
        }
      }

      const incoming = pending.map((item) =>
        actionItemFromMeetingItem(item, u.uid, now)
      );
      const mergedActionItems = sanitizeActionItemsForWrite(
        mergeActionItems(existingActionItems, incoming)
      );

      if (noteId) {
        const fields: Record<string, unknown> = {
          lastEditedBy: u.uid,
          lastEditedAt: serverTimestamp(),
          actionItems: mergedActionItems,
        };
        if (existingVersion !== undefined) {
          fields.version = existingVersion + 1;
        }
        writes.push({ coll: 'notes', id: noteId, op: 'update', fields });
      } else {
        const newNoteRef = doc(notesRef());
        writes.push({
          coll: 'notes',
          id: newNoteRef.id,
          op: 'create',
          fields: {
            id: newNoteRef.id,
            title: 'Meeting notes',
            body: '',
            kind: 'meeting',
            meetingId,
            createdBy: u.uid,
            createdAt: serverTimestamp(),
            lastEditedBy: u.uid,
            lastEditedAt: serverTimestamp(),
            version: 0,
            actionItems: mergedActionItems,
          },
        });
      }

      const todoIdByActionItemId = new Map<string, string>(
        incoming.map((item) => [item.id, item.id])
      );
      const nextActionItems = applyTodoBackLinks(
        meeting.actionItems,
        todoIdByActionItemId
      );
      writes.push({
        coll: 'meetings',
        id: meetingId,
        op: 'update',
        fields: {
          actionItems: sanitizeMeetingActionItemsForWrite(nextActionItems),
          updatedAt: serverTimestamp(),
        },
      });
      await plcNotesWrite(latest.current.plcId, writes);
      return incoming.map((item) => item.id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const saveMeeting = useCallback(
    async (
      meetingId: string,
      input?: {
        attendeeUids?: string[];
        assessmentIds?: string[];
        agenda?: string;
        decisions?: PlcMeeting['decisions'];
        actionItems?: PlcMeeting['actionItems'];
        notesBody?: string;
      }
    ): Promise<string[]> => {
      const u = requireUser();
      const ref = meetingRef(meetingId);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Meeting not found');
      const existing = parsePlcMeeting(snap.id, snap.data());
      if (!existing) throw new Error('Meeting record is malformed');

      const attendeeUids =
        input?.attendeeUids ??
        captureAttendeeUids(latest.current.presence, existing.facilitatorUid);

      const fields: Record<string, unknown> = {
        attendeeUids,
        status: 'completed',
        deletedAt: null,
        updatedAt: serverTimestamp(),
      };
      if (input?.assessmentIds !== undefined) {
        fields.assessmentIds = input.assessmentIds;
      }
      if (input?.agenda !== undefined) fields.agenda = input.agenda;
      if (input?.decisions !== undefined) fields.decisions = input.decisions;
      if (input?.actionItems !== undefined) {
        fields.actionItems = sanitizeMeetingActionItemsForWrite(
          input.actionItems
        );
      }
      if (input?.notesBody !== undefined) fields.notesBody = input.notesBody;
      await plcNotesUpdate(latest.current.plcId, 'meetings', meetingId, fields);

      void writePlcActivityEvent(latest.current.plcId, {
        type: 'meeting_held',
        actorUid: u.uid,
        actorName: resolveActorName(u),
        targetType: 'meeting',
        targetId: meetingId,
      });

      return promoteMeetingActionItems(meetingId);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest, promoteMeetingActionItems]
  );
  const deleteMeeting = useCallback(
    async (meetingId: string): Promise<void> => {
      requireUser();
      await plcNotesUpdate(latest.current.plcId, 'meetings', meetingId, {
        deletedAt: Date.now(),
        updatedAt: serverTimestamp(),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );
  const restoreMeeting = useCallback(
    async (meetingId: string): Promise<void> => {
      requireUser();
      await plcNotesUpdate(latest.current.plcId, 'meetings', meetingId, {
        deletedAt: null,
        updatedAt: serverTimestamp(),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest]
  );

  return useMemo<PlcActions>(
    () => ({
      setMemberRole,
      transferLead,
      removeMember,
      leavePlc,
      renamePlc,
      createNote,
      updateNote,
      deleteNote,
      restoreNote,
      createDoc,
      updateDoc: updateDocAction,
      deleteDoc: deleteDocAction,
      restoreDoc: restoreDocAction,
      updateAssessment,
      deleteAssessment,
      restoreAssessment,
      archiveQuiz,
      restoreQuiz,
      createMeeting,
      updateMeeting,
      saveMeeting,
      deleteMeeting,
      restoreMeeting,
      promoteMeetingActionItems,
    }),
    [
      setMemberRole,
      transferLead,
      removeMember,
      leavePlc,
      renamePlc,
      createNote,
      updateNote,
      deleteNote,
      restoreNote,
      createDoc,
      updateDocAction,
      deleteDocAction,
      restoreDocAction,
      updateAssessment,
      deleteAssessment,
      restoreAssessment,
      archiveQuiz,
      restoreQuiz,
      createMeeting,
      updateMeeting,
      saveMeeting,
      deleteMeeting,
      restoreMeeting,
      promoteMeetingActionItems,
    ]
  );
}
