import type { ClassLinkClass, ClassRoster } from '@/types';

export interface AssignClassPickerValue {
  rosterIds: string[];
}

export function makeEmptyPickerValue(): AssignClassPickerValue {
  return { rosterIds: [] };
}

export function formatClassLinkClassLabel(cls: ClassLinkClass): string {
  const subjectPrefix = cls.subject ? `${cls.subject} - ` : '';
  const codeSuffix = cls.classCode ? ` (${cls.classCode})` : '';
  return `${subjectPrefix}${cls.title}${codeSuffix}`;
}

export function resolveSelectedRosters(
  value: AssignClassPickerValue,
  rosters: ClassRoster[]
): ClassRoster[] {
  if (value.rosterIds.length === 0) return [];
  const byId = new Map(rosters.map((r) => [r.id, r]));
  return value.rosterIds
    .map((id) => byId.get(id))
    .filter((r): r is ClassRoster => r !== undefined);
}
