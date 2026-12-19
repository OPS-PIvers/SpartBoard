import type * as admin from '../firebaseAdmin';
import { parseLaunchBindingMode } from './browserBinding';

export const SCHOOLOGY_ISSUER = 'https://schoology.schoology.com';
export const SCHOOLOGY_AUTHORIZE_URL =
  'https://lti-service.svc.schoology.com/lti-service/authorize-redirect';
export const SCHOOLOGY_TOKEN_URL =
  'https://lti-service.svc.schoology.com/lti-service/access-token';
export const SCHOOLOGY_JWKS_URI =
  'https://lti-service.svc.schoology.com/lti-service/.well-known/jwks';

export const SCHOOLOGY_LTI_SERVICE_HOST = 'lti-service.svc.schoology.com';
export const SCHOOLOGY_TOOL_ID = '8409082949';

export const TOOL_ORIGIN = 'https://spartboard.web.app';
export const TOOL_LOGIN_URL = `${TOOL_ORIGIN}/lti/login`;
export const TOOL_LAUNCH_URL = `${TOOL_ORIGIN}/lti/launch`;
export const TOOL_JWKS_URL = `${TOOL_ORIGIN}/.well-known/jwks.json`;

export const LTI = {
  MESSAGE_TYPE: 'https://purl.imsglobal.org/spec/lti/claim/message_type',
  VERSION: 'https://purl.imsglobal.org/spec/lti/claim/version',
  DEPLOYMENT_ID: 'https://purl.imsglobal.org/spec/lti/claim/deployment_id',
  TARGET_LINK_URI: 'https://purl.imsglobal.org/spec/lti/claim/target_link_uri',
  ROLES: 'https://purl.imsglobal.org/spec/lti/claim/roles',
  CONTEXT: 'https://purl.imsglobal.org/spec/lti/claim/context',
  RESOURCE_LINK: 'https://purl.imsglobal.org/spec/lti/claim/resource_link',
  CUSTOM: 'https://purl.imsglobal.org/spec/lti/claim/custom',
  AGS_ENDPOINT: 'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint',
  NRPS: 'https://purl.imsglobal.org/spec/lti-nrps/claim/namesroleservice',
  DL_SETTINGS:
    'https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings',
  DL_CONTENT_ITEMS:
    'https://purl.imsglobal.org/spec/lti-dl/claim/content_items',
  DL_DATA: 'https://purl.imsglobal.org/spec/lti-dl/claim/data',
} as const;

export const MESSAGE_TYPE_RESOURCE_LINK = 'LtiResourceLinkRequest';
export const MESSAGE_TYPE_DEEP_LINKING = 'LtiDeepLinkingRequest';

export const AGS_SCOPE_LINEITEM =
  'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem';
export const AGS_SCOPE_SCORE =
  'https://purl.imsglobal.org/spec/lti-ags/scope/score';
export const AGS_SCOPE_RESULT =
  'https://purl.imsglobal.org/spec/lti-ags/scope/result.readonly';
export const NRPS_SCOPE =
  'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly';

export const OPAQUE_REDIRECT_TYPE = 'opaqueredirect' as const;

export interface LtiPlatformConfig {
  issuer: string;
  clientId: string;
  deploymentId: string;
  authorizeUrl: string;
  tokenUrl: string;
  jwksUri: string;
  launchBinding: 'monitor' | 'enforce';
}

export const LTI_CONFIG_DOC = 'admin_settings/lti_config';

let cachedConfig: { value: LtiPlatformConfig; at: number } | null = null;
const CONFIG_TTL_MS = 5 * 60 * 1000;

export function _resetLtiConfigCache(): void {
  cachedConfig = null;
}

export async function getLtiPlatformConfig(
  db: admin.firestore.Firestore
): Promise<LtiPlatformConfig> {
  const now = Date.now();
  if (cachedConfig && now - cachedConfig.at < CONFIG_TTL_MS) {
    return cachedConfig.value;
  }
  const snap = await db.doc(LTI_CONFIG_DOC).get();
  const data = (snap.exists ? snap.data() : {}) ?? {};
  const clientId =
    typeof data.clientId === 'string' ? data.clientId.trim() : '';
  const deploymentId =
    typeof data.deploymentId === 'string' ? data.deploymentId.trim() : '';
  if (!clientId || !deploymentId) {
    throw new Error(
      'LTI platform not configured: set clientId and deploymentId on admin_settings/lti_config.'
    );
  }
  const value: LtiPlatformConfig = {
    issuer:
      typeof data.issuer === 'string' && data.issuer.trim()
        ? data.issuer.trim()
        : SCHOOLOGY_ISSUER,
    clientId,
    deploymentId,
    authorizeUrl: SCHOOLOGY_AUTHORIZE_URL,
    tokenUrl: SCHOOLOGY_TOKEN_URL,
    jwksUri: SCHOOLOGY_JWKS_URI,
    launchBinding: parseLaunchBindingMode(data.launchBinding),
  };
  cachedConfig = { value, at: now };
  return value;
}
