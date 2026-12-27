export function canEditPlc(
  plc: Record<string, unknown> | undefined,
  uid: string
): boolean {
  if (!plc) return false;
  const memberUids = Array.isArray(plc.memberUids) ? plc.memberUids : [];
  if (!memberUids.includes(uid)) return false;
  const members = (plc.members ?? {}) as Record<
    string,
    Record<string, unknown>
  >;
  const entry = members[uid];
  if (entry) return entry.role !== 'viewer' && entry.status !== 'removed';
  return true;
}
