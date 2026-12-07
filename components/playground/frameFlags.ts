// The features each working widget Frame's page has checked, for that Frame's Previews menu.
import { useSyncExternalStore } from 'react';
import type { SketchFrame } from '@/types/sketch';
import type { AskedFlag } from './workingWidget/frameParams';

/** One list per Frame and what it runs, so another widget or view never shows stale features. */
export const frameFlagsKey = (frame: SketchFrame): string =>
  frame.content.kind === 'widget'
    ? [
        frame.id,
        frame.content.widgetType,
        frame.content.fixture,
        frame.content.view ?? '',
      ].join('|')
    : frame.id;

const asked = new Map<string, readonly AskedFlag[]>();
const listeners = new Set<() => void>();
const NONE: readonly AskedFlag[] = [];

const same = (a: readonly AskedFlag[], b: readonly AskedFlag[]): boolean =>
  a.length === b.length &&
  a.every((f, i) => f.id === b[i].id && f.base === b[i].base);

/** Keeps the latest list a Frame's widget page sent; a reload only adds to it. */
export const reportFrameFlags = (
  key: string,
  flags: readonly AskedFlag[]
): void => {
  const merged = new Map((asked.get(key) ?? NONE).map((f) => [f.id, f]));
  for (const f of flags) merged.set(f.id, f);
  const next = [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
  if (same(next, asked.get(key) ?? NONE)) return;
  asked.set(key, next);
  listeners.forEach((fn) => fn());
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** The features a Frame's widget has checked so far. */
export const useFrameFlags = (key: string): readonly AskedFlag[] =>
  useSyncExternalStore(subscribe, () => asked.get(key) ?? NONE);
