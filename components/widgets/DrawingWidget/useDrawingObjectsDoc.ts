import { useEffect, useRef, useState, useCallback } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { readDrawingObjects } from '@/utils/readDrawingObjects';
import { useSubShareDrawingObjects } from './useSubShareDrawingObjects';
import type { DrawableObject } from '@/types';

const FIRESTORE_BATCH_LIMIT = 450;

interface UseDrawingObjectsDocOptions {
  dashboardId: string | null | undefined;
  widgetId: string;
  pageId: string | null | undefined;
  ownerUid?: string | null;
  ownerDashboardId?: string | null;
  collaborates?: boolean;
}

interface UseDrawingObjectsDocResult {
  objects: DrawableObject[];
  addObject: (obj: DrawableObject) => Promise<void>;
  updateObject: (next: DrawableObject) => Promise<void>;
  removeObject: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  loading: boolean;
}

const LRU_MAX = 2;

interface EntrySubscriber {
  setObjects: (next: DrawableObject[]) => void;
  setLoading: (next: boolean) => void;
}

type ActiveSub = {
  unsubscribe: Unsubscribe;
  refs: number;
  lastObjects: DrawableObject[] | null;
  subscribers: Set<EntrySubscriber>;
};
const activeSubsByContext = new Map<string, Map<string, ActiveSub>>();

const subContextKey = (uid: string, dashboardId: string, widgetId: string) =>
  `${uid}::${dashboardId}::${widgetId}`;

export const __resetForTests = () => {
  for (const ctx of activeSubsByContext.values()) {
    for (const sub of ctx.values()) {
      try {
        sub.unsubscribe();
      } catch {
        // best-effort: tests routinely use stubbed unsubscribe fns
      }
    }
  }
  activeSubsByContext.clear();
};

const evictOldestIfFull = (contextMap: Map<string, ActiveSub>) => {
  while (contextMap.size >= LRU_MAX) {
    let evicted = false;
    for (const [key, sub] of contextMap.entries()) {
      if (sub.refs === 0) {
        sub.unsubscribe();
        contextMap.delete(key);
        evicted = true;
        break;
      }
    }
    if (!evicted) break;
  }
};

export const useDrawingObjectsDoc = ({
  dashboardId,
  widgetId,
  pageId,
  ownerUid,
  ownerDashboardId,
  collaborates = false,
}: UseDrawingObjectsDocOptions): UseDrawingObjectsDocResult => {
  const { user } = useAuth();
  const onHostCanvas = !!ownerUid && !!ownerDashboardId;
  const readOnly = onHostCanvas && !collaborates;
  const uid = onHostCanvas ? ownerUid : user?.uid;
  const sourceDashboardId = onHostCanvas ? ownerDashboardId : dashboardId;

  const inSubShare = useSubShareDrawingObjects(widgetId, pageId);
  const inShare = inSubShare.active;
  const hasPreconditions = !!user?.uid && !!sourceDashboardId && !!pageId;
  const [objects, setObjects] = useState<DrawableObject[]>([]);
  const [loading, setLoading] = useState(hasPreconditions);
  const canvasKey = `${uid ?? ''}/${sourceDashboardId ?? ''}`;
  const [shownCanvas, setShownCanvas] = useState(canvasKey);
  if (shownCanvas !== canvasKey) {
    setShownCanvas(canvasKey);
    setObjects([]);
    setLoading(hasPreconditions);
  }

  const subscribedKeyRef = useRef<{
    contextKey: string;
    pageId: string;
  } | null>(null);

  useEffect(() => {
    if (inShare || !uid || !sourceDashboardId || !pageId) {
      subscribedKeyRef.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setObjects((prev) => (prev.length === 0 ? prev : []));
      setLoading((prev) => (prev ? false : prev));
      return;
    }

    const contextKey = subContextKey(uid, sourceDashboardId, widgetId);
    let contextMap = activeSubsByContext.get(contextKey);
    if (!contextMap) {
      contextMap = new Map();
      activeSubsByContext.set(contextKey, contextMap);
    }

    let entry = contextMap.get(pageId);
    const isCacheReuse = !!entry;
    if (!entry) {
      evictOldestIfFull(contextMap);
      const colRef = collection(
        db,
        'users',
        uid,
        'dashboards',
        sourceDashboardId,
        'drawings',
        widgetId,
        'pages',
        pageId,
        'objects'
      );
      const newEntry: ActiveSub = {
        unsubscribe: () => undefined,
        refs: 0,
        lastObjects: null,
        subscribers: new Set<EntrySubscriber>(),
      };
      const unsubscribe = onSnapshot(
        colRef,
        (snapshot) => {
          const next = readDrawingObjects(snapshot.docs);
          newEntry.lastObjects = next;
          for (const sub of newEntry.subscribers) {
            sub.setObjects(next);
            sub.setLoading(false);
          }
        },
        (err) => {
          logError('useDrawingObjectsDoc.subscription', err, {
            dashboardId: sourceDashboardId,
            widgetId,
            pageId,
          });
          if (onHostCanvas) newEntry.lastObjects = [];
          for (const sub of newEntry.subscribers) {
            if (onHostCanvas) sub.setObjects([]);
            sub.setLoading(false);
          }
        }
      );
      newEntry.unsubscribe = unsubscribe;
      contextMap.set(pageId, newEntry);
      entry = newEntry;
    }
    entry.refs += 1;
    const subscriber: EntrySubscriber = { setObjects, setLoading };
    entry.subscribers.add(subscriber);
    subscribedKeyRef.current = { contextKey, pageId };

    if (isCacheReuse && entry.lastObjects !== null) {
      setObjects(entry.lastObjects);
      setLoading(false);
    } else {
      setLoading(true);
    }

    return () => {
      const subKey = subscribedKeyRef.current;
      if (!subKey) return;
      const cm = activeSubsByContext.get(subKey.contextKey);
      if (!cm) return;
      const e = cm.get(subKey.pageId);
      if (!e) return;
      e.subscribers.delete(subscriber);
      e.refs -= 1;
      const ctxKey = subKey.contextKey;
      queueMicrotask(() => {
        const currentCm = activeSubsByContext.get(ctxKey);
        if (!currentCm) return;
        let totalRefs = 0;
        for (const sub of currentCm.values()) totalRefs += sub.refs;
        if (totalRefs > 0) return;
        for (const sub of currentCm.values()) sub.unsubscribe();
        activeSubsByContext.delete(ctxKey);
      });
    };
  }, [inShare, onHostCanvas, uid, sourceDashboardId, widgetId, pageId]);

  const buildDocRef = useCallback(
    (objectId: string) => {
      if (readOnly || !uid || !sourceDashboardId || !pageId) return null;
      return doc(
        db,
        'users',
        uid,
        'dashboards',
        sourceDashboardId,
        'drawings',
        widgetId,
        'pages',
        pageId,
        'objects',
        objectId
      );
    },
    [readOnly, uid, sourceDashboardId, widgetId, pageId]
  );

  const addObject = useCallback(
    async (obj: DrawableObject) => {
      const ref = buildDocRef(obj.id);
      if (!ref) return;
      await setDoc(ref, obj);
    },
    [buildDocRef]
  );

  const updateObject = useCallback(
    async (next: DrawableObject) => {
      const ref = buildDocRef(next.id);
      if (!ref) return;
      await setDoc(ref, next);
    },
    [buildDocRef]
  );

  const removeObject = useCallback(
    async (id: string) => {
      const ref = buildDocRef(id);
      if (!ref) return;
      await deleteDoc(ref);
    },
    [buildDocRef]
  );

  const clear = useCallback(async () => {
    if (readOnly || !uid || !sourceDashboardId || !pageId) return;
    const ids = objects.map((o) => o.id);
    if (ids.length === 0) return;
    for (let i = 0; i < ids.length; i += FIRESTORE_BATCH_LIMIT) {
      const batch = writeBatch(db);
      const slice = ids.slice(i, i + FIRESTORE_BATCH_LIMIT);
      for (const id of slice) {
        const ref = doc(
          db,
          'users',
          uid,
          'dashboards',
          sourceDashboardId,
          'drawings',
          widgetId,
          'pages',
          pageId,
          'objects',
          id
        );
        batch.delete(ref);
      }
      await batch.commit();
    }
  }, [readOnly, uid, sourceDashboardId, widgetId, pageId, objects]);

  if (inShare) {
    return {
      objects: inSubShare.objects,
      addObject: inSubShare.addObject,
      updateObject: inSubShare.updateObject,
      removeObject: inSubShare.removeObject,
      clear: inSubShare.clear,
      loading: inSubShare.loading,
    };
  }

  return { objects, addObject, updateObject, removeObject, clear, loading };
};
