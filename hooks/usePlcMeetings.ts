import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import type { PlcMeeting } from '@/types';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import { usePlcSubcollection } from '@/context/usePlcContext';

const PLCS_COLLECTION = 'plcs';
const MEETINGS_SUBCOLLECTION = 'meetings';

const MEETING_STATUSES: ReadonlySet<PlcMeeting['status']> = new Set<
  PlcMeeting['status']
>(['in-progress', 'completed']);

interface UsePlcMeetingsResult {
  meetings: PlcMeeting[];
  meetingsById: Record<string, PlcMeeting>;
  loading: boolean;
  error: Error | null;
}

function parseDecision(raw: unknown): PlcMeeting['decisions'][number] | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || typeof rec.text !== 'string') return null;
  const decision: PlcMeeting['decisions'][number] = {
    id: rec.id,
    text: rec.text,
  };
  const card = rec.linkedDataCard;
  if (card && typeof card === 'object') {
    const cardRec = card as Record<string, unknown>;
    if (typeof cardRec.assessmentId === 'string') {
      const linked: { assessmentId: string; questionId?: string } = {
        assessmentId: cardRec.assessmentId,
      };
      if (typeof cardRec.questionId === 'string') {
        linked.questionId = cardRec.questionId;
      }
      decision.linkedDataCard = linked;
    }
  }
  return decision;
}

function parseActionItem(
  raw: unknown
): PlcMeeting['actionItems'][number] | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || typeof rec.text !== 'string') return null;
  const item: PlcMeeting['actionItems'][number] = {
    id: rec.id,
    text: rec.text,
  };
  if (typeof rec.assigneeUid === 'string') item.assigneeUid = rec.assigneeUid;
  if (typeof rec.dueAt === 'number') {
    item.dueAt = rec.dueAt;
  } else if (rec.dueAt === null) {
    item.dueAt = null;
  }
  if (typeof rec.todoId === 'string') item.todoId = rec.todoId;
  return item;
}

export function parsePlcMeeting(
  id: string,
  data: Record<string, unknown>
): PlcMeeting | null {
  if (
    typeof data.facilitatorUid !== 'string' ||
    !Array.isArray(data.attendeeUids) ||
    !Array.isArray(data.assessmentIds) ||
    !Array.isArray(data.decisions) ||
    !Array.isArray(data.actionItems) ||
    !MEETING_STATUSES.has(data.status as PlcMeeting['status']) ||
    typeof data.createdBy !== 'string'
  ) {
    return null;
  }
  const decisions: PlcMeeting['decisions'] = [];
  for (const raw of data.decisions as unknown[]) {
    const parsed = parseDecision(raw);
    if (parsed) decisions.push(parsed);
  }
  const actionItems: PlcMeeting['actionItems'] = [];
  for (const raw of data.actionItems as unknown[]) {
    const parsed = parseActionItem(raw);
    if (parsed) actionItems.push(parsed);
  }
  const meeting: PlcMeeting = {
    id,
    heldAt: tsToMillis(data.heldAt),
    facilitatorUid: data.facilitatorUid,
    attendeeUids: (data.attendeeUids as unknown[]).filter(
      (u): u is string => typeof u === 'string'
    ),
    assessmentIds: (data.assessmentIds as unknown[]).filter(
      (a): a is string => typeof a === 'string'
    ),
    decisions,
    actionItems,
    status: data.status as PlcMeeting['status'],
    createdBy: data.createdBy,
    updatedAt: tsToMillis(data.updatedAt),
  };
  if (typeof data.agenda === 'string') meeting.agenda = data.agenda;
  if (typeof data.notesBody === 'string') meeting.notesBody = data.notesBody;
  if (typeof data.deletedAt === 'number') {
    meeting.deletedAt = data.deletedAt;
  } else if (data.deletedAt === null) {
    meeting.deletedAt = null;
  } else if (data.deletedAt != null) {
    meeting.deletedAt = tsToMillis(data.deletedAt);
  }
  return meeting;
}

function indexMeetings(list: PlcMeeting[]): Record<string, PlcMeeting> {
  const map: Record<string, PlcMeeting> = {};
  for (const m of list) map[m.id] = m;
  return map;
}

export function usePlcMeetings(plcId: string | null): UsePlcMeetingsResult {
  const { user } = useAuth();
  const fromProvider = usePlcSubcollection(plcId, (s) => s.meetings);
  const [meetings, setMeetings] = useState<PlcMeeting[]>([]);
  const [loading, setLoading] = useState<boolean>(plcId !== null);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setMeetings([]);
    setLoading(plcId !== null);
    setError(null);
  }

  useEffect(() => {
    if (fromProvider) return;
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setMeetings([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(db, PLCS_COLLECTION, plcId, MEETINGS_SUBCOLLECTION);
    const unsub = onSnapshot(
      query(ref, orderBy('heldAt', 'desc')),
      (snap) => {
        const list: PlcMeeting[] = [];
        snap.forEach((d) => {
          const parsed = parsePlcMeeting(d.id, d.data());
          if (parsed && parsed.deletedAt == null) list.push(parsed);
        });
        setMeetings(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcMeetings.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, fromProvider]);

  const list = fromProvider ? fromProvider.data : meetings;
  const meetingsById = useMemo(() => indexMeetings(list), [list]);

  return useMemo(() => {
    if (fromProvider) {
      return {
        meetings: fromProvider.data,
        meetingsById,
        loading: fromProvider.loading,
        error: fromProvider.error,
      };
    }
    return { meetings, meetingsById, loading, error };
  }, [fromProvider, meetings, meetingsById, loading, error]);
}
