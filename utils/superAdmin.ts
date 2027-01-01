import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';

export const isSuperAdminActor = (
  email: string | null | undefined,
  memberRoleId: string | null | undefined,
  memberOrgId: string | null | undefined
): boolean => {
  if (!email) return false;
  return memberRoleId === 'super_admin' && memberOrgId === OPERATOR_ORG_ID;
};

const ORG_ADMIN_ROLE_IDS: readonly string[] = [
  'super_admin',
  'domain_admin',
  'building_admin',
];

export const isOrgOnlyAdmin = (
  isAdmin: boolean | null,
  memberRoleId: string | null | undefined,
  memberOrgId: string | null | undefined
): boolean =>
  isAdmin === false &&
  !!memberOrgId &&
  !!memberRoleId &&
  ORG_ADMIN_ROLE_IDS.includes(memberRoleId);

export const isOtherDistrictAdmin = (
  isAdmin: boolean | null,
  memberRoleId: string | null | undefined,
  memberOrgId: string | null | undefined
): boolean =>
  isOrgOnlyAdmin(isAdmin, memberRoleId, memberOrgId) &&
  memberRoleId === 'domain_admin' &&
  memberOrgId !== OPERATOR_ORG_ID;

export interface AdminDocProvenance {
  source?: string;
  orgId?: string;
  roleId?: string;
}

export const isGlobalAdminDoc = (
  adminDoc: AdminDocProvenance | null | undefined
): boolean =>
  adminDoc?.source !== 'organizationMembersSync' ||
  (adminDoc.orgId === OPERATOR_ORG_ID && adminDoc.roleId === 'super_admin');

export const isSiteAdminActor = (
  isAdmin: boolean | null,
  adminDoc: AdminDocProvenance | null | undefined
): boolean => {
  if (isAdmin !== true) return false;
  if (adminDoc?.source !== 'organizationMembersSync') return true;
  return (
    adminDoc.orgId === OPERATOR_ORG_ID &&
    (adminDoc.roleId === 'super_admin' || adminDoc.roleId === 'domain_admin')
  );
};
