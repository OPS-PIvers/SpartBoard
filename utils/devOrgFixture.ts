// DEV harness pages only: a sample district the org hooks show instead of reading Firestore.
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

/** Called by a /*-dev harness; does nothing outside a dev build. */
export function setDevOrgFixture(next: DevOrgFixture | null): void {
  if (import.meta.env.DEV) fixture = next;
}

/** The harness's sample district for `orgId`, or null everywhere else (always null in production builds). */
export function devOrgFixture(orgId: string | null): DevOrgFixture | null {
  if (!import.meta.env.DEV || !isAuthBypass || !fixture) return null;
  return orgId === fixture.organization.id ? fixture : null;
}
