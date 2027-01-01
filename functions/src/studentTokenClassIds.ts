import { DEFAULT_CLASSLINK_ORG_ID as OPERATOR_ORG_ID } from './classlinkShared';
import { qualifyClassId, rawClassId } from './shared/districtClassId';

export const STUDENT_CLAIMS_MAX_BYTES = 1000;

export function issuesQualifiedIds(
  orgId: string | null | undefined
): orgId is string {
  return !!orgId && orgId !== OPERATOR_ORG_ID;
}

export function rawTokenClassIds(
  orgId: string | null | undefined,
  ids: readonly string[]
): string[] {
  if (!issuesQualifiedIds(orgId)) return [...ids];
  return [...new Set(ids.map((id) => rawClassId(id, orgId)))];
}

const claimBytes = (claims: Record<string, unknown>): number =>
  Buffer.byteLength(JSON.stringify(claims), 'utf8');

export function expandTokenClassIds(
  orgId: string | null | undefined,
  ids: readonly string[],
  otherClaims: Record<string, unknown>
): string[] {
  if (!issuesQualifiedIds(orgId)) return [...ids];
  const raws = rawTokenClassIds(orgId, ids);
  const issued = raws.map((raw) => qualifyClassId(orgId, raw));
  const kept = new Set<string>();
  for (const id of [...issued, ...raws]) {
    const classIds = [...new Set([...kept, id])];
    if (claimBytes({ ...otherClaims, classIds }) <= STUDENT_CLAIMS_MAX_BYTES)
      kept.add(id);
  }
  if (issued.some((id) => !kept.has(id)))
    console.warn('[studentTokenClassIds] a class id did not fit the claims');
  return [...new Set([...raws, ...issued])].filter((id) => kept.has(id));
}
