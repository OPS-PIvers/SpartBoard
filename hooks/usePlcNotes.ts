import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { PlcNote } from '@/types';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import { usePlcSubcollection } from '@/context/usePlcContext';
import { writePlcActivityEvent } from '@/utils/plcActivity';
import { plcNotesCreate, plcNotesUpdate } from '@/utils/plcNotesWrite';
import { parseNoteBlocks, sanitizeBlocksForWrite } from '@/utils/plcNoteBlocks';
import {
  parseActionItems,
  sanitizeActionItemsForWrite,
} from '@/utils/plcActionItems';

const PLCS_COLLECTION = 'plcs';
const NOTES_SUBCOLLECTION = 'notes';

function resolveActorName(user: {
  displayName?: string | null;
  email?: string | null;
  uid: string;
}): string {
  const displayName = user.displayName?.trim() ?? '';
  const email = user.email?.trim() ?? '';
  return displayName || email || user.uid;
}

export class PlcNoteVersionConflictError extends Error {
  readonly noteId: string;
  readonly expectedVersion: number | null;
  readonly currentVersion: number | null;
  constructor(
    noteId: string,
    expectedVersion: number | null,
    currentVersion: number | null
  ) {
    super(
      `PLC note ${noteId} canonical version is ${String(currentVersion)} but caller expected ${String(expectedVersion)}.`
    );
    this.name = 'PlcNoteVersionConflictError';
    this.noteId = noteId;
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

export interface UpdateNotePatch {
  title?: string;
  body?: string;
  kind?: 'freeform' | 'meeting';
  meetingId?: string | null;
  actionItems?: PlcNote['actionItems'];
  blocks?: PlcNote['blocks'];
  meetingAt?: number | null;
  deletedAt?: number | null;
}

export interface UpdateNoteOptions {
  expectedVersion?: number;
}

interface UsePlcNotesResult {
  notes: PlcNote[];
  loading: boolean;
  error: Error | null;
  createNote: (input: {
    title: string;
    body: string;
    kind?: 'freeform' | 'meeting';
    meetingId?: string | null;
    actionItems?: PlcNote['actionItems'];
    blocks?: PlcNote['blocks'];
    meetingAt?: number | null;
  }) => Promise<string>;
  updateNote: (
    noteId: string,
    patch: UpdateNotePatch,
    options?: UpdateNoteOptions
  ) => Promise<void>;
  deleteNote: (noteId: string, expectedVersion?: number) => Promise<void>;
  restoreNote: (noteId: string, expectedVersion?: number) => Promise<void>;
}

export function parseNote(
  id: string,
  data: Record<string, unknown>
): PlcNote | null {
  if (
    typeof data.title !== 'string' ||
    typeof data.body !== 'string' ||
    typeof data.createdBy !== 'string' ||
    typeof data.lastEditedBy !== 'string'
  ) {
    return null;
  }
  const note: PlcNote = {
    id,
    title: data.title,
    body: data.body,
    createdBy: data.createdBy,
    createdAt: tsToMillis(data.createdAt),
    lastEditedBy: data.lastEditedBy,
    lastEditedAt: tsToMillis(data.lastEditedAt),
  };
  if (data.kind === 'meeting' || data.kind === 'freeform') {
    note.kind = data.kind;
  }
  if (typeof data.meetingId === 'string') {
    note.meetingId = data.meetingId;
  } else if (data.meetingId === null) {
    note.meetingId = null;
  }
  if (typeof data.version === 'number') {
    note.version = data.version;
  }
  if (data.actionItems !== undefined) {
    note.actionItems = parseActionItems(data.actionItems);
  }
  if (data.blocks !== undefined) note.blocks = parseNoteBlocks(data.blocks);
  if (typeof data.meetingAt === 'number') note.meetingAt = data.meetingAt;
  if (typeof data.deletedAt === 'number') {
    note.deletedAt = data.deletedAt;
  } else if (data.deletedAt === null) {
    note.deletedAt = null;
  }
  return note;
}

export const usePlcNotes = (plcId: string | null): UsePlcNotesResult => {
  const { user } = useAuth();
  const fromProvider = usePlcSubcollection(plcId, (s) => s.notes);
  const [notes, setNotes] = useState<PlcNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setNotes([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (fromProvider) return;
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setNotes([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(db, PLCS_COLLECTION, plcId, NOTES_SUBCOLLECTION);
    const unsub = onSnapshot(
      query(ref, orderBy('lastEditedAt', 'desc')),
      (snap) => {
        const list: PlcNote[] = [];
        snap.forEach((d) => {
          const parsed = parseNote(d.id, d.data());
          if (parsed && parsed.deletedAt == null) list.push(parsed);
        });
        setNotes(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcNotes.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, fromProvider]);

  const createNote = useCallback(
    async (input: {
      title: string;
      body: string;
      kind?: 'freeform' | 'meeting';
      meetingId?: string | null;
      actionItems?: PlcNote['actionItems'];
      blocks?: PlcNote['blocks'];
      meetingAt?: number | null;
    }): Promise<string> => {
      if (!plcId || !user) throw new Error('Not signed in');
      const ref = doc(
        collection(db, PLCS_COLLECTION, plcId, NOTES_SUBCOLLECTION)
      );
      const payload: Record<string, unknown> = {
        id: ref.id,
        title: input.title,
        body: input.body,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        lastEditedBy: user.uid,
        lastEditedAt: serverTimestamp(),
        version: 0,
      };
      if (input.kind) payload.kind = input.kind;
      if (input.meetingId !== undefined) payload.meetingId = input.meetingId;
      if (input.actionItems !== undefined) {
        payload.actionItems = sanitizeActionItemsForWrite(input.actionItems);
      }
      if (input.blocks !== undefined) {
        payload.blocks = sanitizeBlocksForWrite(input.blocks);
      }
      if (input.meetingAt != null) payload.meetingAt = input.meetingAt;
      await plcNotesCreate(plcId, 'notes', ref.id, payload);

      const actorName = resolveActorName(user);
      void writePlcActivityEvent(plcId, {
        type: 'note_created',
        actorUid: user.uid,
        actorName,
        targetType: 'note',
        targetId: ref.id,
        ...(input.title.trim() ? { targetTitle: input.title.trim() } : {}),
      });
      return ref.id;
    },
    [plcId, user]
  );

  const updateNote = useCallback(
    async (
      noteId: string,
      patch: UpdateNotePatch,
      options?: UpdateNoteOptions
    ): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      const uid = user.uid;
      const expectedVersion = options?.expectedVersion;

      const fields: Record<string, unknown> = {
        lastEditedBy: uid,
        lastEditedAt: serverTimestamp(),
      };
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.body !== undefined) fields.body = patch.body;
      if (patch.kind !== undefined) fields.kind = patch.kind;
      if (patch.meetingId !== undefined) fields.meetingId = patch.meetingId;
      if (patch.actionItems !== undefined) {
        fields.actionItems = sanitizeActionItemsForWrite(patch.actionItems);
      }
      if (patch.blocks !== undefined) {
        fields.blocks = sanitizeBlocksForWrite(patch.blocks);
      }
      if (patch.meetingAt !== undefined) fields.meetingAt = patch.meetingAt;
      if (patch.deletedAt !== undefined) fields.deletedAt = patch.deletedAt;
      if (expectedVersion !== undefined) {
        fields.version = expectedVersion + 1;
      }

      await plcNotesUpdate(plcId, 'notes', noteId, fields).catch(
        (err: unknown) => {
          throw normalizeNoteWriteError(noteId, expectedVersion ?? null, err);
        }
      );
    },
    [plcId, user]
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

  return useMemo(() => {
    const resolved = fromProvider
      ? {
          notes: fromProvider.data,
          loading: fromProvider.loading,
          error: fromProvider.error,
        }
      : { notes, loading, error };
    return { ...resolved, createNote, updateNote, deleteNote, restoreNote };
  }, [
    fromProvider,
    notes,
    loading,
    error,
    createNote,
    updateNote,
    deleteNote,
    restoreNote,
  ]);
};

function normalizeNoteWriteError(
  noteId: string,
  expectedVersion: number | null,
  err: unknown
): Error {
  if (err instanceof PlcNoteVersionConflictError) return err;
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String(err.code)
      : '';
  if (code === 'permission-denied' || code === 'failed-precondition') {
    return new PlcNoteVersionConflictError(noteId, expectedVersion, null);
  }
  return err instanceof Error ? err : new Error(String(err));
}
