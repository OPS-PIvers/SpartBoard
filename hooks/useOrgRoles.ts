import { useOrgCollection } from '@/hooks/useOrgCollection';
import { isAuthBypass } from '@/config/firebase';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { devOrgFixture } from '@/utils/devOrgFixture';
import { useAuth } from '@/context/useAuth';
import type { CapabilityId, RoleRecord } from '@/types/organization';

const permsEqual = (
  a: RoleRecord['perms'] | undefined,
  b: RoleRecord['perms'] | undefined
): boolean => {
  const left = (a ?? {}) as RoleRecord['perms'];
  const right = (b ?? {}) as RoleRecord['perms'];
  const leftKeys = Object.keys(left) as CapabilityId[];
  if (leftKeys.length !== Object.keys(right).length) return false;
  for (const key of leftKeys) {
    if (left[key] !== right[key]) return false;
  }
  return true;
};

export const useOrgRoles = (orgId: string | null) => {
  const { user } = useAuth();
  const shouldSubscribe = !isAuthBypass && Boolean(user) && Boolean(orgId);
  const {
    items: roles,
    error,
    loading,
  } = useOrgCollection<RoleRecord>(
    orgId,
    'roles',
    shouldSubscribe,
    'useOrgRoles'
  );

  const saveRoles = async (
    workingRoles: RoleRecord[],
    options: { canEditSystemRoles?: boolean } = {}
  ): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }

    const workingIds = new Set(workingRoles.map((r) => r.id));
    const upserts = workingRoles
      .filter((r) => !r.system)
      .map((r) => ({
        id: r.id,
        name: r.name,
        blurb: r.blurb ?? '',
        color: r.color,
        perms: r.perms ?? {},
      }));

    const liveById = new Map(roles.map((r) => [r.id, r]));
    const systemPerms = options.canEditSystemRoles
      ? workingRoles
          .filter((r) => r.system)
          .filter((r) => {
            const live = liveById.get(r.id);
            if (!live) return false;
            return !permsEqual(live.perms, r.perms);
          })
          .map((r) => ({ id: r.id, perms: r.perms ?? {} }))
      : [];

    const deletes = roles
      .filter((r) => !r.system && !workingIds.has(r.id))
      .map((r) => r.id);

    await callOrgAdmin({
      action: 'saveRoles',
      orgId,
      upserts,
      systemPerms,
      deletes,
    });
  };

  const resetRoles = async (): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const deletes = roles.filter((r) => !r.system).map((r) => r.id);
    if (deletes.length === 0) return;
    await callOrgAdmin({
      action: 'saveRoles',
      orgId,
      upserts: [],
      systemPerms: [],
      deletes,
    });
  };

  const fixture = devOrgFixture(orgId);
  return {
    roles: fixture?.roles ?? roles,
    loading: fixture ? false : loading,
    error,
    saveRoles,
    resetRoles,
  };
};
