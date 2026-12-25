import type { ClassRoster, SubstituteShareRoster } from '@/types';
import { resolveStudentTargetRef } from '@/utils/studentTargetRef';

export const ROSTER_SUPPORTS_KEY_ID = 'roster_supports';
const MAX_LANGUAGE_LENGTH = 35;

export interface SubShareStandingSupport {
  readAloud?: true;
  language?: string;
}

export interface SubShareRosterSupportsDoc {
  kind: 'rosterSupports';
  bundledAt: number;
  byRosterId: Record<string, Record<string, SubShareStandingSupport>>;
}

function supportKey(
  student: ClassRoster['students'][number],
  roster: ClassRoster
): string | null {
  const ref = resolveStudentTargetRef(student, roster);
  if (!ref) return null;
  return ref.kind === 'classlink'
    ? ref.sourcedId
    : `test:${ref.email.toLowerCase()}`;
}

export function subShareRosterSupports(
  rosters: readonly ClassRoster[],
  shared: readonly SubstituteShareRoster[],
  bundledAt: number
): SubShareRosterSupportsDoc | null {
  const sharedIds = new Set(shared.map((r) => r.id));
  const byRosterId: SubShareRosterSupportsDoc['byRosterId'] = {};
  for (const roster of rosters) {
    if (!sharedIds.has(roster.id)) continue;
    const standing = roster.defaultOverridesByStudentId ?? {};
    const students: Record<string, SubShareStandingSupport> = {};
    for (const student of roster.students) {
      const override = standing[student.id];
      if (!override) continue;
      const support: SubShareStandingSupport = {};
      if (override.readAloud === true) support.readAloud = true;
      if (
        typeof override.language === 'string' &&
        override.language.length > 0 &&
        override.language.length <= MAX_LANGUAGE_LENGTH
      )
        support.language = override.language;
      if (Object.keys(support).length === 0) continue;
      const key = supportKey(student, roster);
      if (key) students[key] = support;
    }
    if (Object.keys(students).length > 0) byRosterId[roster.id] = students;
  }
  return Object.keys(byRosterId).length > 0
    ? { kind: 'rosterSupports', bundledAt, byRosterId }
    : null;
}
