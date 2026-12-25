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
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Query,
} from 'firebase/firestore';
import {
  PLC_SERVER_TIME,
  updatePlcContentDoc,
  writePlcContent,
  type PlcContentWrite,
} from '@/utils/plcContentWrites';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { parseNote } from '@/hooks/usePlcNotes';
import { parseDoc } from '@/hooks/usePlcDocs';
import { parsePlcQuizEntry } from '@/hooks/usePlcQuizzes';
import { parsePlcVideoActivityEntry } from '@/hooks/usePlcVideoActivities';
import { parsePlcAssessment } from '@/hooks/usePlcAssessments';
import { parsePlcAggregate } from '@/hooks/usePlcAggregate';
import { parsePlcMeeting } from '@/hooks/usePlcMeetings';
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
  });
  // eslint-disable-next-line react-hooks/refs
  latest.current = {
    plcId,
    user,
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
  }>
): PlcActions {
  const requireUser = () => {
    const u = latest.current.user;
    if (!u) throw new Error('Not signed in');
    return u;
  };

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

  return useMemo<PlcActions>(
    () => ({
      updateAssessment,
      archiveQuiz,
      restoreQuiz,
    }),
    [updateAssessment, archiveQuiz, restoreQuiz]
  );
}
