import { auth } from '@/config/firebase';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import { qualifyClassId } from '@/functions/src/shared/districtClassId';
import { isDistrictStaffEmail } from '@/utils/staffAudience';
import { CLASS_NOT_TAUGHT_MESSAGE } from '@/utils/verifiedClassesRefresh';

export interface SessionClassFields {
  classIds?: unknown;
  classId?: unknown;
  classPeriodByClassId?: unknown;
  dueAtByClassId?: unknown;
  periodAccess?: unknown;
  periodAccessRows?: unknown;
  memberClassIds?: unknown;
}

const KEYED_FIELDS = [
  'classPeriodByClassId',
  'dueAtByClassId',
  'periodAccess',
  'periodAccessRows',
] as const;
const PROBE_ORG = 'probe';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' &&
  v !== null &&
  Object.getPrototypeOf(v) === Object.prototype;

const qualifyList = (orgId: string, ids: readonly unknown[]): unknown[] => [
  ...new Set(
    ids.map((id) =>
      typeof id === 'string' && id !== '' ? qualifyClassId(orgId, id) : id
    )
  ),
];

const qualifyKeys = (
  orgId: string,
  byClassId: Record<string, unknown>,
  storedKeys: ReadonlySet<string>
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(byClassId).map(([key, value]) => [
      storedKeys.has(key) ? key : qualifyClassId(orgId, key),
      value,
    ])
  );

export function qualifySessionClasses<T extends object>(
  fields: T,
  orgId: string,
  storedPeriodAccess?: unknown
): T {
  if (orgId === '') throw new Error(CLASS_NOT_TAUGHT_MESSAGE);
  if (orgId === OPERATOR_ORG_ID) return fields;
  const source = fields as SessionClassFields;
  const out: Record<string, unknown> = {};
  if (Array.isArray(source.classIds))
    out.classIds = qualifyList(orgId, source.classIds);
  if (typeof source.classId === 'string' && source.classId !== '')
    out.classId = qualifyClassId(orgId, source.classId);
  const storedKeys = new Set(
    isRecord(storedPeriodAccess) ? Object.keys(storedPeriodAccess) : []
  );
  for (const field of KEYED_FIELDS) {
    const byClassId = source[field];
    if (isRecord(byClassId))
      out[field] = qualifyKeys(
        orgId,
        byClassId,
        field === 'periodAccessRows' ? storedKeys : new Set()
      );
  }
  if (isRecord(source.memberClassIds))
    out.memberClassIds = Object.fromEntries(
      Object.entries(source.memberClassIds).map(([uid, ids]) => [
        uid,
        Array.isArray(ids) ? qualifyList(orgId, ids) : ids,
      ])
    );
  return { ...fields, ...out };
}

export function carriesClassIds(fields: SessionClassFields): boolean {
  const ids: unknown[] = [
    fields.classId,
    ...(Array.isArray(fields.classIds) ? (fields.classIds as unknown[]) : []),
    ...KEYED_FIELDS.flatMap((field) => {
      const byClassId = fields[field];
      return isRecord(byClassId) ? Object.keys(byClassId) : [];
    }),
    ...(isRecord(fields.memberClassIds)
      ? Object.values(fields.memberClassIds).flat()
      : []),
  ];
  return ids.some(
    (id) =>
      typeof id === 'string' &&
      id !== '' &&
      qualifyClassId(PROBE_ORG, id) !== id
  );
}

const signedInUser = () => {
  try {
    const user = auth.currentUser;
    return typeof user?.getIdTokenResult === 'function' ? user : null;
  } catch {
    return null;
  }
};

export async function classIssuerOrg(): Promise<string> {
  const user = signedInUser();
  if (!user || isDistrictStaffEmail(user.email)) return OPERATOR_ORG_ID;
  for (const refresh of [false, true]) {
    const { claims } = await user.getIdTokenResult(refresh);
    if (typeof claims.orgId === 'string' && claims.orgId !== '')
      return claims.orgId;
  }
  throw new Error(CLASS_NOT_TAUGHT_MESSAGE);
}

export async function withIssuedClassIds<T extends object>(
  fields: T
): Promise<T> {
  return carriesClassIds(fields)
    ? qualifySessionClasses(fields, await classIssuerOrg())
    : fields;
}
