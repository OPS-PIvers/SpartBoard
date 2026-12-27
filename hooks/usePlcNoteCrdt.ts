import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import * as Y from 'yjs';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import type { PlcActionItem } from '@/types';
import { logError } from '@/utils/logError';
import { plcNotesMutate } from '@/utils/plcNotesWrite';
import {
  parseActionItems,
  sanitizeActionItemsForWrite,
} from '@/utils/plcActionItems';
import {
  applyActionItems,
  applyTextEdit,
  decodeUpdate,
  encodeDocSnapshot,
  encodeUpdate,
  MAX_UPDATE_PAYLOAD_CHARS,
  noteActionItems,
  noteBody,
  noteTitle,
  readNoteContent,
  seedNoteDoc,
  type PlcNoteCrdtContent,
} from '@/utils/plcNoteCrdt';

const PLCS_COLLECTION = 'plcs';
const NOTES_SUBCOLLECTION = 'notes';
const UPDATES_SUBCOLLECTION = 'yUpdates';

const REMOTE_ORIGIN = 'plc-note-remote';
const LOCAL_ORIGIN = 'plc-note-local';

const PUBLISH_DEBOUNCE_MS = 400;
const MIRROR_DEBOUNCE_MS = 2000;
const COMPACT_THRESHOLD = 150;
const MAX_SNAPSHOT_BYTES = 700_000;

export type PlcNoteCrdtStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface UsePlcNoteCrdtOptions {
  plcId: string | null;
  noteId: string | null;
  enabled: boolean;
  onBeforeRemoteApply?: (doc: Y.Doc) => void;
  onAfterRemoteApply?: (doc: Y.Doc) => void;
}

export interface UsePlcNoteCrdtResult {
  status: PlcNoteCrdtStatus;
  doc: Y.Doc | null;
  content: PlcNoteCrdtContent;
  setTitle: (next: string) => void;
  setBody: (next: string) => void;
  setActionItems: (next: PlcActionItem[]) => void;
}

const EMPTY_CONTENT: PlcNoteCrdtContent = {
  title: '',
  body: '',
  actionItems: [],
};

const noteRefFor = (plcId: string, noteId: string) =>
  doc(db, PLCS_COLLECTION, plcId, NOTES_SUBCOLLECTION, noteId);

const updatesRefFor = (plcId: string, noteId: string) =>
  collection(
    db,
    PLCS_COLLECTION,
    plcId,
    NOTES_SUBCOLLECTION,
    noteId,
    UPDATES_SUBCOLLECTION
  );

export async function writeVersionedNoteFields(
  plcId: string,
  noteId: string,
  uid: string,
  build: () => Record<string, unknown>
): Promise<void> {
  await plcNotesMutate(plcId, 'notes', noteId, (current) => {
    if (!current) return { write: null, result: undefined };
    const fields: Record<string, unknown> = {
      ...build(),
      lastEditedBy: uid,
      lastEditedAt: serverTimestamp(),
    };
    if (typeof current.version === 'number') {
      fields.version = current.version + 1;
    }
    return { write: { op: 'update', fields }, result: undefined };
  });
}

export function usePlcNoteCrdt({
  plcId,
  noteId,
  enabled,
  onBeforeRemoteApply,
  onAfterRemoteApply,
}: UsePlcNoteCrdtOptions): UsePlcNoteCrdtResult {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const [status, setStatus] = useState<PlcNoteCrdtStatus>('idle');
  const [content, setContent] = useState<PlcNoteCrdtContent>(EMPTY_CONTENT);

  const docRef = useRef<Y.Doc | null>(null);
  const publishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mirrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingUpdatesRef = useRef<Uint8Array[]>([]);
  const appliedUpdateIdsRef = useRef<Set<string>>(new Set());
  const compactingRef = useRef(false);

  const beforeApplyRef = useRef(onBeforeRemoteApply);
  const afterApplyRef = useRef(onAfterRemoteApply);

  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  beforeApplyRef.current = onBeforeRemoteApply;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  afterApplyRef.current = onAfterRemoteApply;

  const active = enabled && !!plcId && !!noteId && !!uid;

  const publishPending = useCallback(() => {
    if (publishTimerRef.current) {
      clearTimeout(publishTimerRef.current);
      publishTimerRef.current = null;
    }
    const buffered = pendingUpdatesRef.current;
    pendingUpdatesRef.current = [];
    if (buffered.length === 0 || !plcId || !noteId || !uid) return;

    const merged =
      buffered.length === 1 ? buffered[0] : Y.mergeUpdates(buffered);
    const mergedPayload = encodeUpdate(merged);

    const payloads =
      mergedPayload.length <= MAX_UPDATE_PAYLOAD_CHARS
        ? [mergedPayload]
        : buffered.map(encodeUpdate);

    for (const payload of payloads) {
      if (payload.length > MAX_UPDATE_PAYLOAD_CHARS) {
        logError(
          'usePlcNoteCrdt.publish',
          new Error(
            'Yjs update exceeds the yUpdates payload cap and cannot be published'
          ),
          { plcId, noteId, payloadChars: payload.length }
        );
        continue;
      }
      const ref = doc(updatesRefFor(plcId, noteId));
      void setDoc(ref, {
        u: payload,
        uid,
        at: serverTimestamp(),
      }).catch((err: unknown) => {
        logError('usePlcNoteCrdt.publish', err, { plcId, noteId });
      });
    }
  }, [plcId, noteId, uid]);

  const mirrorPending = useCallback(() => {
    if (mirrorTimerRef.current) {
      clearTimeout(mirrorTimerRef.current);
      mirrorTimerRef.current = null;
    }
    const yDoc = docRef.current;
    if (!yDoc || !plcId || !noteId || !uid) return;
    const snapshot = readNoteContent(yDoc);
    void writeVersionedNoteFields(plcId, noteId, uid, () => ({
      title: snapshot.title,
      body: snapshot.body,
      actionItems: sanitizeActionItemsForWrite(snapshot.actionItems),
    })).catch((err: unknown) => {
      logError('usePlcNoteCrdt.mirror', err, { plcId, noteId });
    });
  }, [plcId, noteId, uid]);

  const scheduleMirror = useCallback(() => {
    if (mirrorTimerRef.current) clearTimeout(mirrorTimerRef.current);
    mirrorTimerRef.current = setTimeout(mirrorPending, MIRROR_DEBOUNCE_MS);
  }, [mirrorPending]);

  const compact = useCallback(
    async (mergedIds: string[]) => {
      const yDoc = docRef.current;
      if (!yDoc || !plcId || !noteId || !uid || compactingRef.current) return;
      compactingRef.current = true;
      try {
        const encoded = encodeDocSnapshot(yDoc);
        if (encoded.length > MAX_SNAPSHOT_BYTES) {
          logError(
            'usePlcNoteCrdt.compact',
            new Error('Note CRDT snapshot exceeds the document budget'),
            { plcId, noteId, bytes: encoded.length }
          );
          return;
        }
        await writeVersionedNoteFields(plcId, noteId, uid, () => ({
          yState: encoded,
        }));
        await Promise.all(
          mergedIds.map((id) =>
            deleteDoc(doc(updatesRefFor(plcId, noteId), id)).catch(() => {
              // Another client compacted the same id first; nothing to do.
            })
          )
        );
      } catch (err) {
        logError('usePlcNoteCrdt.compact', err, { plcId, noteId });
      } finally {
        compactingRef.current = false;
      }
    },
    [plcId, noteId, uid]
  );

  useEffect(() => {
    if (!active || !plcId || !noteId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resets status when the CRDT sync is inactive
      setStatus('idle');
      setContent(EMPTY_CONTENT);
      return;
    }

    let cancelled = false;
    let loaded = false;
    let editedBeforeLoad = false;
    const yDoc = new Y.Doc();
    docRef.current = yDoc;
    appliedUpdateIdsRef.current = new Set();
    pendingUpdatesRef.current = [];
    setStatus('loading');

    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      setContent(readNoteContent(yDoc));
      if (origin === REMOTE_ORIGIN) return;
      pendingUpdatesRef.current.push(update);
      if (publishTimerRef.current) clearTimeout(publishTimerRef.current);
      publishTimerRef.current = setTimeout(publishPending, PUBLISH_DEBOUNCE_MS);
      if (loaded) scheduleMirror();
      else editedBeforeLoad = true;
    };
    yDoc.on('update', onDocUpdate);

    let unsubscribe: (() => void) | null = null;

    const start = async () => {
      try {
        await plcNotesMutate(plcId, 'notes', noteId, (data) => {
          if (!data) return { write: null, result: undefined };
          if (typeof data.yState === 'string' && data.yState.length > 0)
            return { write: null, result: undefined };
          const seed = new Y.Doc();
          seedNoteDoc(seed, {
            title: typeof data.title === 'string' ? data.title : '',
            body: typeof data.body === 'string' ? data.body : '',
            actionItems: parseActionItems(data.actionItems),
          });
          const fields: Record<string, unknown> = {
            yState: encodeDocSnapshot(seed),
            lastEditedBy: uid,
            lastEditedAt: serverTimestamp(),
          };
          if (typeof data.version === 'number') {
            fields.version = data.version + 1;
          }
          return { write: { op: 'update', fields }, result: undefined };
        });
      } catch (err) {
        logError('usePlcNoteCrdt.seed', err, { plcId, noteId });
      }
      if (cancelled) return;

      let mirrored: { title: unknown; body: unknown } | null = null;
      try {
        const snap = await getDoc(noteRefFor(plcId, noteId));
        mirrored = { title: snap.data()?.title, body: snap.data()?.body };
        const state: unknown = snap.data()?.yState;
        if (!cancelled && typeof state === 'string' && state.length > 0) {
          Y.applyUpdate(yDoc, decodeUpdate(state), REMOTE_ORIGIN);
          loaded = true;
        } else if (!mirrored.title && !mirrored.body) {
          loaded = true;
        }
      } catch (err) {
        logError('usePlcNoteCrdt.loadSnapshot', err, { plcId, noteId });
        if (!cancelled) setStatus('error');
        return;
      }
      if (cancelled) return;

      unsubscribe = onSnapshot(
        query(updatesRefFor(plcId, noteId), orderBy('at')),
        (snapshot) => {
          const applied = appliedUpdateIdsRef.current;
          const incoming = snapshot
            .docChanges()
            .filter((change) => change.type === 'added')
            .filter((change) => !applied.has(change.doc.id));

          if (incoming.length > 0) {
            beforeApplyRef.current?.(yDoc);
            for (const change of incoming) {
              applied.add(change.doc.id);
              const raw: unknown = change.doc.data().u;
              if (typeof raw !== 'string') continue;
              try {
                Y.applyUpdate(yDoc, decodeUpdate(raw), REMOTE_ORIGIN);
              } catch (err) {
                logError('usePlcNoteCrdt.applyUpdate', err, {
                  plcId,
                  noteId,
                  updateId: change.doc.id,
                });
              }
            }
            afterApplyRef.current?.(yDoc);
          }

          setStatus('ready');

          if (mirrored) {
            const current = readNoteContent(yDoc);
            if (
              loaded &&
              (editedBeforeLoad ||
                current.title !== mirrored.title ||
                current.body !== mirrored.body)
            ) {
              scheduleMirror();
            }
            mirrored = null;
          }

          if (snapshot.size >= COMPACT_THRESHOLD && !compactingRef.current) {
            const docs = snapshot.docs;
            const newest = docs[docs.length - 1];
            const writtenAt: unknown = newest.data().at;
            const author: unknown = newest.data().uid;
            if (writtenAt != null && author === uid) {
              void compact(docs.map((d) => d.id));
            }
          }
        },
        (err: unknown) => {
          logError('usePlcNoteCrdt.subscribe', err, { plcId, noteId });
          setStatus('error');
        }
      );
    };

    void start();

    const onPageHide = () => {
      publishPending();
      if (mirrorTimerRef.current) mirrorPending();
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      publishPending();
      if (mirrorTimerRef.current) mirrorPending();
      unsubscribe?.();
      yDoc.off('update', onDocUpdate);
      yDoc.destroy();
      docRef.current = null;
      setContent(EMPTY_CONTENT);
    };
    // `publishPending` / `mirrorPending` / `compact` are all keyed off the same
    // plcId+noteId+uid identity as `active`, so they never change within a
    // session — listing them would not re-run this effect but does satisfy the
    // exhaustive-deps rule.
  }, [
    active,
    plcId,
    noteId,
    uid,
    publishPending,
    mirrorPending,
    scheduleMirror,
    compact,
  ]);

  const setTitle = useCallback((next: string) => {
    const yDoc = docRef.current;
    if (!yDoc) return;
    Y.transact(yDoc, () => applyTextEdit(noteTitle(yDoc), next), LOCAL_ORIGIN);
  }, []);

  const setBody = useCallback((next: string) => {
    const yDoc = docRef.current;
    if (!yDoc) return;
    Y.transact(yDoc, () => applyTextEdit(noteBody(yDoc), next), LOCAL_ORIGIN);
  }, []);

  const setActionItems = useCallback((next: PlcActionItem[]) => {
    const yDoc = docRef.current;
    if (!yDoc) return;
    Y.transact(
      yDoc,
      () => applyActionItems(yDoc, noteActionItems(yDoc), next),
      LOCAL_ORIGIN
    );
  }, []);

  // eslint-disable-next-line react-hooks/refs -- stable Y.Doc instance exposed to callers
  return {
    status,
    // eslint-disable-next-line react-hooks/refs -- stable Y.Doc instance exposed to callers
    doc: docRef.current,
    content,
    setTitle,
    setBody,
    setActionItems,
  };
}
