import type { ActorRole } from '@/types/organization';

export interface SectionScope {
  superOnly?: boolean;
  domainAdminOnly?: boolean;
  operatorOnly?: boolean;
}

export function isSectionVisible(
  section: SectionScope,
  actorRole: ActorRole,
  otherDistrict = false
): boolean {
  if (section.superOnly && actorRole !== 'super_admin') return false;
  if (section.domainAdminOnly && actorRole === 'building_admin') return false;
  if (section.operatorOnly && otherDistrict && actorRole !== 'super_admin')
    return false;
  return true;
}

export function filterVisibleSections<T extends SectionScope>(
  sections: readonly T[],
  actorRole: ActorRole,
  otherDistrict = false
): T[] {
  return sections.filter((s) => isSectionVisible(s, actorRole, otherDistrict));
}
