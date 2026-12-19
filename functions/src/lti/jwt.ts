import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import {
  LTI,
  SCHOOLOGY_ISSUER,
  SCHOOLOGY_JWKS_URI,
  MESSAGE_TYPE_RESOURCE_LINK,
  MESSAGE_TYPE_DEEP_LINKING,
} from './config';

export type LtiRole = 'student' | 'teacher' | 'unknown';

export interface AgsEndpoint {
  scope: string[];
  lineitems?: string;
  lineitem?: string;
}
export interface NrpsEndpoint {
  contextMembershipsUrl?: string;
}

export interface LtiLaunchClaims {
  payload: JWTPayload;
  sub: string;
  messageType: string;
  isResourceLink: boolean;
  isDeepLinking: boolean;
  deploymentId: string;
  roles: string[];
  role: LtiRole;
  contextId: string | null;
  contextTitle: string | null;
  resourceLinkId: string | null;
  nonce: string;
  targetLinkUri: string | null;
  ags: AgsEndpoint | null;
  nrps: NrpsEndpoint | null;
  deepLinking: Record<string, unknown> | null;
  custom: Record<string, unknown> | null;
  email: string | null;
  name: string | null;
}

type KeyInput = CryptoKey | Uint8Array | JWTVerifyGetKey;

let cachedRemoteJwks: JWTVerifyGetKey | null = null;
function remoteJwks(): JWTVerifyGetKey {
  if (!cachedRemoteJwks) {
    cachedRemoteJwks = createRemoteJWKSet(new URL(SCHOOLOGY_JWKS_URI));
  }
  return cachedRemoteJwks;
}

export interface VerifyLaunchOpts {
  clientId: string;
  expectedDeploymentId?: string;
  issuer?: string;
  keyInput?: KeyInput;
  clockToleranceSec?: number;
}

const asString = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 ? v : null;

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

export function deriveRole(roles: string[]): LtiRole {
  const hay = roles.join(' ');
  if (
    /#Instructor\b|\/Instructor\b|\bInstructor\b|TeachingAssistant/.test(hay)
  ) {
    return 'teacher';
  }
  if (/#Learner\b|\/Learner\b|\bLearner\b|\bStudent\b/.test(hay)) {
    return 'student';
  }
  return 'unknown';
}

export async function verifyLaunchJwt(
  idToken: string,
  opts: VerifyLaunchOpts
): Promise<LtiLaunchClaims> {
  const issuer = opts.issuer ?? SCHOOLOGY_ISSUER;
  const keyInput = opts.keyInput ?? remoteJwks();

  const verifyOptions = {
    issuer,
    audience: opts.clientId,
    clockTolerance: opts.clockToleranceSec ?? 60,
    algorithms: ['RS256'],
  };
  const { payload } =
    typeof keyInput === 'function'
      ? await jwtVerify(idToken, keyInput, verifyOptions)
      : await jwtVerify(idToken, keyInput, verifyOptions);

  const version = asString(payload[LTI.VERSION]);
  if (version && version !== '1.3.0') {
    throw new Error(`Unsupported LTI version: ${version}`);
  }

  const messageType = asString(payload[LTI.MESSAGE_TYPE]) ?? '';
  const isResourceLink = messageType === MESSAGE_TYPE_RESOURCE_LINK;
  const isDeepLinking = messageType === MESSAGE_TYPE_DEEP_LINKING;
  if (!isResourceLink && !isDeepLinking) {
    throw new Error(`Unsupported LTI message_type: ${messageType || '(none)'}`);
  }

  const deploymentId = asString(payload[LTI.DEPLOYMENT_ID]) ?? '';
  if (!deploymentId) throw new Error('Missing deployment_id claim');
  if (opts.expectedDeploymentId && deploymentId !== opts.expectedDeploymentId) {
    throw new Error('deployment_id mismatch');
  }

  const nonce = asString(payload.nonce);
  if (!nonce) throw new Error('Missing nonce claim');

  const sub = asString(payload.sub);
  if (!sub) throw new Error('Missing sub claim');

  const rolesRaw = payload[LTI.ROLES];
  const roles = Array.isArray(rolesRaw)
    ? rolesRaw.filter((r): r is string => typeof r === 'string')
    : [];

  const context = asRecord(payload[LTI.CONTEXT]);
  const resourceLink = asRecord(payload[LTI.RESOURCE_LINK]);
  const agsRaw = asRecord(payload[LTI.AGS_ENDPOINT]);
  const nrpsRaw = asRecord(payload[LTI.NRPS]);
  const dlRaw = asRecord(payload[LTI.DL_SETTINGS]);
  const customRaw = asRecord(payload[LTI.CUSTOM]);

  let ags: AgsEndpoint | null = null;
  if (agsRaw) {
    ags = {
      scope: Array.isArray(agsRaw.scope)
        ? agsRaw.scope.filter((s): s is string => typeof s === 'string')
        : [],
    };
    const lineitems = asString(agsRaw.lineitems);
    if (lineitems) ags.lineitems = lineitems;
    const lineitem = asString(agsRaw.lineitem);
    if (lineitem) ags.lineitem = lineitem;
  }

  let nrps: NrpsEndpoint | null = null;
  if (nrpsRaw) {
    nrps = {};
    const url = asString(nrpsRaw.context_memberships_url);
    if (url) nrps.contextMembershipsUrl = url;
  }

  return {
    payload,
    sub,
    messageType,
    isResourceLink,
    isDeepLinking,
    deploymentId,
    roles,
    role: deriveRole(roles),
    contextId: context ? asString(context.id) : null,
    contextTitle: context ? asString(context.title) : null,
    resourceLinkId: resourceLink ? asString(resourceLink.id) : null,
    nonce,
    targetLinkUri: asString(payload[LTI.TARGET_LINK_URI]),
    ags,
    nrps,
    deepLinking: dlRaw,
    custom: customRaw,
    email: asString(payload.email),
    name: asString(payload.name),
  };
}

export function launchRedirectTarget(
  role: LtiRole,
  isDeepLinking: boolean
): { path: string; deeplink: boolean } {
  if (isDeepLinking) return { path: '/lti/teacher', deeplink: true };
  if (role === 'teacher') return { path: '/lti/teacher', deeplink: false };
  return { path: '/lti/student', deeplink: false };
}
