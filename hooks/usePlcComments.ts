import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { plcNotesCreate, plcNotesUpdate } from '@/utils/plcNotesWrite';
import { useAuth } from '@/context/useAuth';
import type { PlcComment } from '@/types';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import {
  writePlcActivityEvent,
  MENTION_ACTIVITY_TARGET_TYPE,
  COMMENT_ACTIVITY_TARGET_TYPE,
  type PlcActivityEventInput,
} from '@/utils/plcActivity';

const PLCS_COLLECTION = 'plcs';
const COMMENTS_SUBCOLLECTION = 'comments';

export {
  MENTION_ACTIVITY_TARGET_TYPE,
  COMMENT_ACTIVITY_TARGET_TYPE,
} from '@/utils/plcActivity';

export type PlcCommentTargetType = PlcComment['targetType'];

export interface AddCommentInput {
  targetType: PlcCommentTargetType;
  targetId: string;
  body: string;
  mentions: string[];
}

interface UsePlcCommentsResult {
  comments: PlcComment[];
  loading: boolean;
  error: Error | null;
  addComment: (input: AddCommentInput) => Promise<string>;
  softDeleteComment: (commentId: string) => Promise<void>;
  restoreComment: (commentId: string) => Promise<void>;
}

export function parseComment(
  id: string,
  data: Record<string, unknown>
): PlcComment | null {
  const targetType = data.targetType;
  if (
    targetType !== 'dataCard' &&
    targetType !== 'assessment' &&
    targetType !== 'note'
  ) {
    return null;
  }
  if (
    typeof data.targetId !== 'string' ||
    typeof data.authorUid !== 'string' ||
    typeof data.authorName !== 'string' ||
    typeof data.body !== 'string' ||
    !Array.isArray(data.mentions)
  ) {
    return null;
  }
  const mentions = (data.mentions as unknown[]).filter(
    (m): m is string => typeof m === 'string'
  );
  const comment: PlcComment = {
    id,
    targetType,
    targetId: data.targetId,
    authorUid: data.authorUid,
    authorName: data.authorName,
    body: data.body,
    mentions,
    createdAt: tsToMillis(data.createdAt),
  };
  if (typeof data.editedAt === 'number') {
    comment.editedAt = data.editedAt;
  } else if (data.editedAt != null) {
    comment.editedAt = tsToMillis(data.editedAt);
  } else if (data.editedAt === null) {
    comment.editedAt = null;
  }
  if (typeof data.deletedAt === 'number') {
    comment.deletedAt = data.deletedAt;
  } else if (data.deletedAt != null) {
    comment.deletedAt = tsToMillis(data.deletedAt);
  } else if (data.deletedAt === null) {
    comment.deletedAt = null;
  }
  return comment;
}

export function buildCommentActivityEvents(params: {
  actorUid: string;
  actorName: string;
  targetType: PlcCommentTargetType;
  targetId: string;
  mentions: readonly string[];
}): PlcActivityEventInput[] {
  const { actorUid, actorName, targetType, targetId, mentions } = params;
  const events: PlcActivityEventInput[] = [
    {
      type: 'comment_added',
      actorUid,
      actorName,
      targetType: COMMENT_ACTIVITY_TARGET_TYPE,
      targetId,
      targetTitle: targetType,
    },
  ];
  const seen = new Set<string>();
  for (const uid of mentions) {
    if (typeof uid !== 'string' || uid.length === 0) continue;
    if (uid === actorUid) continue;
    if (seen.has(uid)) continue;
    seen.add(uid);
    events.push({
      type: 'comment_added',
      actorUid,
      actorName,
      targetType: MENTION_ACTIVITY_TARGET_TYPE,
      targetId: uid,
      targetTitle: targetId,
    });
  }
  return events;
}

export function usePlcComments(
  plcId: string | null,
  targetType: PlcCommentTargetType,
  targetId: string
): UsePlcCommentsResult {
  const { user } = useAuth();
  const [comments, setComments] = useState<PlcComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const threadKey = `${plcId ?? ''}::${targetType}::${targetId}`;
  const [prevKey, setPrevKey] = useState(threadKey);
  if (threadKey !== prevKey) {
    setPrevKey(threadKey);
    setComments([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!plcId || !user || isAuthBypass) {
      const tmr = setTimeout(() => {
        setComments([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(tmr);
    }
    const ref = collection(db, PLCS_COLLECTION, plcId, COMMENTS_SUBCOLLECTION);
    const unsub = onSnapshot(
      query(
        ref,
        where('targetType', '==', targetType),
        where('targetId', '==', targetId)
      ),
      (snap) => {
        const list: PlcComment[] = [];
        snap.forEach((d) => {
          const parsed = parseComment(d.id, d.data());
          if (parsed && parsed.deletedAt == null) list.push(parsed);
        });
        list.sort((a, b) => a.createdAt - b.createdAt);
        setComments(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcComments.snapshot', err, { plcId, targetType });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, targetType, targetId]);

  const addComment = useCallback(
    async (input: AddCommentInput): Promise<string> => {
      if (!plcId || !user) throw new Error('Not signed in');
      const displayName = user.displayName?.trim() ?? '';
      const emailName = user.email?.trim() ?? '';
      const authorName = displayName || emailName || user.uid;
      const ref = doc(
        collection(db, PLCS_COLLECTION, plcId, COMMENTS_SUBCOLLECTION)
      );
      const mentions = Array.from(
        new Set(
          input.mentions.filter(
            (m) => typeof m === 'string' && m.length > 0 && m !== user.uid
          )
        )
      );
      const payload: Record<string, unknown> = {
        id: ref.id,
        targetType: input.targetType,
        targetId: input.targetId,
        authorUid: user.uid,
        authorName,
        body: input.body,
        mentions,
        createdAt: serverTimestamp(),
      };
      await plcNotesCreate(plcId, 'comments', ref.id, payload);

      const events = buildCommentActivityEvents({
        actorUid: user.uid,
        actorName: authorName,
        targetType: input.targetType,
        targetId: input.targetId,
        mentions,
      });
      for (const event of events) {
        void writePlcActivityEvent(plcId, event);
      }
      return ref.id;
    },
    [plcId, user]
  );

  const softDeleteComment = useCallback(
    async (commentId: string): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      await plcNotesUpdate(plcId, 'comments', commentId, {
        deletedAt: serverTimestamp(),
      });
    },
    [plcId, user]
  );

  const restoreComment = useCallback(
    async (commentId: string): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      await plcNotesUpdate(plcId, 'comments', commentId, { deletedAt: null });
    },
    [plcId, user]
  );

  return useMemo(
    () => ({
      comments,
      loading,
      error,
      addComment,
      softDeleteComment,
      restoreComment,
    }),
    [comments, loading, error, addComment, softDeleteComment, restoreComment]
  );
}
