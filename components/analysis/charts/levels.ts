import {
  proficiencyLevel,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';

const TOP = [45, 63, 137];
const LIGHT = [154, 168, 220];

/** One-hue brand blue ramp, top level darkest; every step clears 2:1 on white. */
export function levelRamp(n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : i / (n - 1);
    const c = TOP.map((v, k) => Math.round(v + (LIGHT[k] - v) * t));
    return `rgb(${c.join(',')})`;
  });
}

/** White text reads on the darker half of the ramp, slate on the lighter half. */
export const levelTextOnFill = (level: number, n: number): string =>
  level < n / 2 ? 'text-white' : 'text-slate-900';

export interface StandardsStudent {
  uid: string;
  name: string;
}

export interface StandardsTarget {
  id: string;
  code: string;
  label: string;
}

export interface LeveledScore {
  uid: string;
  name: string;
  value: number;
  level: number;
}

/** Each student with a score on the target, with their level on the scale. */
export function leveledScores(
  students: StandardsStudent[],
  targetId: string,
  value: (uid: string, targetId: string) => number | null,
  scale: ProficiencyScale
): LeveledScore[] {
  return students.flatMap((s) => {
    const v = value(s.uid, targetId);
    const level = proficiencyLevel(v, scale);
    return v === null || level === null
      ? []
      : [{ uid: s.uid, name: s.name, value: v, level }];
  });
}
