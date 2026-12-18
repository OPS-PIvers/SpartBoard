import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  onSnapshot,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { plcNotesMutate, plcNotesUpdate } from '@/utils/plcNotesWrite';
import { useAuth } from '@/context/useAuth';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import type {
  PlcComment,
  PlcDoc,
  PlcNote,
  PlcQuizEntry,
  PlcRubricEntry,
  PlcVideoActivityEntry,
} from '@/types';
import { logError } from '@/utils/logError';
import { writePlcActivityEvent } from '@/utils/plcActivity';
import { parseNote } from '@/hooks/usePlcNotes';
import { parseDoc } from '@/hooks/usePlcDocs';
import { parsePlcQuizEntry } from '@/hooks/usePlcQuizzes';
import { parsePlcVideoActivityEntry } from '@/hooks/usePlcVideoActivities';
import { parsePlcRubricEntry } from '@/hooks/usePlcRubrics';
import { restorePlcLibraryEntry } from '@/hooks/usePlcLibraryEntries';
import { PLC_SERVER_TIME, updatePlcContentDoc } from '@/utils/plcContentWrites';
import { parseComment } from '@/hooks/usePlcComments';

const PLCS_COLLECTION = 'plcs';

export type PlcTrashItemType =
  'note' | 'doc' | 'comment' | 'quiz' | 'videoActivity' | 'rubric';

export interface PlcTrashItem {
  id: string;
  type: PlcTrashItemType;
  title: string;
  deletedAt: number;
}

interface UsePlcTrashResult {
  items: PlcTrashItem[];
  loading: boolean;
  error: Error | null;
  restore: (item: PlcTrashItem) => Promise<void>;
}

const LIBRARY_SUBCOLLECTION = {
  quiz: 'quizzes',
  videoActivity: 'video_activities',
  rubric: 'rubrics',
} as const;

function resolveActorName(user: {
  displayName?: string | null;
  email?: string | null;
  uid: string;
}): string {
  const displayName = user.displayName?.trim() ?? '';
  const email = user.email?.trim() ?? '';
  return displayName || email || user.uid;
}

function commentLabel(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= 60) return trimmed;
  return `${trimmed.slice(0, 60)}…`;
}

export function usePlcTrash(plcId: string | null): UsePlcTrashResult {
  const { user } = useAuth();
  const [notes, setNotes] = useState<PlcNote[]>([]);
  const [docs, setDocs] = useState<PlcDoc[]>([]);
  const [comments, setComments] = useState<PlcComment[]>([]);
  const [quizzes, setQuizzes] = useState<PlcQuizEntry[]>([]);
  const [videoActivities, setVideoActivities] = useState<
    PlcVideoActivityEntry[]
  >([]);
  const [rubrics, setRubrics] = useState<PlcRubricEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setNotes([]);
    setDocs([]);
    setComments([]);
    setQuizzes([]);
    setVideoActivities([]);
    setRubrics([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!plcId || !user || isAuthBypass) {
      const tmr = setTimeout(() => setLoading(false), 0);
      return () => clearTimeout(tmr);
    }
    let settled = 0;
    const total = 6;
    const markSettled = () => {
      settled += 1;
      if (settled >= total) setLoading(false);
    };
    const onErr = (scope: string) => (err: unknown) => {
      logError(`usePlcTrash.${scope}`, err, { plcId });
      setError(err instanceof Error ? err : new Error(String(err)));
      markSettled();
    };

    const unsubNotes = onSnapshot(
      query(collection(db, PLCS_COLLECTION, plcId, 'notes')),
      (snap) => {
        const list: PlcNote[] = [];
        snap.forEach((d) => {
          const parsed = parseNote(d.id, d.data());
          if (parsed && parsed.deletedAt != null) list.push(parsed);
        });
        setNotes(list);
        markSettled();
      },
      onErr('notes')
    );
    const unsubDocs = onSnapshot(
      query(collection(db, PLCS_COLLECTION, plcId, 'docs')),
      (snap) => {
        const list: PlcDoc[] = [];
        snap.forEach((d) => {
          const parsed = parseDoc(d.id, d.data());
          if (parsed && parsed.deletedAt != null) list.push(parsed);
        });
        setDocs(list);
        markSettled();
      },
      onErr('docs')
    );
    const unsubComments = onSnapshot(
      query(collection(db, PLCS_COLLECTION, plcId, 'comments')),
      (snap) => {
        const list: PlcComment[] = [];
        snap.forEach((d) => {
          const parsed = parseComment(d.id, d.data());
          if (parsed && parsed.deletedAt != null) list.push(parsed);
        });
        setComments(list);
        markSettled();
      },
      onErr('comments')
    );
    const unsubQuizzes = onSnapshot(
      query(collection(db, PLCS_COLLECTION, plcId, 'quizzes')),
      (snap) => {
        const list: PlcQuizEntry[] = [];
        snap.forEach((d) => {
          const parsed = parsePlcQuizEntry(d.id, d.data());
          if (parsed && parsed.deletedAt != null) list.push(parsed);
        });
        setQuizzes(list);
        markSettled();
      },
      onErr('quizzes')
    );
    const unsubVas = onSnapshot(
      query(collection(db, PLCS_COLLECTION, plcId, 'video_activities')),
      (snap) => {
        const list: PlcVideoActivityEntry[] = [];
        snap.forEach((d) => {
          const parsed = parsePlcVideoActivityEntry(d.id, d.data());
          if (parsed && parsed.deletedAt != null) list.push(parsed);
        });
        setVideoActivities(list);
        markSettled();
      },
      onErr('videoActivities')
    );
    const unsubRubrics = onSnapshot(
      query(collection(db, PLCS_COLLECTION, plcId, 'rubrics')),
      (snap) => {
        const list: PlcRubricEntry[] = [];
        snap.forEach((d) => {
          const parsed = parsePlcRubricEntry(d.id, d.data());
          if (parsed && parsed.deletedAt != null) list.push(parsed);
        });
        setRubrics(list);
        markSettled();
      },
      onErr('rubrics')
    );

    return () => {
      unsubNotes();
      unsubDocs();
      unsubComments();
      unsubQuizzes();
      unsubVas();
      unsubRubrics();
    };
  }, [plcId, user]);

  const items = useMemo<PlcTrashItem[]>(() => {
    const merged: PlcTrashItem[] = [];
    for (const n of notes) {
      merged.push({
        id: n.id,
        type: 'note',
        title: n.title,
        deletedAt: n.deletedAt ?? 0,
      });
    }
    for (const d of docs) {
      merged.push({
        id: d.id,
        type: 'doc',
        title: d.title,
        deletedAt: d.deletedAt ?? 0,
      });
    }
    for (const c of comments) {
      merged.push({
        id: c.id,
        type: 'comment',
        title: commentLabel(c.body),
        deletedAt: c.deletedAt ?? 0,
      });
    }
    for (const q of quizzes) {
      merged.push({
        id: q.id,
        type: 'quiz',
        title: q.title,
        deletedAt: q.deletedAt ?? 0,
      });
    }
    for (const va of videoActivities) {
      merged.push({
        id: va.id,
        type: 'videoActivity',
        title: va.title,
        deletedAt: va.deletedAt ?? 0,
      });
    }
    for (const r of rubrics) {
      merged.push({
        id: r.id,
        type: 'rubric',
        title: r.title,
        deletedAt: r.deletedAt ?? 0,
      });
    }
    merged.sort((a, b) => b.deletedAt - a.deletedAt);
    return merged;
  }, [notes, docs, comments, quizzes, videoActivities, rubrics]);

  const restore = useCallback(
    async (item: PlcTrashItem): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      await restorePlcItem(plcId, item.type, item.id, user.uid);
      void writePlcActivityEvent(plcId, {
        type: 'item_restored',
        actorUid: user.uid,
        actorName: resolveActorName(user),
        targetType: item.type,
        targetId: item.id,
        targetTitle: item.title,
      });
    },
    [plcId, user]
  );

  return useMemo(
    () => ({ items, loading, error, restore }),
    [items, loading, error, restore]
  );
}

async function restorePlcItem(
  plcId: string,
  type: PlcTrashItemType,
  id: string,
  uid: string
): Promise<void> {
  switch (type) {
    case 'doc':
      await updatePlcContentDoc(plcId, 'docs', id, {
        deletedAt: null,
        updatedAt: PLC_SERVER_TIME,
      });
      return;
    case 'quiz':
    case 'videoActivity':
    case 'rubric':
      await restorePlcLibraryEntry(plcId, LIBRARY_SUBCOLLECTION[type], id);
      return;
    case 'comment':
      await plcNotesUpdate(plcId, 'comments', id, { deletedAt: null });
      return;
    case 'note':
      await plcNotesMutate(plcId, 'notes', id, (data) => {
        if (!data) throw new Error('Note not found');
        const currentVersion =
          typeof data.version === 'number' ? data.version : null;
        const fields: Record<string, unknown> = {
          deletedAt: null,
          lastEditedBy: uid,
          lastEditedAt: serverTimestamp(),
        };
        if (currentVersion !== null) fields.version = currentVersion + 1;
        return { write: { op: 'update', fields }, result: undefined };
      });
      return;
  }
}

export interface PlcSoftDeleteActions {
  softDelete: (input: {
    type: PlcTrashItemType;
    id: string;
    title: string;
    runDelete: () => Promise<void>;
    runRestore: () => Promise<void>;
  }) => Promise<void>;
}

export function usePlcSoftDelete(plcId: string | null): PlcSoftDeleteActions {
  const { user } = useAuth();
  const { addToast } = useDashboard();
  const { t } = useTranslation();

  const softDelete = useCallback<PlcSoftDeleteActions['softDelete']>(
    async ({ type, id, title, runDelete, runRestore }) => {
      if (!plcId || !user) throw new Error('Not signed in');
      await runDelete();
      const actorName = resolveActorName(user);
      const actorUid = user.uid;
      void writePlcActivityEvent(plcId, {
        type: 'item_deleted',
        actorUid,
        actorName,
        targetType: type,
        targetId: id,
        targetTitle: title,
      });
      addToast(
        t('plcDashboard.trash.deletedToast', {
          defaultValue: 'Item moved to Trash',
        }),
        'info',
        {
          label: t('plcDashboard.trash.undo', { defaultValue: 'Undo' }),
          onClick: () => {
            void runRestore()
              .then(() => {
                void writePlcActivityEvent(plcId, {
                  type: 'item_restored',
                  actorUid,
                  actorName,
                  targetType: type,
                  targetId: id,
                  targetTitle: title,
                });
              })
              .catch((err: unknown) => {
                logError('usePlcSoftDelete.undo', err, { plcId, type, id });
                addToast(
                  t('plcDashboard.trash.restoreFailed', {
                    defaultValue: "Couldn't restore that item.",
                  }),
                  'error'
                );
              });
          },
        }
      );
    },
    [plcId, user, addToast, t]
  );

  return useMemo(() => ({ softDelete }), [softDelete]);
}
