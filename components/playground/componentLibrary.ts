// Where saved components are listed, saved and removed: Firestore on the Playground page (firestoreComponentLibrary.ts), the connector in a Claude chat.
import { useEffect, useState } from 'react';
import type { SavedComponent } from '@/types/sketch';
import { newSketchId } from '@/utils/sketch';
import type { ComponentDraft } from './savedComponents';

export const COMPONENT_LIST_LIMIT = 200;

export interface ComponentLibrary {
  subscribe: (
    next: (list: SavedComponent[]) => void,
    fail: (err: unknown) => void
  ) => () => void;
  save: (draft: ComponentDraft) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** A library whose code loads on first use, so a host that never uses it never loads it. */
export function lazyComponentLibrary(
  load: () => Promise<ComponentLibrary>
): ComponentLibrary {
  let loaded: Promise<ComponentLibrary> | null = null;
  const get = () => (loaded ??= load());
  return {
    subscribe: (next, fail) => {
      let stop: (() => void) | null = null;
      let done = false;
      get().then((lib) => {
        if (!done) stop = lib.subscribe(next, fail);
      }, fail);
      return () => {
        done = true;
        stop?.();
      };
    },
    save: async (draft) => (await get()).save(draft),
    remove: async (id) => (await get()).remove(id),
  };
}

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
