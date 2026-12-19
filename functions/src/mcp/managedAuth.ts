import * as admin from '../firebaseAdmin';
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import type { JWTPayload, JWTVerifyGetKey } from 'jose';
import {
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from '../classlinkShared';
import { publicOrigin, resourceUrl } from './config';
import { checkEligibility } from './eligibility';
import { isStaffMemberData } from '../districtStaff';
import { OAuthError, issueManagedGrant } from './grants';
import type { ManagedTokenResponse } from './grants';
import { sha256, verifyClientId } from './tokens';
import { MANAGED_AUTH_SETTINGS_PATH, isSwitchOn } from './switches';

type Firestore = admin.firestore.Firestore;

export const JWT_BEARER_GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';
export const ID_JAG_TYP = 'oauth-id-jag+jwt';
export const MANAGED_AUTH_FIELD = 'claudeManagedAuth';

const CLOCK_SKEW_S = 60;
const MAX_LIFETIME_S = 300;
const DISCOVERY_CACHE_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3000;
const MAX_DOC_BYTES = 64 * 1024;
const JTI_COLLECTION = 'mcp_oauth_jti';
const ORG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface ManagedUser {
  uid: string;
  emailVerified: boolean;
  student: boolean;
}

export interface ManagedAuthDeps {
  fetchJson: (url: string) => Promise<unknown>;
  keySet: (jwksUri: string) => JWTVerifyGetKey;
  getUserByEmail: (email: string) => Promise<ManagedUser | null>;
  now: () => number;
}

const discoveryCache = new Map<string, { jwksUri: string; at: number }>();
const keySets = new Map<string, JWTVerifyGetKey>();

export function resetManagedAuthCache(): void {
  discoveryCache.clear();
  keySets.clear();
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    redirect: 'error',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_DOC_BYTES) throw new Error('document too large');
  return JSON.parse(text) as unknown;
}

export const defaultDeps: ManagedAuthDeps = {
  fetchJson,
  keySet: (jwksUri) => {
    let set = keySets.get(jwksUri);
    if (!set) {
      set = createRemoteJWKSet(new URL(jwksUri), {
        timeoutDuration: FETCH_TIMEOUT_MS,
      });
      keySets.set(jwksUri, set);
    }
    return set;
  },
  getUserByEmail: async (email) => {
    try {
      const user = await admin.auth().getUserByEmail(email);
      return {
        uid: user.uid,
        emailVerified: user.emailVerified,
        student: user.customClaims?.studentRole === true,
      };
    } catch {
      return null;
    }
  },
  now: () => Date.now(),
};

export const isManagedAuthEnabled = (db: Firestore, now = Date.now()) =>
  isSwitchOn(db, MANAGED_AUTH_SETTINGS_PATH, now);

export function isValidIssuerUrl(raw: string): boolean {
  if (raw.length > 300) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      !url.port &&
      url.hostname.includes('.') &&
      !url.hostname.startsWith('[') &&
      !/^[\d.]+$/.test(url.hostname) &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

interface OrgManagedAuth {
  enabled: boolean;
  issuer: string;
}

function readConfig(raw: unknown): OrgManagedAuth | null {
  if (!raw || typeof raw !== 'object') return null;
  const cfg = raw as Record<string, unknown>;
  if (typeof cfg.issuer !== 'string') return null;
  return { enabled: cfg.enabled === true, issuer: cfg.issuer };
}

const deny = (message: string) => new OAuthError('invalid_grant', message);

export async function resolveOrg(
  db: Firestore,
  iss: string,
  audTenant: unknown
): Promise<string> {
  if (audTenant !== undefined) {
    if (typeof audTenant !== 'string' || !ORG_ID_RE.test(audTenant)) {
      throw deny('Unknown tenant');
    }
    const snap = await db.doc(`organizations/${audTenant}`).get();
    const cfg = snap.exists ? readConfig(snap.get(MANAGED_AUTH_FIELD)) : null;
    if (!cfg?.enabled || cfg.issuer !== iss) {
      throw deny('Issuer is not trusted for this tenant');
    }
    return audTenant;
  }
  const hits = await db
    .collection('organizations')
    .where(`${MANAGED_AUTH_FIELD}.issuer`, '==', iss)
    .get();
  const live = hits.docs.filter(
    (d) => readConfig(d.get(MANAGED_AUTH_FIELD))?.enabled === true
  );
  if (live.length !== 1) throw deny('Issuer is not trusted');
  return live[0].id;
}

async function jwksUriFor(iss: string, deps: ManagedAuthDeps): Promise<string> {
  const now = deps.now();
  const hit = discoveryCache.get(iss);
  if (hit && now - hit.at < DISCOVERY_CACHE_MS) return hit.jwksUri;
  let doc: unknown;
  try {
    doc = await deps.fetchJson(
      `${iss.replace(/\/+$/, '')}/.well-known/openid-configuration`
    );
  } catch {
    throw deny('Issuer discovery failed');
  }
  const d = (doc ?? {}) as Record<string, unknown>;
  if (d.issuer !== iss) throw deny('Issuer discovery mismatch');
  const jwksUri = typeof d.jwks_uri === 'string' ? d.jwks_uri : '';
  if (!isValidIssuerUrl(jwksUri)) throw deny('Issuer has no usable jwks_uri');
  discoveryCache.set(iss, { jwksUri, at: now });
  return jwksUri;
}

async function claimJti(
  db: Firestore,
  iss: string,
  jti: string,
  exp: number
): Promise<void> {
  try {
    await db
      .collection(JTI_COLLECTION)
      .doc(sha256(`${iss}\n${jti}`))
      .create({
        expireAt: admin.firestore.Timestamp.fromMillis(
          (exp + CLOCK_SKEW_S) * 1000
        ),
      });
  } catch {
    throw deny('Assertion was already used');
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export async function exchangeAssertion(
  db: Firestore,
  body: Record<string, unknown>,
  deps: ManagedAuthDeps = defaultDeps
): Promise<ManagedTokenResponse> {
  if (!(await isManagedAuthEnabled(db, deps.now()))) {
    throw new OAuthError('invalid_request', 'jwt-bearer is not enabled');
  }
  const assertion = str(body.assertion);
  const clientId = str(body.client_id);
  if (!assertion || !clientId) {
    throw new OAuthError(
      'invalid_request',
      'assertion and client_id are required'
    );
  }
  const resource = str(body.resource);
  if (resource && resource.replace(/\/+$/, '') !== resourceUrl()) {
    throw new OAuthError('invalid_target', 'Unknown resource');
  }
  let unverified: JWTPayload;
  try {
    unverified = decodeJwt(assertion);
  } catch {
    throw deny('Malformed assertion');
  }
  const iss = str(unverified.iss);
  if (!isValidIssuerUrl(iss)) throw deny('Issuer is not trusted');

  const orgId = await resolveOrg(db, iss, unverified.aud_tenant);

  const jwksUri = await jwksUriFor(iss, deps);
  const nowS = Math.floor(deps.now() / 1000);
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(assertion, deps.keySet(jwksUri), {
      issuer: iss,
      audience: publicOrigin(),
      algorithms: ['ES256', 'RS256'],
      typ: ID_JAG_TYP,
      clockTolerance: CLOCK_SKEW_S,
      requiredClaims: ['sub', 'jti', 'exp', 'iat'],
      currentDate: new Date(deps.now()),
    }));
  } catch {
    throw deny('Assertion did not verify');
  }
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (aud.length !== 1 || aud[0] !== publicOrigin())
    throw deny('Assertion audience is not exact');
  if (typeof payload.iat !== 'number' || payload.iat > nowS + CLOCK_SKEW_S) {
    throw deny('Assertion issued in the future');
  }
  if (
    typeof payload.exp !== 'number' ||
    payload.exp - payload.iat > MAX_LIFETIME_S
  ) {
    throw deny('Assertion lifetime is too long');
  }

  if (payload.client_id !== clientId)
    throw deny('Assertion is for another client');
  const client = await verifyClientId(db, clientId);
  if (!client) throw deny('Unknown client');
  if (!str(payload.sub)) throw deny('Assertion has no subject');

  const email = str(payload.email).toLowerCase();
  const domain = email ? normalizeEmailDomain(email) : '';
  if (!domain || (await resolveOrgIdForDomain(db, domain)) !== orgId) {
    throw deny('Email is not on a verified domain of this organization');
  }
  const user = await deps.getUserByEmail(email);
  if (!user || !user.emailVerified || user.student) {
    throw deny('No SpartBoard teacher account for this email');
  }
  const eligibility = await checkEligibility(db, user.uid, email);
  if (!eligibility.ok || eligibility.orgId !== orgId) {
    throw deny('This account cannot connect Claude yet');
  }
  const member = await db.doc(`organizations/${orgId}/members/${email}`).get();
  if (!isStaffMemberData(member.data())) {
    throw deny('Only staff can sign in to Claude automatically');
  }

  const jti = str(payload.jti);
  if (!jti || jti.length > 256 || typeof payload.exp !== 'number') {
    throw deny('Assertion has no usable jti');
  }
  await claimJti(db, iss, jti, payload.exp);

  return issueManagedGrant(db, {
    uid: user.uid,
    email,
    orgId,
    issuer: iss,
    clientName: client.clientName,
  });
}
