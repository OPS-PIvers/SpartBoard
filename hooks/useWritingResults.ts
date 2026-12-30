import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  Rubric,
  WritingAssignmentRecord,
  WritingAssignmentSession,
  WritingDraft,
  WritingResponse,
} from '@/types';
import { logError } from '@/utils/logError';
import type { WritingFeedbackPayload } from '@/utils/writingGrading';
import { readWritingResponse } from '@/utils/writingMonitor';

const SESSIONS = 'writing_assignment_sessions';

export interface WritingResultsData {
  session: WritingAssignmentSession | null;
  responses: WritingResponse[];
  loading: boolean;
  error: boolean;
}

export function useWritingResults(
  sessionId: string | null
): WritingResultsData {
  const [session, setSession] = useState<WritingAssignmentSession | null>(null);
  const [responses, setResponses] = useState<WritingResponse[]>([]);
  const [loaded, setLoaded] = useState({ session: false, responses: false });
  const [error, setError] = useState(false);
  const [previousId, setPreviousId] = useState(sessionId);
  if (previousId !== sessionId) {
    setPreviousId(sessionId);
    setSession(null);
    setResponses([]);
    setLoaded({ session: false, responses: false });
    setError(false);
  }

  useEffect(() => {
    if (!sessionId) return undefined;
    const fail = (where: string) => (err: Error) => {
      logError(`useWritingResults.${where}`, err, { sessionId });
      setError(true);
      setLoaded({ session: true, responses: true });
    };
    const offSession = onSnapshot(
      doc(db, SESSIONS, sessionId),
      (snap) => {
        setSession(
          snap.exists()
            ? ({ ...snap.data(), id: snap.id } as WritingAssignmentSession)
            : null
        );
        setLoaded((l) => ({ ...l, session: true }));
      },
      fail('session')
    );
    const offResponses = onSnapshot(
      collection(db, SESSIONS, sessionId, 'responses'),
      (snap) => {
        setResponses(snap.docs.map((d) => readWritingResponse(d.data(), d.id)));
        setLoaded((l) => ({ ...l, responses: true }));
      },
      fail('responses')
    );
    return () => {
      offSession();
      offResponses();
    };
  }, [sessionId]);

  return {
    session,
    responses,
    loading: Boolean(sessionId) && !(loaded.session && loaded.responses),
    error,
  };
}

export function useWritingRecord(
  teacherUid: string | undefined,
  sessionId: string
): WritingAssignmentRecord | undefined {
  const [state, setState] = useState<{
    key: string;
    record: WritingAssignmentRecord | undefined;
  } | null>(null);
  const key = `${teacherUid ?? ''}/${sessionId}`;
  useEffect(() => {
    if (!teacherUid) return undefined;
    const k = `${teacherUid}/${sessionId}`;
    return onSnapshot(
      doc(db, 'users', teacherUid, 'writing_assignment_records', sessionId),
      (snap) =>
        setState({
          key: k,
          record: snap.exists()
            ? ({ ...snap.data(), id: snap.id } as WritingAssignmentRecord)
            : undefined,
        }),
      (err) => logError('useWritingRecord', err, { sessionId })
    );
  }, [teacherUid, sessionId]);
  return state?.key === key ? state.record : undefined;
}

export type WritingDraftWithId = WritingDraft & { id: string };

export function useWritingDrafts(
  sessionId: string | null,
  studentUid: string | null
): { drafts: WritingDraftWithId[]; loading: boolean } {
  const key = sessionId && studentUid ? `${sessionId}/${studentUid}` : null;
  const [state, setState] = useState<{
    key: string | null;
    drafts: WritingDraftWithId[];
  }>({ key: null, drafts: [] });

  useEffect(() => {
    if (!sessionId || !studentUid) return undefined;
    const k = `${sessionId}/${studentUid}`;
    return onSnapshot(
      collection(db, SESSIONS, sessionId, 'responses', studentUid, 'drafts'),
      (snap) =>
        setState({
          key: k,
          drafts: snap.docs.map(
            (d) => ({ ...d.data(), id: d.id }) as WritingDraftWithId
          ),
        }),
      (err) => {
        logError('useWritingDrafts', err, { sessionId });
        setState({ key: k, drafts: [] });
      }
    );
  }, [sessionId, studentUid]);

  return {
    drafts: state.key === key ? state.drafts : [],
    loading: key !== null && state.key !== key,
  };
}

export function useWritingAllDrafts(
  sessionId: string | null,
  studentUids: readonly string[]
): { byStudent: ReadonlyMap<string, WritingDraftWithId[]>; loading: boolean } {
  const uidsKey = [...studentUids].sort().join(',');
  const key = sessionId;
  const [state, setState] = useState<{
    key: string | null;
    byStudent: Record<string, WritingDraftWithId[]>;
  }>({ key: null, byStudent: {} });

  useEffect(() => {
    if (!sessionId) return undefined;
    const k = sessionId;
    const uids = uidsKey ? uidsKey.split(',') : [];
    if (uids.length === 0) return undefined;
    const offs = uids.map((uid) =>
      onSnapshot(
        collection(db, SESSIONS, sessionId, 'responses', uid, 'drafts'),
        (snap) =>
          setState((prev) => ({
            key: k,
            byStudent: {
              ...(prev.key === k ? prev.byStudent : {}),
              [uid]: snap.docs.map(
                (d) => ({ ...d.data(), id: d.id }) as WritingDraftWithId
              ),
            },
          })),
        (err) => {
          logError('useWritingAllDrafts', err, { sessionId });
          setState((prev) => ({
            key: k,
            byStudent: {
              ...(prev.key === k ? prev.byStudent : {}),
              [uid]: [],
            },
          }));
        }
      )
    );
    return () => offs.forEach((off) => off());
  }, [sessionId, uidsKey]);

  const current = state.key === key ? state.byStudent : null;
  const byStudent = useMemo(
    () => new Map(Object.entries(current ?? {})),
    [current]
  );
  return {
    byStudent,
    loading:
      key !== null && studentUids.some((uid) => current?.[uid] === undefined),
  };
}

export async function fetchWritingDrafts(
  sessionId: string,
  studentUids: readonly string[]
): Promise<Map<string, WritingDraftWithId[]>> {
  const entries = await Promise.all(
    studentUids.map(async (uid): Promise<[string, WritingDraftWithId[]]> => {
      const snap = await getDocs(
        collection(db, SESSIONS, sessionId, 'responses', uid, 'drafts')
      );
      return [
        uid,
        snap.docs.map((d) => ({ ...d.data(), id: d.id }) as WritingDraftWithId),
      ];
    })
  );
  return new Map(entries);
}

export interface SaveWritingFeedbackInput {
  sessionId: string;
  studentUid: string;
  draftId: string;
  turnedInAt: number;
  feedback: WritingFeedbackPayload;
}

export async function saveWritingFeedback(
  input: SaveWritingFeedbackInput
): Promise<{ draftId: string; counts: boolean }> {
  const res = await httpsCallable<
    SaveWritingFeedbackInput,
    { draftId: string; counts: boolean }
  >(
    functions,
    'saveWritingFeedbackV1'
  )(input);
  return res.data;
}

export interface ReturnWritingInput {
  sessionId: string;
  studentUid: string;
  studentCanViewRecord?: boolean;
}

export async function returnWriting(
  input: ReturnWritingInput,
  revise: boolean
): Promise<void> {
  await httpsCallable(
    functions,
    revise ? 'returnWritingForRevisionV1' : 'returnWritingV1'
  )(input);
}

export interface SetWritingResultsInput {
  sessionId: string;
  studentUids: string[];
  action: 'show' | 'hide' | 'clear';
  visibility?: 'score-only' | 'score-and-responses';
  expiresAt?: number | null;
}

export async function setWritingResults(
  input: SetWritingResultsInput
): Promise<{ responsesUpdated: number; skipped: number }> {
  const res = await httpsCallable<
    SetWritingResultsInput,
    { responsesUpdated: number; skipped: number }
  >(
    functions,
    'setWritingResultsV1'
  )(input);
  return res.data;
}

export async function saveWritingSessionRubric(
  sessionId: string,
  rubric: Rubric
): Promise<{ scoresFailed: number }> {
  const res = await httpsCallable<
    { sessionId: string; rubric: Rubric },
    { rubricSaved?: true; scoresFailed?: number }
  >(
    functions,
    'updateWritingSessionV1'
  )({ sessionId, rubric });
  if (res.data?.rubricSaved !== true)
    throw new Error('The rubric could not be saved.');
  return { scoresFailed: res.data.scoresFailed ?? 0 };
}
