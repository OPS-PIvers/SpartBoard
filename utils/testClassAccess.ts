export const canReadTestClasses = (
  orgId: string | null | undefined,
  roleId: string | null | undefined
): boolean => {
  if (!orgId || !orgId.trim()) return false;
  return roleId === 'super_admin' || roleId === 'domain_admin';
};
