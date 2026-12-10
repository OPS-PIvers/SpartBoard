import { useState } from 'react';
import {
  addAnnotation,
  parseAnnotations,
  NOTE_MAX_LENGTH,
  type AnnotationSpan,
  type HighlightColor,
  type StimulusAnnotation,
} from '@/utils/stimulusAnnotations';

const read = (key: string | null): StimulusAnnotation[] => {
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? parseAnnotations(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
};

const write = (key: string | null, list: StimulusAnnotation[]) => {
  if (!key) return;
  try {
    if (list.length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Storage blocked (privacy mode): highlights last until the page reloads.
  }
};

export interface StimulusAnnotations {
  list: StimulusAnnotation[];
  /** Highlights each span; returns the id of the first new highlight. */
  highlight: (
    spans: AnnotationSpan[],
    color: HighlightColor
  ) => string | undefined;
  setColor: (id: string, color: HighlightColor) => void;
  setNote: (id: string, note: string) => void;
  remove: (id: string) => void;
}

let seq = 0;
const newId = () => `h${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Per-device highlights for one attempt; a null key keeps them in memory only. */
export function useStimulusAnnotations(
  storageKey: string | null
): StimulusAnnotations {
  const [state, setState] = useState(() => ({
    key: storageKey,
    list: read(storageKey),
  }));
  // A new attempt or session gets its own key; reload from storage while rendering.
  let current = state;
  if (state.key !== storageKey) {
    current = { key: storageKey, list: read(storageKey) };
    setState(current);
  }
  const { list } = current;
  const commit = (next: StimulusAnnotation[]) => {
    write(storageKey, next);
    setState({ key: storageKey, list: next });
  };

  return {
    list,
    highlight: (spans, color) => {
      let next = list;
      let firstId: string | undefined;
      for (const span of spans) {
        const id = newId();
        firstId ??= id;
        next = addAnnotation(next, { ...span, id, color });
      }
      if (next !== list) commit(next);
      return firstId;
    },
    setColor: (id, color) =>
      commit(list.map((a) => (a.id === id ? { ...a, color } : a))),
    setNote: (id, note) => {
      const trimmed = note.trim().slice(0, NOTE_MAX_LENGTH);
      commit(
        list.map((a) => {
          if (a.id !== id) return a;
          const { note: _old, ...rest } = a;
          return trimmed ? { ...rest, note: trimmed } : rest;
        })
      );
    },
    remove: (id) => commit(list.filter((a) => a.id !== id)),
  };
}
