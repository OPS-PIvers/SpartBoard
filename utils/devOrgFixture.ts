import { isAuthBypass } from '@/config/firebase';
import type {
  DomainRecord,
  MemberRecord,
  OrgRecord,
  RoleRecord,
} from '@/types/organization';

export interface DevOrgFixture {
  organization: OrgRecord;
  domains: DomainRecord[];
  roles: RoleRecord[];
  members: MemberRecord[];
}

let fixture: DevOrgFixture | null = null;

export function setDevOrgFixture(next: DevOrgFixture | null): void {
  if (import.meta.env.DEV) fixture = next;
}

export function devOrgFixture(orgId: string | null): DevOrgFixture | null {
  if (!import.meta.env.DEV || !isAuthBypass || !fixture) return null;
  return orgId === fixture.organization.id ? fixture : null;
}
