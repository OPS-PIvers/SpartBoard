// Mirror of utils/districtClassId.ts; tests/utils/districtClassIdParity.test.ts keeps them equal.
import { DEFAULT_CLASSLINK_ORG_ID as OPERATOR_ORG_ID } from './classlinkShared';

// LMS ids already carry their source and are globally unique; never qualify them.
const SOURCE_PREFIXES = ['schoology:', 'classroom:'];

/** True when ids from this district need its prefix: any org but Orono, with no ':' to keep ids unambiguous. */
function qualifies(orgId: string | null | undefined): orgId is string {
  if (!orgId || orgId === OPERATOR_ORG_ID) return false;
  if (orgId.includes(':')) {
    throw new Error('districtClassId: invalid orgId');
  }
  return true;
}

function isSourcePrefixed(id: string): boolean {
  return SOURCE_PREFIXES.some((p) => id.startsWith(p));
}

/** Adds `{orgId}:` once outside Orono; a null or empty orgId returns the raw id, so non-Orono callers must fail closed rather than pass null. */
export function qualifyClassId(
  orgId: string | null | undefined,
  classId: string
): string {
  if (!qualifies(orgId) || isSourcePrefixed(classId)) return classId;
  const prefix = `${orgId}:`;
  return classId.startsWith(prefix) ? classId : `${prefix}${classId}`;
}

/** Strips the issuing district's `{orgId}:`; a null or empty orgId returns the id as is, so non-Orono callers must fail closed rather than pass null. */
export function rawClassId(
  id: string,
  orgId: string | null | undefined
): string {
  if (!qualifies(orgId)) return id;
  const prefix = `${orgId}:`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}
