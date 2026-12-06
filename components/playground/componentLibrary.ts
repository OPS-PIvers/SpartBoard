// Where saved components are listed, saved and removed: Firestore on the Playground page, the connector in a Claude chat.
import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import { COMPONENTS_COLLECTION, type SavedComponent } from '@/types/sketch';
import { newSketchId, parseSavedComponent } from '@/utils/sketch';
import type { ComponentDraft } from './savedComponents';
import { sketchPerson } from './sketchPerson';

export const COMPONENT_LIST_LIMIT = 200;

export interface ComponentLibrary {
  subscribe: (
    next: (list: SavedComponent[]) => void,
    fail: (err: unknown) => void
  ) => () => void;
  save: (draft: ComponentDraft) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** Firestore refuses undefined fields; a JSON round trip drops them. */
const stored = (v: unknown) => JSON.parse(JSON.stringify(v)) as object;

export const firestoreComponentLibrary: ComponentLibrary = {
  subscribe: (next, fail) =>
    onSnapshot(
      query(
        collection(db, COMPONENTS_COLLECTION),
        orderBy('updatedAt', 'desc'),
        limit(COMPONENT_LIST_LIMIT)
      ),
      (snap) => next(snap.docs.map((d) => parseSavedComponent(d.id, d.data()))),
      fail
    ),
  save: async (draft) => {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    const now = Date.now();
    await setDoc(
      doc(db, COMPONENTS_COLLECTION, newSketchId()),
      stored({
        ...draft,
        createdBy: sketchPerson(user),
        createdAt: now,
        updatedAt: now,
      })
    );
  },
  remove: (id) => deleteDoc(doc(db, COMPONENTS_COLLECTION, id)),
};

/** A library kept in memory, for harness pages and tests. */
export function memoryComponentLibrary(
  seed: SavedComponent[] = []
): ComponentLibrary {
  let list = seed;
  const listeners = new Set<(l: SavedComponent[]) => void>();
  const emit = () => listeners.forEach((fn) => fn(list));
  return {
    subscribe: (next) => {
      listeners.add(next);
      next(list);
      return () => {
        listeners.delete(next);
      };
    },
    save: (draft) => {
      const now = Date.now();
      list = [
        {
          ...draft,
          id: newSketchId(),
          createdBy: { uid: 'mock-user-id', email: '', name: 'Admin' },
          createdAt: now,
          updatedAt: now,
        },
        ...list,
      ];
      emit();
      return Promise.resolve();
    },
    remove: (id) => {
      list = list.filter((c) => c.id !== id);
      emit();
      return Promise.resolve();
    },
  };
}

export type ComponentList =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; list: SavedComponent[] };

/** The saved components, kept current while mounted. */
export function useComponentList(lib: ComponentLibrary): ComponentList {
  const [shown, setShown] = useState<{
    lib: ComponentLibrary;
    value: ComponentList;
  }>({ lib, value: { state: 'loading' } });
  if (shown.lib !== lib) setShown({ lib, value: { state: 'loading' } });
  useEffect(
    () =>
      lib.subscribe(
        (list) => setShown({ lib, value: { state: 'ready', list } }),
        () => setShown({ lib, value: { state: 'error' } })
      ),
    [lib]
  );
  return shown.lib === lib ? shown.value : { state: 'loading' };
}
