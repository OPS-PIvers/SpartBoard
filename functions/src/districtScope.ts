import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  CallableRequest,
  CallableResponse,
} from 'firebase-functions/v2/https';
import type * as admin from './firebaseAdmin';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';
import {
  OPERATOR_ORG_ID,
  packageFromOrgDoc,
  type DistrictPackage,
} from './districtPackages';
import { INTERNAL_TIER_DOMAINS } from './userTierServer';

type Firestore = admin.firestore.Firestore;

/** Who a call is for; `orgId` is the signed-in token's own claim, never client data. */
export interface DistrictCaller {
  email?: string | null;
  orgId?: string | null;
  /** For background work with no request: the account's email and orgId claim are read from Auth. */
  uid?: string | null;
}

const CACHE_MS = 60_000;
const domainCache = new Map<string, { orgId: string | null; at: number }>();
const packageCache = new Map<string, { pkg: DistrictPackage; at: number }>();
const uidCache = new Map<string, { caller: DistrictCaller; at: number }>();

/** Test hook: forget cached lookups. */
export function clearDistrictScopeCache(): void {
  domainCache.clear();
  packageCache.clear();
  uidCache.clear();
}

/** A request's caller from its verified token: email plus the server-set orgId claim. */
export function districtCallerOf(
  auth: { token: Record<string, unknown> } | null | undefined
): DistrictCaller {
  if (!auth) return {};
  const { email, orgId } = auth.token;
  return {
    email: typeof email === 'string' && email ? email.toLowerCase() : null,
    orgId: typeof orgId === 'string' && orgId ? orgId : null,
  };
}

const isOperatorEmail = (email: string | null | undefined): boolean => {
  const domain = email?.toLowerCase().split('@')[1] ?? '';
  return !!domain && INTERNAL_TIER_DOMAINS.includes(domain);
};

/** The caller's district: the operator's own domain first (no reads), then the orgId claim, then a verified-domain lookup. */
export async function resolveCallerOrgId(
  db: Firestore,
  given: DistrictCaller
): Promise<string | null> {
  const caller =
    !given.email && !given.orgId && given.uid
      ? await callerFromUid(given.uid)
      : given;
  if (isOperatorEmail(caller.email)) return OPERATOR_ORG_ID;
  if (caller.orgId) return caller.orgId;
  const domain = caller.email ? normalizeEmailDomain(caller.email) : null;
  if (!domain) return null;
  const now = Date.now();
  const cached = domainCache.get(domain);
  if (cached && now - cached.at < CACHE_MS) return cached.orgId;
  const orgId = await resolveOrgIdForDomain(db, domain).catch(() => null);
  domainCache.set(domain, { orgId, at: now });
  return orgId;
}

async function callerFromUid(uid: string): Promise<DistrictCaller> {
  const now = Date.now();
  const cached = uidCache.get(uid);
  if (cached && now - cached.at < CACHE_MS) return cached.caller;
  const { auth } = await import('./firebaseAdmin');
  const user = await auth()
    .getUser(uid)
    .catch(() => null);
  const claim: unknown = user?.customClaims?.orgId;
  const caller: DistrictCaller = {
    email: user?.emailVerified && user.email ? user.email.toLowerCase() : null,
    orgId: typeof claim === 'string' && claim ? claim : null,
  };
  uidCache.set(uid, { caller, at: now });
  return caller;
}

/** The package that limits this caller, or null when nothing does (the operator district, or no district at all). */
export async function resolveCallerPackage(
  db: Firestore,
  caller: DistrictCaller
): Promise<DistrictPackage | null> {
  const orgId = await resolveCallerOrgId(db, caller);
  if (!orgId || orgId === OPERATOR_ORG_ID) return null;
  const now = Date.now();
  const cached = packageCache.get(orgId);
  if (cached && now - cached.at < CACHE_MS) return cached.pkg;
  // An unreadable org doc falls back to the smallest package, never to unrestricted.
  const snap = await db
    .doc(`organizations/${orgId}`)
    .get()
    .catch(() => null);
  const pkg = packageFromOrgDoc(snap?.exists ? snap.data() : null);
  packageCache.set(orgId, { pkg, at: now });
  return pkg;
}

const callerStore = new AsyncLocalStorage<DistrictCaller>();

/** Runs `fn` with `caller` as the district that pays for any AI call inside it. */
export function runAsDistrictCaller<T>(caller: DistrictCaller, fn: () => T): T {
  return callerStore.run(caller, fn);
}

/** The caller set by `runAsDistrictCaller` or `withDistrictCaller`, if any. */
export function currentDistrictCaller(): DistrictCaller | undefined {
  return callerStore.getStore();
}

/** Wraps a callable handler so AI calls inside it are gated and booked to the signed-in caller's district. */
export function withDistrictCaller<T, R, S = unknown>(
  handler: (request: CallableRequest<T>, response?: CallableResponse<S>) => R
): (request: CallableRequest<T>, response?: CallableResponse<S>) => R {
  return (request, response) =>
    runAsDistrictCaller(districtCallerOf(request.auth), () =>
      handler(request, response)
    );
}
