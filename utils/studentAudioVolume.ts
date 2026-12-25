import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import { readStored } from '@/utils/safeStorage';
import { writeStored } from '@/utils/safeStorage';

export const STUDENT_VOLUME_STORAGE_KEY = 'student_audio_volume';
export const STUDENT_MUTED_STORAGE_KEY = 'student_audio_muted';

export interface StudentVolume {
  level: number;
  muted: boolean;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

const initial = (): StudentVolume => {
  if (typeof window === 'undefined') return { level: 1, muted: false };
  const raw = readStored(STUDENT_VOLUME_STORAGE_KEY);
  const n = raw === null ? NaN : Number(raw);
  return {
    level: Number.isFinite(n) ? clamp(n) : 1,
    muted: readStored(STUDENT_MUTED_STORAGE_KEY) === 'true',
  };
};

let state: StudentVolume = initial();
const listeners = new Set<() => void>();

export const getStudentVolume = (): StudentVolume => state;

export const effectiveStudentVolume = (v: StudentVolume = state): number =>
  v.muted ? 0 : v.level;

export const subscribeStudentVolume = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function setStudentVolume(next: Partial<StudentVolume>): void {
  const level = next.level === undefined ? state.level : clamp(next.level);
  const muted =
    next.muted ?? (next.level !== undefined && level > 0 ? false : state.muted);
  if (level === state.level && muted === state.muted) return;
  state = { level, muted };
  writeStored(STUDENT_VOLUME_STORAGE_KEY, String(level));
  writeStored(STUDENT_MUTED_STORAGE_KEY, String(muted));
  for (const l of listeners) l();
}

export function resetStudentVolumeForTests(): void {
  state = initial();
  for (const l of listeners) l();
}

export const useStudentVolume = (): StudentVolume =>
  useSyncExternalStore(
    subscribeStudentVolume,
    getStudentVolume,
    getStudentVolume
  );

export function useStudentVolumeOn(
  ref: RefObject<HTMLMediaElement | null>,
  enabled = true
): void {
  const volume = effectiveStudentVolume(useStudentVolume());
  useEffect(() => {
    if (enabled && ref.current) ref.current.volume = volume;
  }, [ref, volume, enabled]);
}
