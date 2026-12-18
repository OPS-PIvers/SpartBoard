type Doc = Record<string, unknown>;

export function pointerMembers(pointer: Doc | undefined): string[] {
  if (!pointer) return [];
  const listed = Array.isArray(pointer.memberUids)
    ? pointer.memberUids.filter((u): u is string => typeof u === 'string')
    : [];
  const holder = pointer.teacherUid;
  return typeof holder === 'string' && !listed.includes(holder)
    ? [holder, ...listed]
    : listed;
}
