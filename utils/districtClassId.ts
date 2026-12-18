// Mirrored in functions/src/districtClassId.ts; tests/utils/districtClassIdParity.test.ts keeps them equal.

const ORONO_ORG_ID = 'orono';

/** True when ids from this district need its prefix: any org but Orono, with no ':' to keep ids unambiguous. */
function qualifies(orgId: string | null | undefined): orgId is string {
  if (!orgId || orgId === ORONO_ORG_ID) return false;
  if (orgId.includes(':')) {
    throw new Error('districtClassId: invalid orgId');
  }
  return true;
}

/** Class id as stored: Orono (or no org) keeps the raw ClassLink id; other districts get `{orgId}:` once. */
export function qualifyClassId(
  orgId: string | null | undefined,
  classId: string
): string {
  if (!qualifies(orgId)) return classId;
  const prefix = `${orgId}:`;
  return classId.startsWith(prefix) ? classId : `${prefix}${classId}`;
}

/** The ClassLink id back from a stored one; strips only this district's prefix, so `schoology:` ids survive. */
export function rawClassId(
  id: string,
  orgId: string | null | undefined
): string {
  if (!qualifies(orgId)) return id;
  const prefix = `${orgId}:`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}
