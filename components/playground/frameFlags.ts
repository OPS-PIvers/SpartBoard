import { useSyncExternalStore } from 'react';
import type { SketchFrame } from '@/functions/src/shared/sketch/types';
import type { AskedFlag } from './workingWidget/frameParams';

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

export const useFrameFlags = (key: string): readonly AskedFlag[] =>
  useSyncExternalStore(subscribe, () => asked.get(key) ?? NONE);
