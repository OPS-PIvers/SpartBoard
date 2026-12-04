// The student's in-app volume for audio SpartBoard plays, kept per device.
import { useEffect, useSyncExternalStore, type RefObject } from 'react';

export const STUDENT_VOLUME_STORAGE_KEY = 'student_audio_volume';
export const STUDENT_MUTED_STORAGE_KEY = 'student_audio_muted';

export interface StudentVolume {
  /** 0 to 1, the slider position. */
  level: number;
  muted: boolean;
}

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));

const initial = (): StudentVolume => {
  if (typeof window === 'undefined') return { level: 1, muted: false };
  const raw = read(STUDENT_VOLUME_STORAGE_KEY);
  const n = raw === null ? NaN : Number(raw);
  return {
    level: Number.isFinite(n) ? clamp(n) : 1,
    muted: read(STUDENT_MUTED_STORAGE_KEY) === 'true',
  };
};

let state: StudentVolume = initial();
const listeners = new Set<() => void>();

export const getStudentVolume = (): StudentVolume => state;

/** The value to give an audio element's `volume`. */
export const effectiveStudentVolume = (v: StudentVolume = state): number =>
  v.muted ? 0 : v.level;

export const subscribeStudentVolume = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function setStudentVolume(next: Partial<StudentVolume>): void {
  const level = next.level === undefined ? state.level : clamp(next.level);
  // Dragging up from silence unmutes, as a system volume slider does.
  const muted =
    next.muted ?? (next.level !== undefined && level > 0 ? false : state.muted);
  if (level === state.level && muted === state.muted) return;
  state = { level, muted };
  write(STUDENT_VOLUME_STORAGE_KEY, String(level));
  write(STUDENT_MUTED_STORAGE_KEY, String(muted));
  for (const l of listeners) l();
}

/** Test-only: drop the cached value and read storage again. */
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

/** Keeps a mounted audio element at the student's volume as it changes. */
export function useStudentVolumeOn(
  ref: RefObject<HTMLMediaElement | null>,
  enabled = true
): void {
  const volume = effectiveStudentVolume(useStudentVolume());
  useEffect(() => {
    if (enabled && ref.current) ref.current.volume = volume;
  }, [ref, volume, enabled]);
}
