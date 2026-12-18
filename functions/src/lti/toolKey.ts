import { importPKCS8, SignJWT } from 'jose';
import { randomBytes } from 'node:crypto';
import { TOOL_SIGNING_KID } from './toolJwks';

let cached: {
  pem: string;
  key: Awaited<ReturnType<typeof importPKCS8>>;
} | null = null;

async function signingKey(pem: string) {
  if (cached && cached.pem === pem) return cached.key;
  const key = await importPKCS8(pem, 'RS256');
  cached = { pem, key };
  return key;
}

export interface SignToolJwtOptions {
  issuer: string;
  audience: string | string[];
  subject?: string;
  expiresInSec?: number;
  claims?: Record<string, unknown>;
}

export async function signToolJwt(
  privatePem: string,
  opts: SignToolJwtOptions
): Promise<string> {
  const key = await signingKey(privatePem);
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...(opts.claims ?? {}) })
    .setProtectedHeader({ alg: 'RS256', kid: TOOL_SIGNING_KID, typ: 'JWT' })
    .setIssuedAt(now)
    .setIssuer(opts.issuer)
    .setSubject(opts.subject ?? opts.issuer)
    .setAudience(opts.audience)
    .setExpirationTime(now + (opts.expiresInSec ?? 300))
    .setJti(randomBytes(16).toString('hex'))
    .sign(key);
}
