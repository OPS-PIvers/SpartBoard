import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc as firestoreUpdateDoc,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { PlcActionItem, PlcDoc } from '@/types';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import { usePlcSubcollection } from '@/context/usePlcContext';
import {
  PLC_SERVER_TIME,
  setPlcContentDoc,
  updatePlcContentDoc,
} from '@/utils/plcContentWrites';
import {
  parseActionItems,
  rebaseActionItems,
  sanitizeActionItemsForWrite,
} from '@/utils/plcActionItems';

const PLCS_COLLECTION = 'plcs';
const DOCS_SUBCOLLECTION = 'docs';

interface UsePlcDocsResult {
  docs: PlcDoc[];
  loading: boolean;
  error: Error | null;
  createDoc: (input: { title: string; url: string }) => Promise<string>;
  updateDoc: (
    docId: string,
    patch: {
      title?: string;
      url?: string;
      actionItems?: PlcActionItem[];
      actionItemsBase?: PlcActionItem[];
    }
  ) => Promise<void>;
  deleteDoc: (docId: string) => Promise<void>;
  restoreDoc: (docId: string) => Promise<void>;
}

export function parseDoc(
  id: string,
  data: Record<string, unknown>
): PlcDoc | null {
  if (
    typeof data.title !== 'string' ||
    typeof data.url !== 'string' ||
    typeof data.createdBy !== 'string' ||
    typeof data.createdByName !== 'string'
  ) {
    return null;
  }
  const plcDoc: PlcDoc = {
    id,
    title: data.title,
    url: data.url,
    createdBy: data.createdBy,
    createdByName: data.createdByName,
    createdAt: tsToMillis(data.createdAt),
    updatedAt: tsToMillis(data.updatedAt),
  };
  if (typeof data.deletedAt === 'number') {
    plcDoc.deletedAt = data.deletedAt;
  } else if (data.deletedAt != null) {
    plcDoc.deletedAt = tsToMillis(data.deletedAt);
  } else if (data.deletedAt === null) {
    plcDoc.deletedAt = null;
  }
  if (data.actionItems !== undefined) {
    plcDoc.actionItems = parseActionItems(data.actionItems);
  }
  return plcDoc;
}

export const usePlcDocs = (plcId: string | null): UsePlcDocsResult => {
  const { user } = useAuth();
  const fromProvider = usePlcSubcollection(plcId, (s) => s.docs);
  const [docs, setDocs] = useState<PlcDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setDocs([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (fromProvider) return;
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setDocs([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(db, PLCS_COLLECTION, plcId, DOCS_SUBCOLLECTION);
    const unsub = onSnapshot(
      query(ref, orderBy('createdAt', 'desc')),
      (snap) => {
        const list: PlcDoc[] = [];
        snap.forEach((d) => {
          const parsed = parseDoc(d.id, d.data());
          if (parsed && parsed.deletedAt == null) list.push(parsed);
        });
        setDocs(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcDocs.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, fromProvider]);

  const createDoc = useCallback(
    async (input: { title: string; url: string }): Promise<string> => {
      if (!plcId || !user) throw new Error('Not signed in');
      const ref = doc(
        collection(db, PLCS_COLLECTION, plcId, DOCS_SUBCOLLECTION)
      );
      await setPlcContentDoc(plcId, DOCS_SUBCOLLECTION, ref.id, {
        id: ref.id,
        title: input.title,
        url: input.url,
        createdBy: user.uid,
        createdByName: user.displayName ?? '',
        createdAt: PLC_SERVER_TIME,
        updatedAt: PLC_SERVER_TIME,
      });
      return ref.id;
    },
    [plcId, user]
  );

  const updateDoc = useCallback(
    async (
      docId: string,
      patch: {
        title?: string;
        url?: string;
        actionItems?: PlcActionItem[];
        actionItemsBase?: PlcActionItem[];
      }
    ): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      const { actionItems, actionItemsBase } = patch;
      if (patch.title !== undefined || patch.url !== undefined) {
        const renamed: Record<string, unknown> = { updatedAt: PLC_SERVER_TIME };
        if (patch.title !== undefined) renamed.title = patch.title;
        if (patch.url !== undefined) renamed.url = patch.url;
        await updatePlcContentDoc(plcId, DOCS_SUBCOLLECTION, docId, renamed);
        if (actionItems === undefined) return;
      }
      const fields: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      const ref = doc(db, PLCS_COLLECTION, plcId, DOCS_SUBCOLLECTION, docId);
      if (actionItems !== undefined && actionItemsBase !== undefined) {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const saved = parseActionItems(snap.data()?.actionItems);
          fields.actionItems = sanitizeActionItemsForWrite(
            rebaseActionItems(actionItemsBase, actionItems, saved)
          );
          tx.update(ref, fields);
        });
        return;
      }
      if (actionItems !== undefined) {
        fields.actionItems = sanitizeActionItemsForWrite(actionItems);
      }
      await firestoreUpdateDoc(ref, fields);
    },
    [plcId, user]
  );

  const deleteDoc = useCallback(
    async (docId: string): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      await updatePlcContentDoc(plcId, DOCS_SUBCOLLECTION, docId, {
        deletedAt: PLC_SERVER_TIME,
        updatedAt: PLC_SERVER_TIME,
      });
    },
    [plcId, user]
  );

  const restoreDoc = useCallback(
    async (docId: string): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      await updatePlcContentDoc(plcId, DOCS_SUBCOLLECTION, docId, {
        deletedAt: null,
        updatedAt: PLC_SERVER_TIME,
      });
    },
    [plcId, user]
  );

  return useMemo(() => {
    const resolved = fromProvider
      ? {
          docs: fromProvider.data,
          loading: fromProvider.loading,
          error: fromProvider.error,
        }
      : { docs, loading, error };
    return { ...resolved, createDoc, updateDoc, deleteDoc, restoreDoc };
  }, [
    fromProvider,
    docs,
    loading,
    error,
    createDoc,
    updateDoc,
    deleteDoc,
    restoreDoc,
  ]);
};
