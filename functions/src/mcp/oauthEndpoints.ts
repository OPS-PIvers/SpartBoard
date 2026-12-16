// OAuth 2.1 authorization server for the Claude connector (CC-D1): discovery, DCR, token, revoke.
import { onRequest } from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import type { Request } from 'firebase-functions/v2/https';
import '../functionsInit';
import {
  SCOPE,
  isAllowedRedirectUri,
  publicOrigin,
  resourceUrl,
} from './config';
import { pkceMatches, signClientId, verifyClientId } from './tokens';
import { consumeAuthCode } from './codes';
import { isCimdEnabled } from './cimd';
import {
  JWT_BEARER_GRANT,
  exchangeAssertion,
  isManagedAuthEnabled,
} from './managedAuth';
import {
  OAuthError,
  createGrant,
  refreshGrant,
  revokeByRefreshToken,
} from './grants';
import { safeErr } from '../safeLog';

export function protectedResourceMetadata() {
  return {
    resource: resourceUrl(),
    authorization_servers: [publicOrigin()],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'SpartBoard',
  };
}

export function authorizationServerMetadata(cimd = false, managed = false) {
  const origin = publicOrigin();
  return {
    ...(cimd ? { client_id_metadata_document_supported: true } : {}),
    issuer: origin,
    authorization_endpoint: `${origin}/connect`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: [
      'authorization_code',
      'refresh_token',
      ...(managed ? [JWT_BEARER_GRANT] : []),
    ],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
  };
}

type Response = Parameters<Parameters<typeof onRequest>[0]>[1];

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function sendOAuthError(
  res: Response,
  status: number,
  error: string,
  description: string
): void {
  res.status(status).set('Cache-Control', 'no-store').json({
    error,
    error_description: description,
  });
}

export async function handleRegister(
  db: admin.firestore.Firestore,
  body: Record<string, unknown>
): Promise<{ status: number; json: Record<string, unknown> }> {
  const offered = Array.isArray(body.redirect_uris)
    ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
    : [];
  if (offered.length === 0 || offered.length > 10) {
    return {
      status: 400,
      json: {
        error: 'invalid_redirect_uri',
        error_description: 'redirect_uris is required',
      },
    };
  }
  // Gemini offers several relay URIs; keep the allowed ones, as CIMD does.
  const redirectUris = [...new Set(offered.filter(isAllowedRedirectUri))];
  if (redirectUris.length === 0) {
    return {
      status: 400,
      json: {
        error: 'invalid_redirect_uri',
        error_description:
          'Only Claude and Gemini clients can connect to SpartBoard',
      },
    };
  }
  // Public clients only: a requested secret method is replaced with none (RFC 7591 section 2).
  const clientName = (str(body.client_name) || 'Claude').slice(0, 80);
  const clientId = await signClientId(db, { redirectUris, clientName });
  return {
    status: 201,
    json: {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  };
}

/** Takes client_id from an HTTP Basic header when the body lacks it; any secret is ignored. */
export function withBasicClientId(
  body: Record<string, unknown>,
  header: string | undefined
): Record<string, unknown> {
  if (str(body.client_id) || !header?.startsWith('Basic ')) return body;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const id = decodeURIComponent(decoded.split(':')[0] ?? '');
    return id ? { ...body, client_id: id } : body;
  } catch {
    return body;
  }
}

export async function handleToken(
  db: admin.firestore.Firestore,
  body: Record<string, unknown>
): Promise<{ status: number; json: Record<string, unknown> }> {
  const grantType = str(body.grant_type);
  try {
    if (grantType === 'authorization_code') {
      const code = str(body.code);
      const verifier = str(body.code_verifier);
      const clientId = str(body.client_id);
      const redirectUri = str(body.redirect_uri);
      if (!code || !verifier || !clientId) {
        throw new OAuthError(
          'invalid_request',
          'code, code_verifier and client_id are required'
        );
      }
      // Verify first: a slow or failed CIMD fetch must not burn the code.
      if (!(await verifyClientId(db, clientId))) {
        throw new OAuthError('invalid_grant', 'Unknown client');
      }
      const stored = await consumeAuthCode(db, code);
      if (!stored)
        throw new OAuthError('invalid_grant', 'Unknown or expired code');
      if (stored.clientId !== clientId) {
        throw new OAuthError(
          'invalid_grant',
          'Code was issued to another client'
        );
      }
      if (redirectUri && redirectUri !== stored.redirectUri) {
        throw new OAuthError('invalid_grant', 'redirect_uri mismatch');
      }
      if (!pkceMatches(verifier, stored.codeChallenge)) {
        throw new OAuthError('invalid_grant', 'PKCE verification failed');
      }
      const tokens = await createGrant(db, {
        uid: stored.uid,
        email: stored.email,
        clientName: stored.clientName,
        orgId: stored.orgId,
      });
      return { status: 200, json: { ...tokens } };
    }
    if (grantType === 'refresh_token') {
      const refreshToken = str(body.refresh_token);
      if (!refreshToken) {
        throw new OAuthError('invalid_request', 'refresh_token is required');
      }
      return {
        status: 200,
        json: { ...(await refreshGrant(db, refreshToken)) },
      };
    }
    if (grantType === JWT_BEARER_GRANT) {
      return { status: 200, json: { ...(await exchangeAssertion(db, body)) } };
    }
    return {
      status: 400,
      json: {
        error: 'unsupported_grant_type',
        error_description: 'Use authorization_code or refresh_token',
      },
    };
  } catch (err) {
    if (err instanceof OAuthError) {
      return {
        status: 400,
        json: { error: err.code, error_description: err.message },
      };
    }
    throw err;
  }
}

function applyCors(req: Request, res: Response): boolean {
  res.set('Access-Control-Allow-Origin', '*');
  res.set(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, MCP-Protocol-Version'
  );
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return true;
  }
  return false;
}

export const mcpOAuth = onRequest(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    maxInstances: 5,
    invoker: 'public',
  },
  async (req, res) => {
    if (applyCors(req, res)) return;
    const db = admin.firestore();
    const path = req.path.replace(/\/+$/, '');
    try {
      if (
        req.method === 'GET' &&
        (path === '/.well-known/oauth-protected-resource' ||
          path === '/.well-known/oauth-protected-resource/mcp')
      ) {
        res
          .set('Cache-Control', 'public, max-age=3600')
          .json(protectedResourceMetadata());
        return;
      }
      if (
        req.method === 'GET' &&
        (path === '/.well-known/oauth-authorization-server' ||
          path === '/.well-known/oauth-authorization-server/mcp')
      ) {
        res
          .set('Cache-Control', 'public, max-age=300')
          .json(
            authorizationServerMetadata(
              await isCimdEnabled(db),
              await isManagedAuthEnabled(db)
            )
          );
        return;
      }
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'method_not_allowed' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (path === '/oauth/register') {
        const out = await handleRegister(db, body);
        res.status(out.status).set('Cache-Control', 'no-store').json(out.json);
        return;
      }
      if (path === '/oauth/token') {
        const out = await handleToken(
          db,
          withBasicClientId(body, req.get('authorization'))
        );
        res.status(out.status).set('Cache-Control', 'no-store').json(out.json);
        return;
      }
      if (path === '/oauth/revoke') {
        await revokeByRefreshToken(db, str(body.token));
        res.status(200).set('Cache-Control', 'no-store').json({});
        return;
      }
      res.status(404).json({ error: 'not_found' });
    } catch (err) {
      console.error('[mcpOAuth] failed', { path, err: safeErr(err) });
      sendOAuthError(res, 500, 'server_error', 'Something went wrong');
    }
  }
);
