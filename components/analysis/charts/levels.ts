import { SCALE_COLOR_STYLES } from '@/utils/gradebook/scaleColors';
import {
  proficiencyLevel,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';

/** Each level's own scale color, top level first, as the teacher set it on the scale. */
export function levelColors(scale: ProficiencyScale): string[] {
  return scale.levels.map((l) => SCALE_COLOR_STYLES[l.color].hex);
}

const channel = (v: number): number => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** White text where it clears 4.5:1 on the fill, otherwise dark text. */
export function textOnFill(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const l =
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255);
  return 1.05 / (l + 0.05) >= 4.5 ? 'text-white' : 'text-slate-900';
}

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

export interface ReteachGroup {
  target: StandardsTarget;
  below: LeveledScore[];
  total: number;
}

/** ANALYSIS.md D14, D15: standards ranked by how many students sit below the top level, lowest score first. */
export function reteachGroups(
  scale: ProficiencyScale,
  targets: readonly StandardsTarget[],
  students: StandardsStudent[],
  value: (uid: string, targetId: string) => number | null
): ReteachGroup[] {
  return targets
    .map((target) => {
      const all = leveledScores(students, target.id, value, scale);
      return {
        target,
        below: all
          .filter((x) => x.level > 0)
          .sort((a, b) => a.value - b.value || a.name.localeCompare(b.name)),
        total: all.length,
      };
    })
    .filter((g) => g.below.length > 0)
    .sort(
      (a, b) =>
        b.below.length - a.below.length ||
        a.target.code.localeCompare(b.target.code, undefined, { numeric: true })
    );
}

/** A score rounded for display, never rounded up into the next level (79.6 shows 79, not 80). */
export function shownScore(value: number, scale: ProficiencyScale): number {
  const r = Math.round(value);
  return proficiencyLevel(r, scale) === proficiencyLevel(value, scale)
    ? r
    : Math.floor(value);
}
