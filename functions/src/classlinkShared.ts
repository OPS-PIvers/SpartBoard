import * as admin from './firebaseAdmin';
import * as CryptoJS from 'crypto-js';
import OAuth from 'oauth-1.0a';

export const ALLOWED_ORIGINS: (string | RegExp)[] = [
  'https://spartboard.web.app',
  'https://spartboard.firebaseapp.com',
  'https://spartboard-dev.web.app',
  'https://spartboard-dev.firebaseapp.com',
  'https://spartboard-dev-bailey.web.app',
  /^https:\/\/spartboard--[\w-]+\.web\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];

export const ONEROSTER_BASE = '/ims/oneroster/v1p1';
export const CLASSLINK_TIMEOUT_MS = 20000;
export const CLASSLINK_TOTAL_BUDGET_MS = 90000;
export const CLASSLINK_FUNCTION_TIMEOUT_SECONDS = 120;

export interface ClassLinkStudent {
  sourcedId?: string;
  givenName?: string;
  familyName?: string;
  email?: string;
}

export interface ClassLinkClass {
  sourcedId: string;
  title: string;
  classCode?: string;
  subject?: string;
  periods?: string[];
}

export interface ClassLinkUser {
  sourcedId: string;
  email: string;
  givenName: string;
  familyName: string;
}

export const DEFAULT_CLASSLINK_ORG_ID = 'orono';

export function computeStudentUid(
  sourcedId: string,
  hmacSecret: string,
  sourceOrgId: string
): string {
  if (!sourceOrgId || sourceOrgId.includes(':')) {
    throw new Error('computeStudentUid: invalid sourceOrgId');
  }
  const input =
    sourceOrgId === DEFAULT_CLASSLINK_ORG_ID
      ? `sid:${sourcedId}`
      : `org:${sourceOrgId}:sid:${sourcedId}`;
  return CryptoJS.HmacSHA256(input, hmacSecret).toString(CryptoJS.enc.Hex);
}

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

export function isSafeEmailForOneRosterFilter(email: string): boolean {
  return !/['\\]/.test(email);
}

export function normalizeEmailDomain(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 0 || at === email.length - 1) return null;
  return '@' + email.slice(at + 1).toLowerCase();
}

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

export function encodeResponseKeySegment(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return 'default';
  const normalized = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const stripped = normalized.replace(/^_+|_+$/g, '');
  return stripped || 'default';
}

export const PIN_LOGIN_MIN_PIN_LENGTH = 6;

export function isBridgeablePin(pin: string): boolean {
  return pin.replace(/[^a-z0-9]/gi, '').length >= PIN_LOGIN_MIN_PIN_LENGTH;
}

export function quizPinKeySegment(pin: string | undefined): string {
  const seg = encodeResponseKeySegment(pin).replace(/^0+/, '');
  return /^[0-9]?$/.test(seg) ? seg.padStart(2, '0') : seg;
}

export function retiredPinKey(period: string, pin: string): string {
  return `${encodeResponseKeySegment(period)}__${quizPinKeySegment(pin)}`;
}

export function pinIndexKey(period: string, pin: string): string {
  return `${encodeResponseKeySegment(period)}__${encodeResponseKeySegment(pin)}`;
}
