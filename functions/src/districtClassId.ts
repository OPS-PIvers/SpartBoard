import { DEFAULT_CLASSLINK_ORG_ID as OPERATOR_ORG_ID } from './classlinkShared';

const SOURCE_PREFIXES = ['schoology:', 'classroom:', 'local:', 'roster:'];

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

export function qualifyClassId(
  orgId: string | null | undefined,
  classId: string
): string {
  if (!qualifies(orgId) || isSourcePrefixed(classId)) return classId;
  const prefix = `${orgId}:`;
  return classId.startsWith(prefix) ? classId : `${prefix}${classId}`;
}

export function rawClassId(
  id: string,
  orgId: string | null | undefined
): string {
  if (!qualifies(orgId)) return id;
  const prefix = `${orgId}:`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}
