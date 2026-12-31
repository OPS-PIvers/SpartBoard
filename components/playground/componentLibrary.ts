import { useEffect, useState } from 'react';
import type { SavedComponent } from '@/functions/src/shared/sketch/types';
import { newSketchId } from '@/functions/src/shared/sketch/parse';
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
