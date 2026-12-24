import type { StudentOverride } from '@/types';

const TRI_STATE_KEYS = new Set<string>(['blockCopyPaste']);

export const isEmptyStudentOverride = (
  override: StudentOverride | undefined
): boolean => {
  if (!override) return true;
  const entries: Array<[string, unknown]> = Object.entries(override);
  return entries.every(([key, value]) => {
    if (value === undefined || value === null) return true;
    if (value === false) return !TRI_STATE_KEYS.has(key);
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === 'object') return Object.keys(value).length === 0;
    return false;
  });
};

const WINDOW_SHIFT_KEYS = new Set(['openAt', 'closeAt']);

export const withoutWindowShift = (
  override: StudentOverride
): StudentOverride => {
  if (override.openAt === undefined && override.closeAt === undefined)
    return override;
  const { openAt: _openAt, closeAt: _closeAt, ...rest } = override;
  return rest;
};

const compactStudentOverride = (override: StudentOverride): StudentOverride => {
  const next: Record<string, unknown> = {};
  const entries: Array<[string, unknown]> = Object.entries(override);
  for (const [key, value] of entries) {
    if (WINDOW_SHIFT_KEYS.has(key)) continue;
    if (value === undefined) continue;
    if (value === false && !TRI_STATE_KEYS.has(key)) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0
    ) {
      continue;
    }
    next[key] = value;
  }
  return next;
};

export const setRosterDefaultOverride = (
  overrides: Record<string, StudentOverride>,
  studentId: string,
  next: StudentOverride
): Record<string, StudentOverride> => {
  const result = { ...overrides };
  if (isEmptyStudentOverride(next)) delete result[studentId];
  else result[studentId] = compactStudentOverride(next);
  return result;
};

const LIST_KEY = 'supports';
const MAX_LIST_ITEMS = 5;

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export const sharedStudentOverride = (
  overrides: Record<string, StudentOverride>,
  studentIds: string[]
): StudentOverride => {
  if (studentIds.length === 0) return {};
  const [first, ...rest] = studentIds.map((id) =>
    compactStudentOverride(overrides[id] ?? {})
  );
  const shared: Record<string, unknown> = {};
  const entries: Array<[string, unknown]> = Object.entries(first);
  for (const [key, value] of entries) {
    if (key === LIST_KEY) {
      const common = (value as unknown[]).filter((item) =>
        rest.every((o) =>
          (o.supports ?? []).some((other) => sameValue(other, item))
        )
      );
      if (common.length > 0) shared[key] = common;
      continue;
    }
    if (
      rest.every((o) => sameValue((o as Record<string, unknown>)[key], value))
    )
      shared[key] = value;
  }
  return shared;
};

export const applyGroupOverride = (
  overrides: Record<string, StudentOverride>,
  studentIds: string[],
  next: StudentOverride
): Record<string, StudentOverride> => {
  const prev: Record<string, unknown> = {
    ...sharedStudentOverride(overrides, studentIds),
  };
  const after: Record<string, unknown> = { ...next };
  const changed = [...new Set([...Object.keys(prev), ...Object.keys(after)])]
    .filter((key) => !WINDOW_SHIFT_KEYS.has(key))
    .filter((key) => !sameValue(prev[key], after[key]));
  if (changed.length === 0) return overrides;
  let result = overrides;
  const before = (prev[LIST_KEY] as unknown[] | undefined) ?? [];
  const now = (after[LIST_KEY] as unknown[] | undefined) ?? [];
  const added = now.filter((x) => !before.some((y) => sameValue(x, y)));
  const removed = before.filter((x) => !now.some((y) => sameValue(x, y)));
  for (const id of studentIds) {
    const own: Record<string, unknown> = { ...(result[id] ?? {}) };
    for (const key of changed) {
      if (key !== LIST_KEY) {
        own[key] = after[key];
        continue;
      }
      const mine = ((own[key] as unknown[] | undefined) ?? []).filter(
        (x) => !removed.some((y) => sameValue(x, y))
      );
      own[key] = [
        ...mine,
        ...added.filter((x) => !mine.some((y) => sameValue(x, y))),
      ].slice(0, MAX_LIST_ITEMS);
    }
    result = setRosterDefaultOverride(result, id, own);
  }
  return result;
};

export const mergeOverrideEdits = (
  latest: Record<string, StudentOverride>,
  base: Record<string, StudentOverride>,
  edited: Record<string, StudentOverride>
): Record<string, StudentOverride> => {
  const result = { ...latest };
  for (const id of new Set([...Object.keys(base), ...Object.keys(edited)])) {
    if (sameValue(base[id], edited[id])) continue;
    if (edited[id] === undefined) delete result[id];
    else result[id] = edited[id];
  }
  return result;
};

export const rebaseOverrides = (
  latest: Record<string, StudentOverride>,
  base: Record<string, StudentOverride>,
  edited: Record<string, StudentOverride>
): Record<string, StudentOverride> => {
  let result = { ...edited };
  const ids = new Set([...Object.keys(base), ...Object.keys(latest)]);
  for (const id of ids) {
    const from = (base[id] ?? {}) as Record<string, unknown>;
    const to = (latest[id] ?? {}) as Record<string, unknown>;
    const row = { ...((edited[id] ?? {}) as Record<string, unknown>) };
    let touched = false;
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      if (sameValue(from[key], to[key])) continue;
      if (!sameValue(row[key], from[key])) continue;
      if (to[key] === undefined) delete row[key];
      else row[key] = to[key];
      touched = true;
    }
    if (touched) result = setRosterDefaultOverride(result, id, row);
  }
  return result;
};
