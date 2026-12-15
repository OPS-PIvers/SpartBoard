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
  /** Only a verified email; an unverified one is dropped and marks the caller `unverified`. */
  email?: string | null;
  unverified?: boolean;
  orgId?: string | null;
  /** For background work with no request: the account's email and orgId claim are read from Auth. */
  uid?: string | null;
}

const CACHE_MS = 60_000;
const CACHE_MAX = 2000;
/** A district lookup that errored; the caller stays ungated, as featureGrant always has, and usage books to unattributed. */
export const LOOKUP_FAILED = '_lookup_failed';
const SMALLEST: DistrictPackage = { plan: 'basic', aiAddOn: false };

function remember<V>(cache: Map<string, V>, key: string, value: V): void {
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, value);
}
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
  auth: { uid?: string; token: Record<string, unknown> } | null | undefined
): DistrictCaller {
  if (!auth) return {};
  const { email, orgId, email_verified: verified } = auth.token;
  const hasEmail = typeof email === 'string' && !!email;
  return {
    email: hasEmail && verified === true ? email.toLowerCase() : null,
    orgId: typeof orgId === 'string' && orgId ? orgId : null,
    // Anonymous and student tokens never carry a staff district, so they skip the account lookup.
    ...(auth.uid && !noAccountLookup(auth.token) ? { uid: auth.uid } : {}),
    ...(hasEmail && verified !== true ? { unverified: true } : {}),
  };
}

function noAccountLookup(token: Record<string, unknown>): boolean {
  const firebase = token.firebase as { sign_in_provider?: unknown } | undefined;
  return (
    token.studentRole === true || firebase?.sign_in_provider === 'anonymous'
  );
}

/** The caller for a server check about one teacher: their email plus uid, so the account's orgId claim decides the district. */
export function teacherCaller(
  email: string | null | undefined,
  uid: string | null | undefined
): DistrictCaller {
  return { email: email ? email.toLowerCase() : null, uid: uid || null };
}

const isOperatorEmail = (email: string | null | undefined): boolean => {
  const domain = email?.toLowerCase().split('@')[1] ?? '';
  return !!domain && INTERNAL_TIER_DOMAINS.includes(domain);
};

/** The caller's district: the operator's own domain first (no reads), then the orgId claim (token, then account), then a verified-domain lookup. */
export async function resolveCallerOrgId(
  db: Firestore,
  given: DistrictCaller,
  /** strict: a failed Auth account lookup returns LOOKUP_FAILED instead of carrying on without the claim. */
  opts: { strict?: boolean } = {}
): Promise<string | null> {
  const fromUid = async (uid: string) => {
    const found = await callerFromUid(uid);
    return found ?? (opts.strict ? null : {});
  };
  const caller =
    !given.email && !given.orgId && given.uid
      ? await fromUid(given.uid)
      : given;
  if (!caller) return LOOKUP_FAILED;
  if (isOperatorEmail(caller.email)) return OPERATOR_ORG_ID;
  if (caller.orgId) return caller.orgId;
  // A token minted before the claim existed: the account may carry it already.
  if (caller === given && given.uid) {
    const account = await fromUid(given.uid);
    if (!account) return LOOKUP_FAILED;
    if (account.orgId) return account.orgId;
  }
  const domain = caller.email ? normalizeEmailDomain(caller.email) : null;
  if (!domain) return null;
  const now = Date.now();
  const cached = domainCache.get(domain);
  if (cached && now - cached.at < CACHE_MS) return cached.orgId;
  let orgId: string | null;
  try {
    orgId = await resolveOrgIdForDomain(db, domain);
  } catch {
    // Not cached: the next call tries again.
    return LOOKUP_FAILED;
  }
  remember(domainCache, domain, { orgId, at: now });
  return orgId;
}

async function callerFromUid(uid: string): Promise<DistrictCaller | null> {
  const now = Date.now();
  const cached = uidCache.get(uid);
  if (cached && now - cached.at < CACHE_MS) return cached.caller;
  const user = await import('./firebaseAdmin')
    .then((m) => m.auth().getUser(uid))
    .catch(() => null);
  // A failed lookup isn't cached; non-strict callers stay ungated so an Auth hiccup never blocks Orono.
  if (!user) return null;
  const claim: unknown = user.customClaims?.orgId;
  const caller: DistrictCaller = {
    email: user.emailVerified && user.email ? user.email.toLowerCase() : null,
    orgId: typeof claim === 'string' && claim ? claim : null,
  };
  remember(uidCache, uid, { caller, at: now });
  return caller;
}

/** The package that limits this caller, or null when nothing does (the operator district, or no district at all). */
export async function resolveCallerPackage(
  db: Firestore,
  caller: DistrictCaller
): Promise<DistrictPackage | null> {
  // An email the token doesn't vouch for, with no server-set district, never gets past the smallest package.
  if (caller.unverified && !caller.orgId) return SMALLEST;
  const orgId = await resolveCallerOrgId(db, caller);
  // A transient lookup error never blocks a caller (Orono members on outside addresses go through this lookup).
  if (orgId === LOOKUP_FAILED) return null;
  if (!orgId || orgId === OPERATOR_ORG_ID) return null;
  const now = Date.now();
  const cached = packageCache.get(orgId);
  if (cached && now - cached.at < CACHE_MS) return cached.pkg;
  // An unreadable org doc falls back to the smallest package, never to unrestricted, and isn't cached so the next call retries.
  const snap = await db
    .doc(`organizations/${orgId}`)
    .get()
    .catch(() => null);
  if (!snap) return SMALLEST;
  const pkg = packageFromOrgDoc(snap.exists ? snap.data() : null);
  remember(packageCache, orgId, { pkg, at: now });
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
