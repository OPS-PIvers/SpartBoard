/**
 * classlinkShared — single source of truth for the ClassLink / OneRoster + CORS
 * primitives that `index.ts` and `classroomAddonAuth.ts` both depend on.
 *
 * These were previously copy-pasted into each file with "keep in sync" / "MUST
 * match index.ts" comments. The riskiest of them is `computeStudentUid`: it is
 * the HMAC pseudonym CONTRACT. A Classroom add-on student and that same student's
 * ClassLink SSO login must mint the IDENTICAL Firebase uid, or the monitor's name
 * resolution and grade passback silently target the wrong (or no) student — with
 * NO compile error to catch the drift. Centralizing the formula here makes that
 * contract un-driftable.
 *
 * No Firebase Admin app is initialized in this module (only `index.ts` calls
 * `admin.initializeApp()`); `resolveOrgIdForDomain` receives the Firestore handle
 * from its caller so this stays a pure, import-anywhere helper module.
 */
import * as admin from './firebaseAdmin';
import * as CryptoJS from 'crypto-js';
import OAuth from 'oauth-1.0a';

/**
 * CORS allowlist + per-callable `cors` config shared by every onCall in both
 * files. Production host, Firebase default host, the dev-channel preview pattern,
 * and localhost. (Previously duplicated as `ALLOWED_ORIGINS` in each file with a
 * "Keep in sync" comment.)
 */
export const ALLOWED_ORIGINS: (string | RegExp)[] = [
  'https://spartboard.web.app',
  'https://spartboard.firebaseapp.com',
  'https://spartboard-dev.web.app',
  'https://spartboard-dev.firebaseapp.com',
  'https://spartboard-dev-bailey.web.app',
  /^https:\/\/spartboard--[\w-]+\.web\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];

/** OneRoster v1.1 API base path segment (appended to a tenant URL). */
export const ONEROSTER_BASE = '/ims/oneroster/v1p1';
/** How long any ClassLink request may take before it counts as unavailable. */
export const CLASSLINK_TIMEOUT_MS = 20000;
/** Whole-read budget for a multi-call ClassLink read, checked before every request. */
export const CLASSLINK_TOTAL_BUDGET_MS = 90000;
/** Function timeout for a ClassLink read: the whole-read budget plus one request timeout. */
export const CLASSLINK_FUNCTION_TIMEOUT_SECONDS = 120;

/**
 * OneRoster student shape (subset). Fields are optional because a OneRoster
 * `users`/`students` payload can omit any of them — every consumer guards
 * (`if (!s.sourcedId) continue`, `s.email ?? ''`) before use.
 */
export interface ClassLinkStudent {
  sourcedId?: string;
  givenName?: string;
  familyName?: string;
  email?: string;
}

/**
 * OneRoster class shape (subset). Mirrors the canonical `ClassLinkClass` in the
 * repo-root `types.ts` (which adds an optional `subject?`). Kept as a
 * functions-local single source rather than imported from root: pulling the
 * root `.ts` into the `functions/` compilation makes `tsc` emit a stray root
 * `types.js`, which would shadow `types.ts` under Vite's `.js`-before-`.ts`
 * resolution. If a field is added to the root type and functions needs it,
 * mirror it here.
 */
export interface ClassLinkClass {
  sourcedId: string;
  title: string;
  classCode?: string;
  subject?: string;
  periods?: string[];
}

/**
 * OneRoster teacher/user shape (subset) used when looking a caller up in
 * ClassLink by email. Single source of truth for both `index.ts` (which used
 * to declare its own copy) and the `OneRosterUserWithRole` extension. Unlike
 * `ClassLinkStudent` these fields are required because the consuming code only
 * ever reads them off the first matched `users[0]` after a successful filter
 * lookup, where OneRoster always returns the core identity fields.
 *
 * NOTE: deliberately NOT imported from the repo-root `types.ts` — root does
 * not define a `ClassLinkUser`, and this OneRoster-API shape is a
 * functions-only concern, so `classlinkShared.ts` (the existing ClassLink
 * single-source module) is its correct home.
 */
export interface ClassLinkUser {
  sourcedId: string;
  email: string;
  givenName: string;
  familyName: string;
}

/** The district whose ClassLink the CLASSLINK_* secrets read; its uids keep the original formula. */
export const DEFAULT_CLASSLINK_ORG_ID = 'orono';

/**
 * Stable per-student pseudonym, hex HMAC-SHA256. THE pseudonym contract — see the module header.
 * `sourceOrgId` is the district whose ClassLink returned the sourcedId; Orono's input stays `sid:{sourcedId}`.
 */
export function computeStudentUid(
  sourcedId: string,
  hmacSecret: string,
  sourceOrgId: string
): string {
  // A ':' in the org id could make two (org, sourcedId) pairs hash the same input.
  if (!sourceOrgId || sourceOrgId.includes(':')) {
    throw new Error('computeStudentUid: invalid sourceOrgId');
  }
  const input =
    sourceOrgId === DEFAULT_CLASSLINK_ORG_ID
      ? `sid:${sourcedId}`
      : `org:${sourceOrgId}:sid:${sourcedId}`;
  return CryptoJS.HmacSHA256(input, hmacSecret).toString(CryptoJS.enc.Hex);
}

/** Mock-class student uid, keyed by lowercased email (unique across districts), as studentLoginV1 mints it. */
export function computeTestStudentUid(
  emailLower: string,
  hmacSecret: string
): string {
  return computeStudentUid(
    `test:${emailLower}`,
    hmacSecret,
    DEFAULT_CLASSLINK_ORG_ID
  );
}

/**
 * Rejects emails that would break (or be injected into) an unquoted
 * OneRoster `filter=email='...'` string. Real Google-verified school emails
 * never contain `'` or `\`, so callers short-circuit to the standard
 * "not in roster" path rather than disclosing the guard's existence.
 *
 * Shared by `getClassLinkRosterV1` (classlinkRoster.ts) and the student
 * identity callables (studentIdentity.ts) — kept here, the ClassLink
 * single-source module, so the two never drift.
 */
export function isSafeEmailForOneRosterFilter(email: string): boolean {
  return !/['\\]/.test(email);
}

/**
 * Normalize an email to its `@domain` form (lowercased, leading '@'), or null
 * when the address is malformed. Matches the domain-doc storage format.
 */
export function normalizeEmailDomain(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 0 || at === email.length - 1) return null;
  return '@' + email.slice(at + 1).toLowerCase();
}

/**
 * Look up the organization that owns an email domain. Matches the
 * `/organizations/{orgId}/domains/{doc}` subcollection, requiring
 * `status === 'verified'`. Domain values are stored with a leading '@'. Returns
 * null when no verified match exists.
 */
export async function resolveOrgIdForDomain(
  db: admin.firestore.Firestore,
  domainWithAt: string
): Promise<string | null> {
  const snap = await db
    .collectionGroup('domains')
    .where('domain', '==', domainWithAt)
    .where('status', '==', 'verified')
    .get();
  const hit = snap.docs.find((d) => {
    const seg = d.ref.path.split('/');
    return seg.length === 4 && seg[0] === 'organizations';
  });
  return hit?.ref.parent.parent?.id ?? null;
}

/** Generate OAuth 1.0 (HMAC-SHA1) headers for a ClassLink OneRoster request. */
export function getOAuthHeaders(
  baseUrl: string,
  params: Record<string, string>,
  method: string,
  clientId: string,
  clientSecret: string
): Record<string, string> {
  const oauth = new OAuth({
    consumer: { key: clientId, secret: clientSecret },
    signature_method: 'HMAC-SHA1',
    hash_function(base_string: string, key: string) {
      return CryptoJS.HmacSHA1(base_string, key).toString(CryptoJS.enc.Base64);
    },
  });
  return oauth.toHeader(
    oauth.authorize({ url: baseUrl, method, data: params })
  ) as unknown as Record<string, string>;
}

/**
 * Mirror of `encodeResponseKeySegment` in `useQuizSession.ts`. Duplicated
 * server-side rather than imported because the functions package has its own
 * tsconfig + emit and the client hook lives outside it. The client + server
 * encoders MUST stay in lockstep — a divergence would produce mismatched
 * `indexKey`s and silently break the PIN→SSO lookup.
 */
export function encodeResponseKeySegment(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return 'default';
  const normalized = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const stripped = normalized.replace(/^_+|_+$/g, '');
  return stripped || 'default';
}

// Shorter PINs (the old sequential 01, 02, … defaults) are guessable without a miss, so they never bridge.
export const PIN_LOGIN_MIN_PIN_LENGTH = 6;

/** True when a PIN has enough characters to prove a student's identity in `pinLoginV1`. */
export function isBridgeablePin(pin: string): boolean {
  return pin.replace(/[^a-z0-9]/gi, '').length >= PIN_LOGIN_MIN_PIN_LENGTH;
}

/** Quiz response-key PIN segment: leading zeros stripped, one digit padded to two (mirrors `quizPinKeySegment`). */
export function quizPinKeySegment(pin: string | undefined): string {
  const seg = encodeResponseKeySegment(pin).replace(/^0+/, '');
  return /^[0-9]?$/.test(seg) ? seg.padStart(2, '0') : seg;
}

/** Doc id under `users/{teacher}/retired_pins`; firestore.rules builds the same id to refuse a retired PIN. */
export function retiredPinKey(period: string, pin: string): string {
  return `${encodeResponseKeySegment(period)}__${quizPinKeySegment(pin)}`;
}

/** Doc id of a roster's `pin_index` entry for one (period, pin) pair. */
export function pinIndexKey(period: string, pin: string): string {
  return `${encodeResponseKeySegment(period)}__${encodeResponseKeySegment(pin)}`;
}
