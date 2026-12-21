import { DEFAULT_CLASSLINK_ORG_ID as OPERATOR_ORG_ID } from './classlinkShared';
import { qualifyClassId, rawClassId } from './districtClassId';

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
  const claimed = [...raws];
  for (const raw of raws) {
    const qualified = qualifyClassId(orgId, raw);
    if (qualified === raw) continue;
    const next = [...claimed, qualified];
    if (
      claimBytes({ ...otherClaims, classIds: next }) > STUDENT_CLAIMS_MAX_BYTES
    )
      continue;
    claimed.push(qualified);
  }
  return claimed;
}
