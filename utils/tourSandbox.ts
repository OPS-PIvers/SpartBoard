import { useSyncExternalStore } from 'react';
import type { TourMaterialContent, TourMaterialKind } from '@/types';

export type SandboxOrigin = 'created' | 'sample' | 'copy';

export interface SandboxItem extends TourMaterialContent {
  origin: SandboxOrigin;
  seq: number;
  changed?: boolean;
}

type Shelf = ReadonlyMap<string, SandboxItem>;

export interface TourSandboxState {
  active: boolean;
  items: Readonly<Record<TourMaterialKind, Shelf>>;
  removed: Readonly<Record<TourMaterialKind, ReadonlySet<string>>>;
  passthrough: ReadonlySet<string>;
  bound: ReadonlyMap<string, { kind: TourMaterialKind; id: string }>;
  assignmentPatches: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

export const TOUR_MATERIAL_KINDS: readonly TourMaterialKind[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'activity-wall',
];

const empty = (): TourSandboxState => ({
  active: false,
  items: {
    quiz: new Map(),
    'video-activity': new Map(),
    'guided-learning': new Map(),
    'mini-app': new Map(),
    'activity-wall': new Map(),
  },
  removed: {
    quiz: new Set(),
    'video-activity': new Set(),
    'guided-learning': new Set(),
    'mini-app': new Set(),
    'activity-wall': new Set(),
  },
  passthrough: new Set(),
  bound: new Map(),
  assignmentPatches: new Map(),
});

let state = empty();
let seq = 0;
const listeners = new Set<() => void>();
const emit = (next: TourSandboxState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const getTourSandbox = (): TourSandboxState => state;

export const useTourSandbox = (): TourSandboxState =>
  useSyncExternalStore(subscribe, getTourSandbox, getTourSandbox);

export const startTourSandbox = (): void => emit({ ...empty(), active: true });

export const endTourSandbox = (): void => {
  if (state.active) emit(empty());
};

export const isTourSandboxActive = (): boolean => state.active;

const SANDBOX_PREFIX = 'tour-sandbox-';

export const sandboxId = (): string =>
  `${SANDBOX_PREFIX}${crypto.randomUUID()}`;

export const isSandboxId = (id: unknown): boolean =>
  typeof id === 'string' && id.startsWith(SANDBOX_PREFIX);

export const fakeJoinCode = (): string =>
  Array.from(
    { length: 6 },
    () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]
  ).join('');

export const isSandboxed = (id?: string | null): boolean =>
  state.active && !(id && state.passthrough.has(id));

export const sandboxGet = (
  kind: TourMaterialKind,
  id: string
): SandboxItem | undefined => state.items[kind].get(id);

export const sandboxFind = (
  kind: TourMaterialKind,
  match: (meta: Record<string, unknown>) => boolean
): [string, SandboxItem] | undefined =>
  [...state.items[kind]].find(([, item]) => match(item.meta));

export const sandboxPut = (
  kind: TourMaterialKind,
  id: string,
  content: TourMaterialContent,
  origin: SandboxOrigin = 'created'
): void => {
  if (!state.active) return;
  const shelf = new Map(state.items[kind]);
  const prev = shelf.get(id);
  shelf.set(id, {
    ...content,
    origin: prev?.origin ?? origin,
    seq: ++seq,
    changed: !!prev,
  });
  emit({ ...state, items: { ...state.items, [kind]: shelf } });
};

export const sandboxRemove = (kind: TourMaterialKind, id: string): void => {
  if (!state.active) return;
  const shelf = new Map(state.items[kind]);
  const wasCopy = shelf.get(id)?.origin === 'copy';
  const existed = shelf.delete(id);
  const removed =
    !existed || wasCopy
      ? { ...state.removed, [kind]: new Set(state.removed[kind]).add(id) }
      : state.removed;
  emit({ ...state, items: { ...state.items, [kind]: shelf }, removed });
};

export const setSandboxPassthrough = (ids: readonly string[]): void => {
  if (state.active) emit({ ...state, passthrough: new Set(ids) });
};

export const bindTourMaterial = (
  materialId: string,
  kind: TourMaterialKind,
  id: string
): void => {
  if (!state.active) return;
  emit({ ...state, bound: new Map(state.bound).set(materialId, { kind, id }) });
};

export const tourMaterialItem = (
  materialId: string
): { kind: TourMaterialKind; id: string } | undefined =>
  state.bound.get(materialId);

export const sandboxPatchAssignment = (
  id: string,
  patch: Readonly<Record<string, unknown>>
): void => {
  if (!state.active || !id) return;
  const prev = state.assignmentPatches.get(id);
  emit({
    ...state,
    assignmentPatches: new Map(state.assignmentPatches).set(id, {
      ...prev,
      ...patch,
    }),
  });
};

export function withSandboxAssignmentPatches<T extends { id: string }>(
  real: readonly T[],
  sandbox: TourSandboxState
): T[] {
  const patches = sandbox.assignmentPatches;
  if (!sandbox.active || patches.size === 0) return real as T[];
  return real.map((a) => {
    const patch = patches.get(a.id);
    return patch ? { ...a, ...patch } : a;
  });
}

export function mergeSandboxList<T extends { id: string }>(
  real: readonly T[],
  kind: TourMaterialKind,
  sandbox: TourSandboxState
): T[] {
  if (!sandbox.active) return real as T[];
  const shelf = sandbox.items[kind];
  const removed = sandbox.removed[kind];
  if (shelf.size === 0 && removed.size === 0) return real as T[];
  const own = [...shelf.values()]
    .filter((item) => item.origin !== 'copy')
    .sort((a, b) => b.seq - a.seq)
    .map((item) => item.meta as unknown as T);
  const rest = real
    .filter((r) => !removed.has(r.id))
    .map((r) => {
      const copy = shelf.get(r.id);
      return copy ? (copy.meta as unknown as T) : r;
    });
  return [...own, ...rest];
}

export const keepableSandboxItems = (): {
  kind: TourMaterialKind;
  id: string;
  title: string;
}[] =>
  TOUR_MATERIAL_KINDS.flatMap((kind) =>
    [...state.items[kind]]
      .filter(
        ([, item]) =>
          item.origin === 'created' ||
          (item.origin === 'sample' && item.changed)
      )
      .map(([id, item]) => ({
        kind,
        id,
        title: typeof item.meta.title === 'string' ? item.meta.title : '',
      }))
  );

type Keeper = (content: TourMaterialContent) => Promise<void>;
const keepers = new Map<TourMaterialKind, Keeper[]>();

export const registerSandboxKeeper = (
  kind: TourMaterialKind,
  keeper: Keeper
): (() => void) => {
  keepers.set(kind, [...(keepers.get(kind) ?? []), keeper]);
  return () =>
    keepers.set(
      kind,
      (keepers.get(kind) ?? []).filter((k) => k !== keeper)
    );
};

export const keepSandboxItem = async (
  kind: TourMaterialKind,
  id: string
): Promise<boolean> => {
  const item = state.items[kind].get(id);
  const keeper = keepers.get(kind)?.at(-1);
  if (!item || !keeper) return false;
  await keeper({ meta: item.meta, data: item.data });
  return true;
};

const touchesSandbox = (arg: unknown): boolean =>
  isSandboxId(arg) ||
  (Array.isArray(arg) && arg.some(touchesSandbox)) ||
  (!!arg &&
    typeof arg === 'object' &&
    isSandboxId((arg as { id?: unknown }).id));

export function sandboxApi<T extends object>(api: T, overrides: Partial<T>): T {
  if (!state.active) return api;
  const out = { ...api } as Record<string, unknown>;
  for (const [key, value] of Object.entries(api)) {
    if (typeof value !== 'function') continue;
    const fn = value as (...args: unknown[]) => unknown;
    out[key] = (...args: unknown[]) =>
      args.some(touchesSandbox) ? Promise.resolve(undefined) : fn(...args);
  }
  return { ...(out as T), ...overrides };
}
