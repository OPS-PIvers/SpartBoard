import './functionsInit';
import { usageDistrict } from './usageDistrict';
import { hasDeactivatedClaim, isLiveAdmin } from './authz';
import { ANTHROPIC_API_KEY } from './secrets';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { withDistrictCaller } from './districtScope';
import { randomUUID } from 'crypto';
import * as admin from './firebaseAdmin';
import { Type, Schema } from '@google/genai';
import { sanitizePrompt } from './sanitize';
import {
  buildMiniAppEditPrompt,
  readMiniAppEditHtml,
} from './miniAppEditPrompt';
import { MINI_APP_GENERATOR_RESULTS_PROMPT } from './miniAppSpec';
import {
  miniAppEditResultsBlock,
  readGeneratedMiniAppResults,
  readMiniAppResultsRequest,
} from './miniAppGenerateResults';
import { parseGeminiJson } from './parseGeminiJson';
import { missingDocAccess } from './featureMissingDoc';
import { isExcludedFrom } from './permissionExclusion';
import {
  buildStepTextParts,
  clampStepTextResponse,
  parseStepTextRequest,
  STEP_TEXT_SYSTEM_INSTRUCTION,
} from './guidedLearningStepText';
import { BoundedLruMap } from './utils/boundedLruMap';
import { ALLOWED_ORIGINS, resolveOrgIdForDomain } from './classlinkShared';
import { resolveDomainCandidates } from './resolveOrgForUser';
import { GlobalPermission, GlobalPermConfig } from './shared';
import { assertViewAsAllowed } from './viewAsGuard';
import { assertAiTeacherCaller } from './aiCallerGate';
import {
  VERTEX_LOCATION,
  getAiModelConfig,
  getGeminiModelConfig,
  resetAiModelConfigCache,
  vertexClientOptions,
} from './aiModelConfig';
import { generateAi, type AiPart, type AiRequest } from './aiRouter';
import { isAiIntegrationId } from './aiIntegrations';
import {
  buildFlashcardsPrompt,
  flashcardDraftCount,
  validateFlashcardDrafts,
} from './flashcardsDraftAi';
import { DEFAULT_MAX_INPUT_CHARS, maxInputCharsFor } from './aiLimits';
import {
  normalizeTemplateLayout,
  readAllowedWidgets,
  templateLayoutSystemPrompt,
} from './boardTemplateLayout';
import { safeErr } from './safeLog';
import { rolloutLimit } from './rolloutBucket';

interface AIData {
  type:
    | 'mini-app'
    | 'poll'
    | 'dashboard-layout'
    | 'instructional-routine'
    | 'ocr'
    | 'quiz'
    | 'flashcards'
    | 'video-activity-recommend';
  prompt?: string;
  image?: string;
  typeCounts?: Partial<Record<QuizGenType, number>>;
  count?: number;
  source?: string;
  html?: string;
  /** `mini-app` only: build a graded app (true), or for an edit the editor's current questions and key. */
  results?: unknown;
  layoutMode?: 'templates';
  allowedWidgets?: unknown;
}

type QuizGenType = 'MC' | 'FIB' | 'Matching' | 'Ordering' | 'MA';

const READ_CACHE_TTL_MS = 5 * 60 * 1000;

interface AdminStatusCacheEntry {
  isAdmin: boolean;
  cachedAt: number;
}

const ADMIN_STATUS_CACHE_MAX = 500;
const cachedAdminStatus = new BoundedLruMap<string, AdminStatusCacheEntry>(
  ADMIN_STATUS_CACHE_MAX
);

const DEFAULT_DAILY_LIMIT = 20;

const DEFAULT_EXTERNAL_DAILY_LIMIT = 5;

const ORG_RESOLUTION_CACHE_MAX = 500;
const ORG_RESOLUTION_TTL_MS = READ_CACHE_TTL_MS;

interface OrgResolutionCacheEntry {
  orgId: string | null;
  cachedAt: number;
}
const cachedOrgResolution = new BoundedLruMap<string, OrgResolutionCacheEntry>(
  ORG_RESOLUTION_CACHE_MAX
);

async function resolveOrgIdForToken(
  db: admin.firestore.Firestore,
  token: { email?: string; hd?: string }
): Promise<string | null> {
  const candidates = resolveDomainCandidates(token.hd, token.email);
  if (candidates.length === 0) return null;
  const now = Date.now();
  for (const domain of candidates) {
    const cached = cachedOrgResolution.get(domain);
    if (cached && now - cached.cachedAt < ORG_RESOLUTION_TTL_MS) {
      if (cached.orgId) return cached.orgId;
      continue;
    }
    const orgId = await resolveOrgIdForDomain(db, domain);
    cachedOrgResolution.set(domain, { orgId, cachedAt: now });
    if (orgId) return orgId;
  }
  return null;
}

export async function isExternalCaller(
  db: admin.firestore.Firestore,
  token: { email?: string; hd?: string; email_verified?: boolean } | undefined
): Promise<boolean> {
  if (!token || !token.email) return false;
  if (token.email_verified !== true) return true;
  try {
    const orgId = await resolveOrgIdForToken(db, token);
    return orgId === null;
  } catch (error) {
    console.warn(
      'Org resolution failed during AI quota check; treating caller as org.',
      safeErr(error)
    );
    return false;
  }
}

function pickOverallLimit(
  config: GlobalPermConfig | undefined,
  isExternal: boolean
): number {
  if (isExternal) {
    return config?.externalDailyLimit ?? DEFAULT_EXTERNAL_DAILY_LIMIT;
  }
  return config?.dailyLimit ?? DEFAULT_DAILY_LIMIT;
}

export function __resetOrgResolutionCache(): void {
  cachedOrgResolution.clear();
}

export {
  isExternalCaller as __isExternalCaller,
  pickOverallLimit as __pickOverallLimit,
  resolveOrgIdForToken as __resolveOrgIdForToken,
  DEFAULT_EXTERNAL_DAILY_LIMIT as __DEFAULT_EXTERNAL_DAILY_LIMIT,
  DEFAULT_DAILY_LIMIT as __DEFAULT_DAILY_LIMIT,
  vertexClientOptions as __vertexClientOptions,
  VERTEX_LOCATION as __VERTEX_LOCATION,
};

export function __resetGenerateWithAICaches(): void {
  resetAiModelConfigCache();
  cachedAdminStatus.clear();
}

async function getCachedAdminStatus(
  db: admin.firestore.Firestore,
  emailLower: string
): Promise<boolean> {
  const now = Date.now();
  const cached = cachedAdminStatus.get(emailLower);
  if (cached) {
    if (now - cached.cachedAt < READ_CACHE_TTL_MS) {
      return cached.isAdmin;
    }
    cachedAdminStatus.delete(emailLower);
  }
  const isAdmin = await isLiveAdmin(db, emailLower);
  cachedAdminStatus.set(emailLower, { isAdmin, cachedAt: now });
  return isAdmin;
}

async function resolveCallerIsAdmin(
  db: admin.firestore.Firestore,
  token: { email?: string; email_verified?: boolean }
): Promise<boolean> {
  if (token.email_verified !== true || !token.email) return false;
  if (hasDeactivatedClaim(token)) return false;
  return getCachedAdminStatus(db, token.email.toLowerCase());
}

async function resolveCallerIsAdminFor(
  db: admin.firestore.Firestore,
  token: { email?: string; email_verified?: boolean },
  featureIds: readonly string[]
): Promise<boolean> {
  if (!(await resolveCallerIsAdmin(db, token))) return false;
  const docs = await Promise.all(
    featureIds.map((id) => db.collection('global_permissions').doc(id).get())
  );
  return !docs.some((d) =>
    isExcludedFrom(d.exists ? d.data() : undefined, token.email)
  );
}

function isVerifiedBetaMember(
  token: { email?: string; email_verified?: boolean },
  betaUsers: string[]
): boolean {
  if (token.email_verified !== true || !token.email) return false;
  return betaUsers.includes(token.email.toLowerCase());
}

export {
  getCachedAdminStatus as __getCachedAdminStatus,
  getGeminiModelConfig as __getGeminiModelConfig,
  resolveCallerIsAdmin as __resolveCallerIsAdmin,
  isVerifiedBetaMember as __isVerifiedBetaMember,
};

export { vertexClientOptions, getGeminiModelConfig };

export function specificFeatureIdFor(
  genType: string,
  source: unknown
): string | null {
  switch (genType) {
    case 'mini-app':
      if (source === 'mini-app') return 'mini-app-ai';
      throw new HttpsError('invalid-argument', 'Unknown AI source.');
    case 'ocr':
      if (source === undefined) return 'ocr';
      if (source === 'drawing') return 'drawing-ai';
      if (source === 'webcam') return 'webcam-ai';
      throw new HttpsError('invalid-argument', 'Unknown AI source.');
    case 'poll':
      return 'smart-poll';
    case 'video-activity-recommend':
      return 'video-activity-ai';
    case 'flashcards':
      return 'flashcards-ai';
    case 'quiz':
    case 'dashboard-layout':
    case 'instructional-routine':
      return genType;
    default:
      return null;
  }
}

async function isVerifiedBetaTeacher(
  db: admin.firestore.Firestore,
  token: { email?: string; email_verified?: boolean },
  betaUsers: string[]
): Promise<boolean> {
  if (isVerifiedBetaMember(token, betaUsers)) return true;
  if (token.email_verified !== true || !token.email) return false;
  const { isBetaTeacher } = await import('./featureGrant');
  return isBetaTeacher(db, betaUsers, token.email.toLowerCase());
}

async function assertPermissionAllows(
  db: admin.firestore.Firestore,
  featureId: string,
  perm: Pick<
    GlobalPermission,
    'enabled' | 'accessLevel' | 'betaUsers' | 'excludedUsers'
  > & {
    minTier?: unknown;
    buildings?: unknown;
    rolloutPercent?: unknown;
  },
  token: { email?: string; email_verified?: boolean },
  uid: string,
  messages: {
    disabled: string;
    adminOnly: string;
    notBeta: string;
    noAccess: string;
  }
): Promise<void> {
  if (!perm.enabled)
    throw new HttpsError('permission-denied', messages.disabled);
  if (isExcludedFrom(perm, token.email))
    throw new HttpsError('permission-denied', messages.noAccess);
  if (perm.accessLevel === 'beta') {
    if (!(await isVerifiedBetaTeacher(db, token, perm.betaUsers ?? [])))
      throw new HttpsError('permission-denied', messages.notBeta);
  } else if (perm.accessLevel !== 'public') {
    throw new HttpsError('permission-denied', messages.adminOnly);
  } else if (rolloutLimit(perm.rolloutPercent) !== null) {
    const { rolloutAllows } = await import('./featureGrant');
    const email = token.email_verified === true ? (token.email ?? '') : '';
    if (!(await rolloutAllows(db, featureId, perm, email)))
      throw new HttpsError('permission-denied', messages.noAccess);
  }
  await assertAudienceAllows(db, perm, token, uid, messages.noAccess);
}

async function assertMissingDocAllows(
  db: admin.firestore.Firestore,
  featureId: string,
  token: { email?: string; email_verified?: boolean },
  uid: string,
  message: string
): Promise<void> {
  const access = missingDocAccess(featureId);
  if (access.audience !== 'everyone')
    throw new HttpsError('permission-denied', message);
  if (access.minTier === null) return;
  await assertAudienceAllows(
    db,
    { minTier: access.minTier },
    token,
    uid,
    message
  );
}

async function assertAudienceAllows(
  db: admin.firestore.Firestore,
  perm: { minTier?: unknown; buildings?: unknown },
  token: { email?: string; email_verified?: boolean },
  uid: string,
  message: string
): Promise<void> {
  const limited =
    (perm.minTier !== undefined && perm.minTier !== null) ||
    (Array.isArray(perm.buildings) && perm.buildings.length > 0);
  if (!limited) return;
  const { permissionAudienceAllows } = await import('./featureGrant');
  const email = token.email_verified === true ? (token.email ?? '') : '';
  if (!(await permissionAudienceAllows(db, perm, email, uid))) {
    throw new HttpsError('permission-denied', message);
  }
}

export interface AiExtraCap {
  key: string;
  limit: number;
  message: string;
}

export interface AiUsageCharge {
  docIds: string[];
  id?: string;
}

async function enforceAiFeatureAccess(
  db: admin.firestore.Firestore,
  token: { email?: string; email_verified?: boolean; orgId?: unknown },
  uid: string,
  featureId: string,
  missingDocAllowed: boolean,
  extraCap?: AiExtraCap,
  featureGranted = false,
  skipFeatureLimit = false
): Promise<AiUsageCharge> {
  const [geminiDoc, specDoc] = await Promise.all([
    db.collection('global_permissions').doc('gemini-functions').get(),
    db.collection('global_permissions').doc(featureId).get(),
  ]);
  const geminiPerm = geminiDoc.exists
    ? (geminiDoc.data() as GlobalPermission)
    : undefined;
  if (geminiPerm) {
    await assertPermissionAllows(
      db,
      'gemini-functions',
      geminiPerm,
      token,
      uid,
      {
        disabled:
          'Gemini functions are currently disabled by an administrator.',
        adminOnly:
          'Gemini functions are currently restricted to administrators.',
        notBeta: 'You do not have access to Gemini beta functions.',
        noAccess: 'You do not have access to Gemini functions.',
      }
    );
  } else {
    await assertMissingDocAllows(
      db,
      'gemini-functions',
      token,
      uid,
      'You do not have access to Gemini functions.'
    );
  }
  const specPerm = specDoc.exists
    ? (specDoc.data() as GlobalPermission)
    : undefined;
  if (specPerm && !featureGranted) {
    await assertPermissionAllows(db, featureId, specPerm, token, uid, {
      disabled: `${featureId} is currently disabled by an administrator.`,
      adminOnly: `${featureId} is currently restricted to administrators.`,
      notBeta: `You do not have access to the ${featureId} beta feature.`,
      noAccess: `You do not have access to ${featureId}.`,
    });
  } else if (!specPerm && !missingDocAllowed) {
    throw new HttpsError(
      'permission-denied',
      'Admin access required to use AI generation.'
    );
  } else if (!specPerm && !featureGranted) {
    await assertMissingDocAllows(
      db,
      featureId,
      token,
      uid,
      `You do not have access to ${featureId}.`
    );
  }

  const isExternal = await isExternalCaller(db, token);
  const email = token.email ?? null;
  const district = usageDistrict(token);
  const today = new Date().toISOString().split('T')[0];
  const overallRef = db.collection('ai_usage').doc(`${uid}_${today}`);
  const specificRef = db
    .collection('ai_usage')
    .doc(`${uid}_${featureId}_${today}`);
  const extraRef = extraCap
    ? db.collection('ai_usage').doc(`${uid}_${extraCap.key}_${today}`)
    : null;
  try {
    await db.runTransaction(async (transaction) => {
      const overallDoc = await transaction.get(overallRef);
      const specUsageDoc = await transaction.get(specificRef);
      const extraDoc = extraRef ? await transaction.get(extraRef) : null;
      const overallUsage = (overallDoc.data()?.count as number) || 0;
      const overallLimit = pickOverallLimit(geminiPerm?.config, isExternal);
      if (
        geminiPerm?.config?.dailyLimitEnabled !== false &&
        overallUsage >= overallLimit
      ) {
        throw new HttpsError(
          'resource-exhausted',
          `Daily AI usage limit reached (${overallLimit} generations). Please try again tomorrow.`
        );
      }
      const specificUsage = (specUsageDoc.data()?.count as number) || 0;
      if (
        !skipFeatureLimit &&
        specPerm &&
        specPerm.config?.dailyLimitEnabled !== false
      ) {
        const specificLimit = pickOverallLimit(specPerm.config, isExternal);
        if (specificUsage >= specificLimit) {
          throw new HttpsError(
            'resource-exhausted',
            `Daily limit for ${featureId} reached (${specificLimit} per day). Please try again tomorrow.`
          );
        }
      }

      const extraUsage = (extraDoc?.data()?.count as number) || 0;
      if (extraCap && extraUsage >= extraCap.limit) {
        throw new HttpsError('resource-exhausted', extraCap.message);
      }

      const lastUsed = admin.firestore.FieldValue.serverTimestamp();
      transaction.set(
        overallRef,
        { count: overallUsage + 1, email, lastUsed, ...district },
        { merge: true }
      );
      transaction.set(
        specificRef,
        { count: specificUsage + 1, email, lastUsed, ...district },
        { merge: true }
      );
      if (extraRef) {
        transaction.set(
          extraRef,
          { count: extraUsage + 1, email, lastUsed, ...district },
          { merge: true }
        );
      }
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error(`[${featureId}] usage check error:`, safeErr(error));
    throw new HttpsError('internal', 'Failed to verify AI usage limits.');
  }
  return {
    docIds: [overallRef.id, specificRef.id, ...(extraRef ? [extraRef.id] : [])],
    id: randomUUID(),
  };
}
async function recordAiUsage(
  db: admin.firestore.Firestore,
  token: { email?: string; orgId?: unknown },
  uid: string,
  featureId: string,
  extraKey?: string
): Promise<AiUsageCharge> {
  const today = new Date().toISOString().split('T')[0];
  const docIds = [
    `${uid}_${today}`,
    `${uid}_${featureId}_${today}`,
    ...(extraKey ? [`${uid}_${extraKey}_${today}`] : []),
  ];
  try {
    await db.runTransaction(async (transaction) => {
      const refs = docIds.map((id) => db.collection('ai_usage').doc(id));
      const snaps = await Promise.all(refs.map((r) => transaction.get(r)));
      const lastUsed = admin.firestore.FieldValue.serverTimestamp();
      snaps.forEach((snap, i) => {
        const count = (snap.data()?.count as number) || 0;
        transaction.set(
          refs[i],
          {
            count: count + 1,
            email: token.email ?? null,
            lastUsed,
            ...usageDistrict(token),
          },
          { merge: true }
        );
      });
    });
    return { docIds, id: randomUUID() };
  } catch (error) {
    console.error(`[${featureId}] admin usage record failed:`, safeErr(error));
    return { docIds: [] };
  }
}

const REFUND_MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function refundAiUsage(
  db: admin.firestore.Firestore,
  charge: AiUsageCharge
): Promise<void> {
  if (charge.docIds.length === 0) return;
  await db.runTransaction(async (transaction) => {
    const refs = charge.docIds.map((id) => db.collection('ai_usage').doc(id));
    const markerRef = charge.id
      ? db.collection('ai_usage_refunds').doc(charge.id)
      : null;
    const [snaps, marker] = await Promise.all([
      Promise.all(refs.map((r) => transaction.get(r))),
      markerRef ? transaction.get(markerRef) : null,
    ]);
    if (markerRef && marker?.exists) return;
    if (markerRef)
      transaction.set(markerRef, {
        refundedAt: admin.firestore.FieldValue.serverTimestamp(),
        expireAt: admin.firestore.Timestamp.fromMillis(
          Date.now() + REFUND_MARKER_TTL_MS
        ),
      });
    snaps.forEach((snap, i) => {
      const count = (snap.data()?.count as number) || 0;
      if (count > 0)
        transaction.set(refs[i], { count: count - 1 }, { merge: true });
    });
  });
}

function chargedAi(db: admin.firestore.Firestore, charge: AiUsageCharge) {
  let replied = false;
  return {
    generate: async (req: AiRequest) => {
      const result = await generateAi(db, req);
      replied = true;
      return result;
    },
    refundIfUnanswered: async () => {
      if (replied) return;
      await refundAiUsage(db, charge).catch((error: unknown) => {
        console.error('AI usage refund failed:', safeErr(error));
      });
    },
  };
}

export {
  enforceAiFeatureAccess,
  recordAiUsage,
  refundAiUsage,
  resolveCallerIsAdmin,
  resolveCallerIsAdminFor,
};

export function imageMimeType(image: string): string {
  const declared = /^data:(image\/(?:png|jpeg|gif|webp));base64,/.exec(image);
  if (declared) return declared[1];
  const b64 = image.includes(',') ? image.split(',')[1] : image;
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('R0lGOD')) return 'image/gif';
  if (b64.startsWith('UklGR')) return 'image/webp';
  return 'image/png';
}

export const generateWithAI = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const data = request.data as AIData;
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }

    const uid = request.auth.uid;
    const callerToken = request.auth.token;
    const email = callerToken.email;

    if (!email) {
      throw new HttpsError(
        'invalid-argument',
        'User must have an email associated with their account.'
      );
    }

    const db = admin.firestore();
    await assertAiTeacherCaller(db, callerToken);

    const genType = String(data?.type || '')
      .toLowerCase()
      .trim();
    const specificFeatureId = specificFeatureIdFor(genType, data?.source);

    const isAdmin = await resolveCallerIsAdminFor(db, callerToken, [
      'gemini-functions',
      ...(specificFeatureId ? [specificFeatureId] : []),
    ]);

    const isExternal = isAdmin
      ? false
      : await isExternalCaller(db, callerToken);

    const templateLayout =
      genType === 'dashboard-layout' && data?.layoutMode === 'templates';
    const allowedWidgets = templateLayout
      ? readAllowedWidgets(data?.allowedWidgets)
      : null;

    const today = new Date().toISOString().split('T')[0];

    try {
      await db.runTransaction(async (transaction) => {
        const overallUsageRef = db
          .collection('ai_usage')
          .doc(`${uid}_${today}`);
        const overallUsageDoc = await transaction.get(overallUsageRef);
        const currentOverallUsage = overallUsageDoc.exists
          ? (overallUsageDoc.data()?.count as number) || 0
          : 0;

        let specificUsageRef: admin.firestore.DocumentReference | null = null;
        let currentSpecificUsage = 0;

        if (specificFeatureId) {
          specificUsageRef = db
            .collection('ai_usage')
            .doc(`${uid}_${specificFeatureId}_${today}`);
          const specUsageDoc = await transaction.get(specificUsageRef);
          currentSpecificUsage = specUsageDoc.exists
            ? (specUsageDoc.data()?.count as number) || 0
            : 0;
        }

        if (!isAdmin) {
          const globalPermDoc = await transaction.get(
            db.collection('global_permissions').doc('gemini-functions')
          );
          const globalPerm = globalPermDoc.exists
            ? (globalPermDoc.data() as GlobalPermission)
            : null;

          if (globalPerm) {
            await assertPermissionAllows(
              db,
              'gemini-functions',
              globalPerm,
              callerToken,
              uid,
              {
                disabled:
                  'Gemini functions are currently disabled by an administrator.',
                adminOnly:
                  'Gemini functions are currently restricted to administrators.',
                notBeta: 'You do not have access to Gemini beta functions.',
                noAccess: 'You do not have access to Gemini functions.',
              }
            );
          } else {
            await assertMissingDocAllows(
              db,
              'gemini-functions',
              callerToken,
              uid,
              'You do not have access to Gemini functions.'
            );
          }

          const overallLimitEnabled =
            globalPerm?.config?.dailyLimitEnabled !== false;
          const overallLimit = pickOverallLimit(globalPerm?.config, isExternal);

          if (overallLimitEnabled && currentOverallUsage >= overallLimit) {
            throw new HttpsError(
              'resource-exhausted',
              `Daily AI usage limit reached (${overallLimit} generations). Please try again tomorrow.`
            );
          }

          if (specificFeatureId) {
            const specPermDoc = await transaction.get(
              db.collection('global_permissions').doc(specificFeatureId)
            );
            if (specPermDoc.exists) {
              const specPerm = specPermDoc.data() as GlobalPermission;

              await assertPermissionAllows(
                db,
                specificFeatureId,
                specPerm,
                callerToken,
                uid,
                {
                  disabled: `${specificFeatureId} is currently disabled by an administrator.`,
                  adminOnly: `${specificFeatureId} is currently restricted to administrators.`,
                  notBeta: `You do not have access to the ${specificFeatureId} beta feature.`,
                  noAccess: `You do not have access to ${specificFeatureId}.`,
                }
              );

              const specLimitEnabled =
                specPerm.config?.dailyLimitEnabled !== false;
              const specificLimit = pickOverallLimit(
                specPerm.config,
                isExternal
              );

              if (specLimitEnabled && currentSpecificUsage >= specificLimit) {
                throw new HttpsError(
                  'resource-exhausted',
                  `Daily limit for ${specificFeatureId} reached (${specificLimit} per day). Please try again tomorrow.`
                );
              }
            } else {
              await assertMissingDocAllows(
                db,
                specificFeatureId,
                callerToken,
                uid,
                `${specificFeatureId} is currently restricted to administrators.`
              );
            }
          }
        }

        transaction.set(
          overallUsageRef,
          {
            count: currentOverallUsage + 1,
            email: email,
            lastUsed: admin.firestore.FieldValue.serverTimestamp(),
            ...usageDistrict(callerToken),
          },
          { merge: true }
        );

        if (specificUsageRef) {
          transaction.set(
            specificUsageRef,
            {
              count: currentSpecificUsage + 1,
              email: email,
              lastUsed: admin.firestore.FieldValue.serverTimestamp(),
              ...usageDistrict(callerToken),
            },
            { merge: true }
          );
        }
      });
    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }
      console.error('Usage tracking error:', safeErr(error));
      throw new HttpsError('internal', 'Failed to verify AI usage limits.');
    }

    const ai = chargedAi(db, {
      docIds: [
        `${uid}_${today}`,
        ...(specificFeatureId ? [`${uid}_${specificFeatureId}_${today}`] : []),
      ],
      id: randomUUID(),
    });
    const aiConfig = await getAiModelConfig(db);
    const geminiConfig = aiConfig;

    try {
      const maxInputChars = isAiIntegrationId(genType)
        ? maxInputCharsFor(genType, aiConfig.integrationLimits)
        : DEFAULT_MAX_INPUT_CHARS;
      if (data?.prompt && String(data.prompt).length > maxInputChars) {
        throw new HttpsError(
          'invalid-argument',
          `Prompt exceeds maximum length of ${maxInputChars.toLocaleString('en-US')} characters.`
        );
      }
      if (data?.image && String(data.image).length > 5 * 1024 * 1024) {
        throw new HttpsError(
          'invalid-argument',
          'Image exceeds maximum size of 5MB.'
        );
      }

      const sanitizedUserInput = sanitizePrompt(data?.prompt);
      const miniAppEditHtml =
        genType === 'mini-app'
          ? readMiniAppEditHtml(
              data?.html,
              String(data?.prompt ?? '').length,
              maxInputChars
            )
          : null;
      const miniAppResults =
        genType === 'mini-app'
          ? readMiniAppResultsRequest(data?.results)
          : null;
      const miniAppResultsBlock =
        miniAppResults && miniAppEditHtml
          ? miniAppEditResultsBlock(miniAppResults)
          : undefined;
      if (
        miniAppResultsBlock &&
        miniAppResultsBlock.length +
          (miniAppEditHtml?.length ?? 0) +
          String(data?.prompt ?? '').length >
          maxInputChars
      ) {
        throw new HttpsError(
          'invalid-argument',
          `The app is too large to edit with AI (${maxInputChars.toLocaleString('en-US')} characters at most, with the instruction).`
        );
      }
      const promptMap: Record<
        string,
        () => { systemPrompt: string; userPrompt: string }
      > = {
        'mini-app': () => ({
          systemPrompt: miniAppResults
            ? MINI_APP_GENERATOR_RESULTS_PROMPT
            : `
You are an expert frontend developer. Create a single-file HTML/JS mini-app based on the user's request provided within <user_request> tags.

Output requirements:
1. Single file — all CSS and JS embedded inline. No external scripts except Tailwind CDN.
2. Use Tailwind CDN (<script src="https://cdn.tailwindcss.com"></script>).
3. Return JSON only: { "title": "...", "html": "..." }

Submission protocol (MANDATORY — every app must implement this exactly):

A. Render a visible <button data-spart-submit> somewhere obvious (usually near the bottom of the main content). Its label should be meaningful for the activity ("Submit", "Done", etc.). Style it with Tailwind so it looks like a primary action.

B. On load, register a persistent listener for init messages from the parent and show/hide the submit button based on the latest message. The parent may re-send SPART_MINIAPP_INIT at any time (e.g. the teacher flips the Submissions toggle mid-session), so the handler MUST stay registered and re-apply state on every message — do NOT use { once: true } and do NOT remove the listener after the first message:

   window.addEventListener('message', (event) => {
     if (event.data && event.data.type === 'SPART_MINIAPP_INIT') {
       const enabled = event.data.payload && event.data.payload.submissionsEnabled === true;
       document.querySelectorAll('[data-spart-submit]').forEach((el) => {
         el.style.display = enabled ? '' : 'none';
       });
     }
   });

C. When (and ONLY when) the user clicks the submit button, post the result to the parent. Use event delegation on window with closest('[data-spart-submit]') so the handler survives any DOM re-renders and catches multiple submit buttons:

   window.addEventListener('click', (event) => {
     const btn = event.target.closest && event.target.closest('[data-spart-submit]');
     if (!btn) return;
     window.parent.postMessage({
       type: 'SPART_MINIAPP_RESULT',
       payload: { /* whatever data the activity produced — object only, no PII */ }
     }, '*');
   });

Do NOT auto-submit on every input, key press, or timer tick. The parent treats each SPART_MINIAPP_RESULT message as a student submission, so fire it exactly once per Submit click. The payload must be a plain object (not a scalar or array).

D. If your app has a countdown, time limit, or any other timed element, read event.data.payload.timeMultiplier from the SPART_MINIAPP_INIT message and apply it before starting the timer: a number (e.g. 1.5, 2) multiplies the base duration; the string 'unlimited' means the timer should not run out (hide the countdown or disable the time limit entirely). If the field is absent, use the base duration unchanged. Apps with no timed elements can ignore this field. Apply the multiplier silently: never display the multiplier value, never label the timer as "extended", "modified", or similar, and never show any indicator that this student's time differs from anyone else's — render the timer exactly as you would for a student with no override. The scaled duration IS the duration for that student.

Worked example (flashcards app with a "Done" button):

<!doctype html>
<html>
<head>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="p-6 font-sans">
  <div id="card" class="text-2xl font-bold text-center p-8 bg-white rounded-xl shadow"></div>
  <div class="mt-4 flex gap-2 justify-center">
    <button id="flip" class="px-4 py-2 bg-slate-200 rounded">Flip</button>
    <button id="next" class="px-4 py-2 bg-slate-200 rounded">Next</button>
  </div>
  <div class="mt-6 text-center">
    <button data-spart-submit class="px-6 py-3 bg-indigo-600 text-white font-bold rounded-xl">Finish</button>
  </div>
  <script>
    const cards = [{ q: '2+2', a: '4' }, { q: '3x3', a: '9' }];
    let i = 0, showA = false;
    const el = document.getElementById('card');
    const render = () => { el.textContent = showA ? cards[i].a : cards[i].q; };
    document.getElementById('flip').onclick = () => { showA = !showA; render(); };
    document.getElementById('next').onclick = () => { i = (i+1)%cards.length; showA=false; render(); };
    render();

    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'SPART_MINIAPP_INIT') {
        const enabled = e.data.payload && e.data.payload.submissionsEnabled === true;
        document.querySelectorAll('[data-spart-submit]').forEach((b) => {
          b.style.display = enabled ? '' : 'none';
        });
      }
    });

    window.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('[data-spart-submit]');
      if (!btn) return;
      window.parent.postMessage({
        type: 'SPART_MINIAPP_RESULT',
        payload: { reviewed: cards.length, completedAt: Date.now() }
      }, '*');
    });
  </script>
</body>
</html>
        `,
          userPrompt: `User Request: <user_request>${sanitizedUserInput}</user_request>`,
        }),
        poll: () => ({
          systemPrompt: `
          You are an expert teacher. Create a 4-option multiple choice poll JSON based on the topic provided within <topic> tags:
          { "question": "...", "options": ["...", "...", "...", "..."] }
        `,
          userPrompt: `Topic: <topic>${sanitizedUserInput}</topic>`,
        }),
        'dashboard-layout': () =>
          templateLayout
            ? {
                systemPrompt: templateLayoutSystemPrompt(allowedWidgets),
                userPrompt: `Lesson/Activity Description: <lesson_description>${sanitizedUserInput}</lesson_description>`,
              }
            : {
                systemPrompt: `
          You are an expert instructional designer and classroom space planner. Based on the user's lesson description provided within <lesson_description> tags, suggest a set of interactive widgets and arrange them on a 12x12 grid (columns 0-11, rows 0-11).

          Available Widgets (use EXACT type strings):
          - clock: Digital/analog clock
          - time-tool: Timer/Stopwatch
          - traffic: Traffic light for behavior/status
          - text: Simple sticky note/text area
          - checklist: To-do list
          - random: Student/item picker
          - dice: Random dice roller
          - sound: Noise level meter
          - drawing: Sketchpad
          - qr: QR code generator
          - embed: Website embedder
          - poll: Multiple choice poll
          - quiz: Interactive classroom quizzes
          - webcam: Live camera feed with OCR capabilities
          - scoreboard: Point tracker
          - expectations: Classroom expectations icons
          - weather: Local weather display
          - schedule: Daily class schedule
          - calendar: Monthly events
          - lunchCount: Student meal tracker
          - classes: Class/Period selector
          - instructionalRoutines: Library of teaching strategies (e.g. Think-Pair-Share)
          - materials: Visual list of required student supplies
          - stickers: Reward/decorative stickers
          - seating-chart: Classroom layout manager
          - catalyst: Instructional warm-ups/activities

          Spatial Grid Rules (12x12):
          1. Total grid width is 12 columns (0-11). Total grid height is 12 rows (0-11).
          2. Avoid overlapping widgets.
          3. For every widget, you MUST provide a gridConfig object with col, row, colSpan, and rowSpan.
          4. Large, primary widgets (like Quizzes, Scoreboards, or Whiteboards) should have large spans (e.g., colSpan: 8, rowSpan: 8) and be placed centrally.
          5. Utility widgets (like Timers, Traffic Lights, Dice) should be placed on the edges with smaller spans (e.g., colSpan: 2, rowSpan: 3).

          Requirements:
          1. Select 3-6 most relevant widgets for the activity.
          2. Return JSON: { "widgets": [{ "type": "...", "config": {}, "gridConfig": { "col": 0, "row": 0, "colSpan": 4, "rowSpan": 4 } }] }
          3. 'config' should be an empty object {} unless you are setting a specific property known to that widget (like 'question' for 'poll').

          Example Payload for a 'Review Game':
          {
            "widgets": [
              {
                "type": "scoreboard",
                "config": {},
                "gridConfig": { "col": 1, "row": 0, "colSpan": 10, "rowSpan": 3 }
              },
              {
                "type": "poll",
                "config": { "question": "Who won the war of 1812?" },
                "gridConfig": { "col": 1, "row": 3, "colSpan": 7, "rowSpan": 8 }
              },
              {
                "type": "random",
                "config": { "visualStyle": "wheel" },
                "gridConfig": { "col": 8, "row": 3, "colSpan": 3, "rowSpan": 8 }
              }
            ]
          }
        `,
                userPrompt: `Lesson/Activity Description: <lesson_description>${sanitizedUserInput}</lesson_description>`,
              },
        'instructional-routine': () => ({
          systemPrompt: `
          You are an expert instructional designer. Create a classroom instructional routine based on the user's description provided within <description> tags.

          Return JSON:
          {
            "name": "Routine Name",
            "grades": "Grade Range (e.g. K-5, 6-12)",
            "icon": "Lucide Icon Name (e.g. Brain, Users, Zap)",
            "color": "Color Name (blue, indigo, violet, purple, fuchsia, pink, rose, red, orange, amber, yellow, lime, green, emerald, teal, cyan, sky, slate, zinc, stone, neutral)",
            "steps": [
              {
                "text": "Step instruction...",
                "icon": "Lucide Icon Name",
                "color": "Color Name",
                "label": "Short Label (e.g. Pair, Share)"
              }
            ]
          }
        `,
          userPrompt: `Description: <description>${sanitizedUserInput}</description>`,
        }),
        ocr: () => ({
          systemPrompt: `
          You are an expert at extracting text from images (OCR).
          Analyze the provided image and extract all readable text accurately.
          Maintain the structure as best as possible.
          If there are multiple paragraphs, separate them with double newlines.
          Return JSON: { "text": "extracted text here" }
        `,
          userPrompt: 'Extract text from this image.',
        }),
        quiz: () => {
          const { counts: quizCounts, total: quizTotal } =
            normalizeTypeCounts<QuizGenType>(
              QUIZ_QUESTION_TYPES,
              data?.typeCounts
            );
          if (quizTotal <= 0) {
            quizCounts.MC = 5;
          }
          const effectiveTotal =
            quizTotal > 0
              ? quizTotal
              : QUIZ_QUESTION_TYPES.reduce((sum, t) => sum + quizCounts[t], 0);
          return {
            systemPrompt: buildQuizPrompt(
              quizCounts,
              effectiveTotal,
              bufferedRequestCount(effectiveTotal),
              sanitizedUserInput
            ),
            userPrompt: '',
          };
        },
        flashcards: () => ({
          systemPrompt: buildFlashcardsPrompt(flashcardDraftCount(data?.count)),
          userPrompt: `Topic: <topic>${sanitizedUserInput}</topic>`,
        }),
        'video-activity-recommend': () => ({
          systemPrompt: `
You are an expert classroom instructional designer recommending YouTube videos for K-12 teachers building Video Activity assignments. The teacher will provide a topic, learning objective, or grade-level description in the <topic> tags. Recommend a SINGLE high-quality, classroom-appropriate YouTube video that fits the topic.

Hard constraints:
1. The video MUST be on YouTube (not Vimeo, TED.com, etc.) and have a stable 11-character video id.
2. Prefer videos under 15 minutes — shorter is better for in-class video activities.
3. Prefer educator-aligned channels (Crash Course, SciShow Kids, Khan Academy, TED-Ed, National Geographic, etc.) over random uploads.
4. Reject anything with mature content, ads-heavy intros, or low production quality.
5. If you cannot confidently recommend a real, currently-live YouTube video that fits the topic, return { "videoId": "", "title": "", "rationale": "..." } with an empty videoId — do NOT hallucinate ids.

Output JSON ONLY in this exact shape:
{
  "videoId": "11_char_id",
  "title": "Video title as you remember it",
  "rationale": "One sentence explaining why this fits the topic and grade level."
}
          `,
          userPrompt: `Topic: <topic>${sanitizedUserInput}</topic>`,
        }),
      };

      const promptDataFn = promptMap[genType];

      if (!promptDataFn) {
        const debugData = {
          receivedType: data?.type,
          typeOfReceivedType: typeof data?.type,
          genType,
          keys: Object.keys(data || {}),
        };
        console.error(
          'CRITICAL: Invalid generation type encountered:',
          JSON.stringify(debugData)
        );
        throw new HttpsError(
          'invalid-argument',
          `V3 ERROR: Invalid generation type: "${data?.type}". Received keys: ${Object.keys(data || {}).join(', ')}`
        );
      }

      const { systemPrompt, userPrompt } = miniAppEditHtml
        ? buildMiniAppEditPrompt(
            promptDataFn().systemPrompt,
            miniAppEditHtml,
            sanitizedUserInput,
            miniAppResultsBlock
          )
        : promptDataFn();

      const parts: AiPart[] = [{ text: systemPrompt + '\n\n' + userPrompt }];
      if (data.image) {
        const base64Data = data.image.includes(',')
          ? data.image.split(',')[1]
          : data.image;
        parts.push({
          inlineData: { mimeType: imageMimeType(data.image), data: base64Data },
        });
      }

      const responseSchema =
        genType === 'quiz'
          ? buildQuizResponseSchema(Number(data?.typeCounts?.MA) >= 1)
          : undefined;

      const result = await ai.generate({
        integration: genType as AIData['type'],
        claudeTimeoutMs: 180_000,
        parts,
        responseMimeType: 'application/json',
        ...(responseSchema ? { responseSchema } : {}),
      });

      const text = result.text;

      if (!text) {
        throw new Error('Empty response from AI');
      }

      const parsed = parseGeminiJson<Record<string, unknown>>(text);

      if (genType === 'quiz') {
        const { counts: quizCounts, total: quizTotal } =
          normalizeTypeCounts<QuizGenType>(
            QUIZ_QUESTION_TYPES,
            data?.typeCounts
          );
        if (quizTotal <= 0) quizCounts.MC = 5;
        const validatedQuestions = validateAndBucketQuizQuestions(
          parsed.questions,
          quizCounts
        );
        if (validatedQuestions.length === 0) {
          throw new HttpsError(
            'internal',
            'The AI did not produce any usable questions. Try adjusting the topic or the question mix.'
          );
        }
        return {
          title:
            typeof parsed.title === 'string' && parsed.title.trim().length > 0
              ? parsed.title
              : 'AI-generated quiz',
          questions: validatedQuestions,
          _modelConfigUsedFallback: geminiConfig.usedFallback,
        };
      }

      if (genType === 'flashcards') {
        const cards = validateFlashcardDrafts(
          parsed.cards,
          flashcardDraftCount(data?.count)
        );
        if (cards.length === 0) {
          throw new HttpsError(
            'internal',
            'The AI did not produce any usable cards. Try a more specific topic.'
          );
        }
        return {
          title: typeof parsed.title === 'string' ? parsed.title.trim() : '',
          cards,
          _modelConfigUsedFallback: geminiConfig.usedFallback,
        };
      }

      if (genType === 'mini-app' && miniAppResults) {
        const html = typeof parsed.html === 'string' ? parsed.html : '';
        return {
          title: typeof parsed.title === 'string' ? parsed.title : '',
          html,
          results: readGeneratedMiniAppResults(
            parsed,
            html,
            miniAppEditHtml ? miniAppResults : null
          ),
          _modelConfigUsedFallback: geminiConfig.usedFallback,
        };
      }

      if (templateLayout) {
        const layout = normalizeTemplateLayout(parsed, allowedWidgets);
        if (!layout) {
          throw new HttpsError(
            'internal',
            "AI couldn't generate any widgets for this description. Please try a more specific lesson plan."
          );
        }
        return {
          ...layout,
          _modelConfigUsedFallback: geminiConfig.usedFallback,
        };
      }

      return { ...parsed, _modelConfigUsedFallback: geminiConfig.usedFallback };
    } catch (error: unknown) {
      console.error('AI Generation Error Details:', safeErr(error));
      await ai.refundIfUnanswered();

      if (error instanceof HttpsError) throw error;

      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new HttpsError('internal', `AI generation failed: ${detail}`);
    }
  })
);

type VideoQuestionType = 'MC' | 'FIB' | 'MA';

interface VideoActivityRequestData {
  url: string;
  typeCounts?: Partial<Record<VideoQuestionType, number>>;
  questionCount?: number;
  durationSeconds?: number;
  source?: unknown;
}

export const VIDEO_IMPORT_AI_FEATURE_ID = 'video-import-ai';

export async function videoImportExtraCap(
  db: admin.firestore.Firestore
): Promise<AiExtraCap> {
  const snap = await db
    .collection('global_permissions')
    .doc(VIDEO_IMPORT_AI_FEATURE_ID)
    .get();
  const config = (snap.data() as GlobalPermission | undefined)?.config;
  const limit =
    config?.dailyLimitEnabled === false
      ? Number.POSITIVE_INFINITY
      : typeof config?.dailyLimit === 'number'
        ? config.dailyLimit
        : DEFAULT_DAILY_LIMIT;
  return {
    key: VIDEO_IMPORT_AI_FEATURE_ID,
    limit,
    message: `Daily limit for ${VIDEO_IMPORT_AI_FEATURE_ID} reached (${limit} per day). Please try again tomorrow.`,
  };
}

export async function videoImportSourceHonored(
  db: admin.firestore.Firestore,
  token: { email?: string; email_verified?: boolean },
  uid: string,
  source: unknown
): Promise<boolean> {
  if (source !== 'import') return false;
  try {
    const snap = await db
      .collection('global_permissions')
      .doc(VIDEO_IMPORT_AI_FEATURE_ID)
      .get();
    if (snap.exists) {
      await assertPermissionAllows(
        db,
        VIDEO_IMPORT_AI_FEATURE_ID,
        snap.data() as GlobalPermission,
        token,
        uid,
        {
          disabled: 'disabled',
          adminOnly: 'adminOnly',
          notBeta: 'notBeta',
          noAccess: 'noAccess',
        }
      );
    } else {
      await assertMissingDocAllows(
        db,
        VIDEO_IMPORT_AI_FEATURE_ID,
        token,
        uid,
        'noAccess'
      );
    }
    return true;
  } catch (error) {
    if (error instanceof HttpsError) return false;
    throw error;
  }
}

interface GeneratedVideoQuestion {
  text: string;
  timestamp: number;
  type: VideoQuestionType;
  correctAnswer: string;
  incorrectAnswers: string[];
  acceptableVariants?: string[];
  timeLimit: number;
}

interface GeneratedVideoActivity {
  title: string;
  questions: GeneratedVideoQuestion[];
  _modelConfigUsedFallback?: boolean;
}

const VIDEO_QUESTION_TYPES: VideoQuestionType[] = ['MC', 'FIB', 'MA'];
const QUIZ_QUESTION_TYPES: QuizGenType[] = [
  'MC',
  'FIB',
  'Matching',
  'Ordering',
  'MA',
];

const VIDEO_TYPE_LABEL: Record<VideoQuestionType, string> = {
  MC: 'Multiple Choice',
  FIB: 'Fill in the Blank',
  MA: 'Multi-Answer (select multiple)',
};

const QUIZ_TYPE_LABEL: Record<QuizGenType, string> = {
  MC: 'Multiple Choice',
  FIB: 'Fill in the Blank',
  Matching: 'Matching pairs',
  Ordering: 'Sequence ordering',
  MA: 'Multi-Answer (select multiple)',
};

interface NormalizedCounts<T extends string> {
  counts: Record<T, number>;
  total: number;
}

function normalizeTypeCounts<T extends string>(
  allowed: readonly T[],
  raw: Partial<Record<T, number>> | undefined
): NormalizedCounts<T> {
  const counts = {} as Record<T, number>;
  let total = 0;
  for (const t of allowed) {
    const n = Number(raw?.[t]);
    const clean = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    counts[t] = clean;
    total += clean;
  }
  return { counts, total };
}

function bufferedRequestCount(requested: number): number {
  if (requested <= 0) return 0;
  return Math.min(60, Math.ceil(requested * 1.3) + 2);
}

function legacyVideoTypeCountsFallback(
  typeCounts: Partial<Record<VideoQuestionType, number>> | undefined,
  questionCount: number | undefined
): Partial<Record<VideoQuestionType, number>> | undefined {
  const supplied = typeCounts ?? {};
  const hasAny = VIDEO_QUESTION_TYPES.some((t) => Number(supplied[t]) > 0);
  if (hasAny) return supplied;
  const legacy = Number(questionCount);
  if (Number.isFinite(legacy) && legacy > 0) {
    return { MC: Math.floor(legacy) };
  }
  return supplied;
}

function buildVideoActivityPrompt(
  counts: Record<VideoQuestionType, number>,
  total: number,
  bufferedTotal: number,
  durationSeconds: number | undefined
): string {
  const mixLines = VIDEO_QUESTION_TYPES.filter((t) => counts[t] > 0)
    .map((t) => `   - ${counts[t]} ${VIDEO_TYPE_LABEL[t]} ("${t}")`)
    .join('\n');

  const durationLine =
    durationSeconds && durationSeconds > 0
      ? `The video is exactly ${Math.floor(durationSeconds)} seconds long. Every "timestamp" you emit MUST be an integer between 0 and ${Math.floor(durationSeconds)} inclusive. NEVER invent timestamps beyond ${Math.floor(durationSeconds)}.`
      : 'Every "timestamp" you emit MUST be an integer second that falls within the actual video. Do not invent timestamps past the end of the video.';

  return `You are an expert teacher creating a video comprehension activity.
Watch the provided YouTube video and generate up to ${bufferedTotal} questions that check understanding of key concepts.

TARGET QUESTION MIX (the teacher requested ${total} questions total):
${mixLines}

CRITICAL RULES:
1. ${durationLine}
2. Each question's "timestamp" should sit AT or JUST AFTER the moment the answer is discussed, so students hear the explanation before being prompted.
3. Questions must be in ascending "timestamp" order.
4. Every question must be grounded in something actually said or shown in the video. Do not paraphrase generic facts that aren't covered.
5. Per-type shape (the "type" field decides which fields are required):
   - "MC": "correctAnswer" is the one correct option (string). "incorrectAnswers" MUST contain exactly 3 plausible-but-wrong distractor strings. Leave "acceptableVariants" empty.
   - "FIB": "correctAnswer" is the single canonical accepted answer (a short word or phrase students would type). "incorrectAnswers" MUST be an empty array. Optionally fill "acceptableVariants" with 0–3 additional accepted spellings/synonyms (e.g. ["color", "colour"]).
   - "MA": "correctAnswer" is a pipe-separated list of the correct selections, e.g. "option1|option2". "incorrectAnswers" contains 2–4 distractor options shown alongside. Leave "acceptableVariants" empty.
6. "timeLimit" should be 20–45 seconds (integer).
7. Aim for the requested type counts above. If you cannot find enough good content for a type, emit fewer of that type rather than padding with another type or fabricating content.
8. Return ONLY valid JSON matching the provided schema. No markdown fences, no commentary.`;
}

function buildQuizPrompt(
  counts: Record<QuizGenType, number>,
  total: number,
  bufferedTotal: number,
  userInput: string
): string {
  const mixLines = QUIZ_QUESTION_TYPES.filter((t) => counts[t] > 0)
    .map((t) => `   - ${counts[t]} ${QUIZ_TYPE_LABEL[t]} ("${t}")`)
    .join('\n');

  return `You are an expert teacher creating a classroom quiz.
Generate a quiz based on the topic or content provided within <topic> tags below. Produce up to ${bufferedTotal} questions to satisfy the requested mix (target ${total} total).

TARGET QUESTION MIX:
${mixLines}

Per-type shape (the "type" field decides which fields are required):
- "MC": "correctAnswer" is the one correct option. "incorrectAnswers" MUST contain exactly 3 plausible-but-wrong distractor strings.
- "FIB": "correctAnswer" is the single canonical accepted answer (short word or phrase). "incorrectAnswers" MUST be an empty array.
- "Matching": "correctAnswer" is a pipe-separated list of "term:definition" pairs, e.g. "Mars:fourth planet|Venus:second planet|Earth:third planet". Provide 3–6 pairs. "incorrectAnswers" MUST be an empty array.
- "Ordering": "correctAnswer" is a pipe-separated list of items in their correct sequence, e.g. "First|Second|Third|Fourth". Provide 3–6 items. "incorrectAnswers" MUST be an empty array.${
    counts.MA > 0
      ? `
- "MA": "correctAnswer" is a pipe-separated list of the correct selections, e.g. "option1|option2". "incorrectAnswers" contains 2–4 distractor options shown alongside.`
      : ''
  }

Other rules:
1. "timeLimit" should be 20–60 seconds depending on complexity (integer).
2. Questions should progress from easier to harder.
3. Aim for the requested type counts above. If you cannot find enough good content for a type, emit fewer of that type rather than padding with another type or fabricating content.
4. Return ONLY valid JSON matching the provided schema. No markdown fences, no commentary.

Topic/Content: <topic>${userInput}</topic>`;
}

function buildVideoActivityResponseSchema(): Schema {
  return {
    type: Type.OBJECT,
    required: ['title', 'questions'],
    properties: {
      title: { type: Type.STRING },
      questions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: [
            'text',
            'timestamp',
            'type',
            'correctAnswer',
            'incorrectAnswers',
            'timeLimit',
          ],
          properties: {
            text: { type: Type.STRING },
            timestamp: { type: Type.INTEGER },
            type: {
              type: Type.STRING,
              enum: ['MC', 'FIB', 'MA'],
            },
            correctAnswer: { type: Type.STRING },
            incorrectAnswers: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            acceptableVariants: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            timeLimit: { type: Type.INTEGER },
          },
        },
      },
    },
  };
}

function buildQuizResponseSchema(includeMultiAnswer = false): Schema {
  return {
    type: Type.OBJECT,
    required: ['title', 'questions'],
    properties: {
      title: { type: Type.STRING },
      questions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: [
            'text',
            'type',
            'correctAnswer',
            'incorrectAnswers',
            'timeLimit',
          ],
          properties: {
            text: { type: Type.STRING },
            type: {
              type: Type.STRING,
              enum: includeMultiAnswer
                ? ['MC', 'FIB', 'Matching', 'Ordering', 'MA']
                : ['MC', 'FIB', 'Matching', 'Ordering'],
            },
            correctAnswer: { type: Type.STRING },
            incorrectAnswers: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            timeLimit: { type: Type.INTEGER },
          },
        },
      },
    },
  };
}

export function validateAndBucketVideoQuestions(
  raw: unknown,
  counts: Record<VideoQuestionType, number>,
  durationSeconds: number | undefined
): GeneratedVideoQuestion[] {
  if (!Array.isArray(raw)) return [];
  const maxTs =
    durationSeconds && durationSeconds > 0
      ? Math.floor(durationSeconds)
      : Infinity;

  const buckets: Record<VideoQuestionType, GeneratedVideoQuestion[]> = {
    MC: [],
    FIB: [],
    MA: [],
  };

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const q = item as Record<string, unknown>;
    const type = q.type;
    if (type !== 'MC' && type !== 'FIB' && type !== 'MA') {
      continue;
    }
    const text = typeof q.text === 'string' ? q.text.trim() : '';
    if (!text) continue;
    const timestamp =
      typeof q.timestamp === 'number' ? Math.floor(q.timestamp) : NaN;
    if (!Number.isFinite(timestamp) || timestamp < 0 || timestamp > maxTs) {
      continue;
    }
    const correctAnswer =
      typeof q.correctAnswer === 'string' ? q.correctAnswer.trim() : '';
    if (!correctAnswer) continue;
    const incorrectAnswers = Array.isArray(q.incorrectAnswers)
      ? q.incorrectAnswers.filter(
          (a): a is string => typeof a === 'string' && a.trim().length > 0
        )
      : [];
    if (type === 'MC' && incorrectAnswers.length < 3) continue;
    if (type === 'MA' && !isValidOrderingList(correctAnswer, 2)) continue;
    if (type === 'MA' && incorrectAnswers.some((a) => a.includes('|'))) {
      continue;
    }
    if (type === 'MA' && incorrectAnswers.length < 2) continue;
    const timeLimitRaw =
      typeof q.timeLimit === 'number' ? Math.floor(q.timeLimit) : 30;
    const timeLimit =
      Number.isFinite(timeLimitRaw) && timeLimitRaw > 0 ? timeLimitRaw : 30;
    const acceptableVariants =
      type === 'FIB' && Array.isArray(q.acceptableVariants)
        ? q.acceptableVariants.filter(
            (a): a is string => typeof a === 'string' && a.trim().length > 0
          )
        : undefined;

    const validated: GeneratedVideoQuestion = {
      text,
      timestamp,
      type,
      correctAnswer,
      incorrectAnswers: type === 'FIB' ? [] : incorrectAnswers,
      timeLimit,
      ...(acceptableVariants && acceptableVariants.length > 0
        ? { acceptableVariants }
        : {}),
    };

    if (buckets[type].length < counts[type]) {
      buckets[type].push(validated);
    }
  }

  return [...buckets.MC, ...buckets.FIB, ...buckets.MA].sort(
    (a, b) => a.timestamp - b.timestamp
  );
}

function isValidOrderingList(value: string, minEntries: number): boolean {
  const parts = value.split('|').filter((p) => p.trim().length > 0);
  return parts.length >= minEntries;
}

function isValidMatchingList(value: string, minPairs: number): boolean {
  const parts = value.split('|').filter((p) => p.trim().length > 0);
  if (parts.length < minPairs) return false;
  return parts.every((pair) => {
    const colonIdx = pair.indexOf(':');
    if (colonIdx <= 0) return false;
    const term = pair.slice(0, colonIdx).trim();
    const def = pair.slice(colonIdx + 1).trim();
    return term.length > 0 && def.length > 0;
  });
}

interface ValidatedQuizQuestion {
  text: string;
  type: QuizGenType;
  correctAnswer: string;
  incorrectAnswers: string[];
  timeLimit: number;
}

export function validateAndBucketQuizQuestions(
  raw: unknown,
  counts: Partial<Record<QuizGenType, number>>
): ValidatedQuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const accepted: ValidatedQuizQuestion[] = [];
  const filled: Record<QuizGenType, number> = {
    MC: 0,
    FIB: 0,
    Matching: 0,
    Ordering: 0,
    MA: 0,
  };

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const q = item as Record<string, unknown>;
    const type = q.type;
    if (
      type !== 'MC' &&
      type !== 'FIB' &&
      type !== 'Matching' &&
      type !== 'Ordering' &&
      type !== 'MA'
    ) {
      continue;
    }
    if (filled[type] >= (counts[type] ?? 0)) continue;
    const text = typeof q.text === 'string' ? q.text.trim() : '';
    if (!text) continue;
    const correctAnswer =
      typeof q.correctAnswer === 'string' ? q.correctAnswer.trim() : '';
    if (!correctAnswer) continue;
    const incorrectAnswers = Array.isArray(q.incorrectAnswers)
      ? q.incorrectAnswers.filter(
          (a): a is string => typeof a === 'string' && a.trim().length > 0
        )
      : [];
    if (type === 'MC' && incorrectAnswers.length < 3) continue;
    if (type === 'Matching' && !isValidMatchingList(correctAnswer, 3)) {
      continue;
    }
    if (type === 'Ordering' && !isValidOrderingList(correctAnswer, 3)) {
      continue;
    }
    if (type === 'MA' && !isValidOrderingList(correctAnswer, 2)) continue;
    if (type === 'MA' && incorrectAnswers.some((a) => a.includes('|'))) {
      continue;
    }
    if (type === 'MA' && incorrectAnswers.length < 2) continue;
    const timeLimitRaw =
      typeof q.timeLimit === 'number' ? Math.floor(q.timeLimit) : 30;
    const timeLimit =
      Number.isFinite(timeLimitRaw) && timeLimitRaw > 0 ? timeLimitRaw : 30;

    accepted.push({
      text,
      type,
      correctAnswer,
      incorrectAnswers: type === 'MC' || type === 'MA' ? incorrectAnswers : [],
      timeLimit,
    });
    filled[type] += 1;
  }

  return accepted;
}

const MAX_YOUTUBE_URL_LENGTH = 2048;
const YOUTUBE_ID_RE =
  /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:embed\/|v\/|shorts\/|live\/|watch\?(?:[^&#\s]*&)*?v=))([A-Za-z0-9_-]{11})/;

export function extractYouTubeVideoId(url: unknown): string | undefined {
  if (typeof url !== 'string' || url.length > MAX_YOUTUBE_URL_LENGTH)
    return undefined;
  return YOUTUBE_ID_RE.exec(url)?.[1];
}

export const generateVideoActivity = onCall(
  {
    memory: '1GiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
  },
  withDistrictCaller(async (request): Promise<GeneratedVideoActivity> => {
    await assertViewAsAllowed(request, { outward: true });
    const data = request.data as VideoActivityRequestData;
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }

    const uid = request.auth.uid;
    const email = request.auth.token.email;

    if (!email) {
      throw new HttpsError(
        'invalid-argument',
        'User must have an email associated with their account.'
      );
    }

    await assertAiTeacherCaller(admin.firestore(), request.auth.token);

    const { url, typeCounts, questionCount, durationSeconds } = data;

    if (!url || typeof url !== 'string') {
      throw new HttpsError(
        'invalid-argument',
        'A valid YouTube URL is required.'
      );
    }

    const effectiveTypeCounts = legacyVideoTypeCountsFallback(
      typeCounts,
      questionCount
    );
    const { counts, total } = normalizeTypeCounts<VideoQuestionType>(
      VIDEO_QUESTION_TYPES,
      effectiveTypeCounts
    );
    if (total <= 0) {
      throw new HttpsError(
        'invalid-argument',
        'Select at least one question to generate.'
      );
    }
    const bufferedTotal = bufferedRequestCount(total);

    const videoId = extractYouTubeVideoId(url);

    if (!videoId) {
      throw new HttpsError(
        'invalid-argument',
        'Could not extract a video ID from the provided URL. Please paste a valid YouTube link.'
      );
    }

    const cleanDuration =
      typeof durationSeconds === 'number' &&
      Number.isFinite(durationSeconds) &&
      durationSeconds > 0
        ? Math.floor(durationSeconds)
        : undefined;

    const db = admin.firestore();

    const isAdmin = await resolveCallerIsAdminFor(db, request.auth.token, [
      'gemini-functions',
      'video-activity-ai',
    ]);

    const fromImport = isAdmin
      ? data.source === 'import'
      : await videoImportSourceHonored(
          db,
          request.auth.token,
          uid,
          data.source
        );
    const charge = isAdmin
      ? await recordAiUsage(
          db,
          request.auth.token,
          uid,
          'video-activity-ai',
          fromImport ? VIDEO_IMPORT_AI_FEATURE_ID : undefined
        )
      : await enforceAiFeatureAccess(
          db,
          request.auth.token,
          uid,
          'video-activity-ai',
          true,
          fromImport ? await videoImportExtraCap(db) : undefined
        );
    const ai = chargedAi(db, charge);

    const systemPrompt = buildVideoActivityPrompt(
      counts,
      total,
      bufferedTotal,
      cleanDuration
    );

    try {
      const result = await ai.generate({
        integration: 'video-activity',
        parts: [
          { text: systemPrompt },
          {
            fileData: {
              fileUri: `https://www.youtube.com/watch?v=${videoId}`,
              mimeType: 'video/mp4',
            },
          },
        ],
        responseMimeType: 'application/json',
        responseSchema: buildVideoActivityResponseSchema(),
      });

      const text = result.text;
      if (!text) throw new Error('Empty response from AI');

      const parsed = parseGeminiJson<{
        title?: unknown;
        questions?: unknown;
      }>(text);

      if (!parsed.title || typeof parsed.title !== 'string') {
        throw new Error('Invalid response structure from AI (missing title).');
      }

      const validatedQuestions = validateAndBucketVideoQuestions(
        parsed.questions,
        counts,
        cleanDuration
      );

      if (validatedQuestions.length === 0) {
        throw new Error(
          'The AI did not produce any usable questions for this video. Try a different video or adjust the question mix.'
        );
      }

      return {
        title: parsed.title,
        questions: validatedQuestions,
        _modelConfigUsedFallback: result.usedFallbackConfig,
      };
    } catch (error: unknown) {
      console.error('[generateVideoActivity] Gemini error:', safeErr(error));
      await ai.refundIfUnanswered();
      if (error instanceof HttpsError) throw error;
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new HttpsError('internal', `AI generation failed: ${detail}`);
    }
  })
);

interface AudioTranscriptionRequestData {
  url: string;
  typeCounts?: Partial<Record<VideoQuestionType, number>>;
  questionCount?: number;
  durationSeconds?: number;
}

interface AudioTranscriptionPermConfig {
  dailyLimit?: number;
  dailyLimitEnabled?: boolean;
  model?: string;
}

interface AudioTranscriptionPerm {
  enabled: boolean;
  accessLevel: 'admin' | 'beta' | 'public';
  betaUsers?: string[];
  minTier?: unknown;
  buildings?: unknown;
  config?: AudioTranscriptionPermConfig;
}

export const transcribeVideoWithGemini = onCall(
  {
    memory: '1GiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
  },
  withDistrictCaller(async (request): Promise<GeneratedVideoActivity> => {
    await assertViewAsAllowed(request, { outward: true });
    const data = request.data as AudioTranscriptionRequestData;
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }

    const uid = request.auth.uid;
    const email = request.auth.token.email;

    if (!email) {
      throw new HttpsError(
        'invalid-argument',
        'User must have an email associated with their account.'
      );
    }

    const db = admin.firestore();
    await assertAiTeacherCaller(db, request.auth.token);

    const permDoc = await db
      .collection('global_permissions')
      .doc('video-activity-audio-transcription')
      .get();

    if (!permDoc.exists) {
      throw new HttpsError(
        'permission-denied',
        'Gemini audio transcription is not enabled. An administrator must enable it in Feature Permissions.'
      );
    }

    const perm = permDoc.data() as AudioTranscriptionPerm;

    if (!perm.enabled) {
      throw new HttpsError(
        'permission-denied',
        'Gemini audio transcription is currently disabled.'
      );
    }

    const geminiDoc = await db
      .collection('global_permissions')
      .doc('gemini-functions')
      .get();
    if (geminiDoc.data()?.enabled === false) {
      throw new HttpsError(
        'permission-denied',
        'Gemini functions are currently disabled by an administrator.'
      );
    }

    const isAdmin = await resolveCallerIsAdminFor(db, request.auth.token, [
      'gemini-functions',
      'video-activity-audio-transcription',
    ]);

    if (!isAdmin) {
      if (geminiDoc.exists) {
        await assertPermissionAllows(
          db,
          'gemini-functions',
          geminiDoc.data() as GlobalPermission,
          request.auth.token,
          uid,
          {
            disabled:
              'Gemini functions are currently disabled by an administrator.',
            adminOnly:
              'Gemini functions are currently restricted to administrators.',
            notBeta: 'You do not have access to Gemini beta functions.',
            noAccess: 'You do not have access to Gemini functions.',
          }
        );
      }
      await assertPermissionAllows(
        db,
        'video-activity-audio-transcription',
        perm,
        request.auth.token,
        uid,
        {
          disabled: 'Gemini audio transcription is currently disabled.',
          adminOnly:
            'Gemini audio transcription is restricted to administrators.',
          notBeta: 'You do not have access to Gemini audio transcription.',
          noAccess: 'You do not have access to Gemini audio transcription.',
        }
      );
    }

    const { url, typeCounts, durationSeconds } = data;

    const { counts, total } = normalizeTypeCounts<VideoQuestionType>(
      VIDEO_QUESTION_TYPES,
      typeCounts
    );
    if (total <= 0) {
      throw new HttpsError(
        'invalid-argument',
        'Select at least one question to generate.'
      );
    }
    const bufferedTotal = bufferedRequestCount(total);

    const videoId = extractYouTubeVideoId(url);

    if (!videoId) {
      throw new HttpsError(
        'invalid-argument',
        'Could not extract a video ID from the provided URL.'
      );
    }

    const cleanDuration =
      typeof durationSeconds === 'number' &&
      Number.isFinite(durationSeconds) &&
      durationSeconds > 0
        ? Math.floor(durationSeconds)
        : undefined;

    let charge: AiUsageCharge;
    if (!isAdmin) {
      const today = new Date().toISOString().split('T')[0];
      const overallUsageRef = db.collection('ai_usage').doc(`${uid}_${today}`);
      const specificUsageRef = db
        .collection('ai_usage')
        .doc(`${uid}_video-activity-audio-transcription_${today}`);

      const isExternal = await isExternalCaller(db, request.auth.token);

      try {
        await db.runTransaction(async (transaction) => {
          const globalPermDoc = await transaction.get(
            db.collection('global_permissions').doc('gemini-functions')
          );
          const globalPerm = globalPermDoc.data() as
            GlobalPermission | undefined;
          const overallLimitEnabled =
            globalPerm?.config?.dailyLimitEnabled !== false;
          const overallLimit = pickOverallLimit(globalPerm?.config, isExternal);

          const overallUsageDoc = await transaction.get(overallUsageRef);
          const currentOverallUsage =
            (overallUsageDoc.data()?.count as number) || 0;

          if (overallLimitEnabled && currentOverallUsage >= overallLimit) {
            throw new HttpsError(
              'resource-exhausted',
              `Daily AI usage limit reached (${overallLimit} generations). Please try again tomorrow.`
            );
          }

          const specLimitEnabled = perm.config?.dailyLimitEnabled !== false;
          const specLimit = perm.config?.dailyLimit ?? 5;

          const specUsageDoc = await transaction.get(specificUsageRef);
          const currentSpecUsage = (specUsageDoc.data()?.count as number) || 0;

          if (specLimitEnabled && currentSpecUsage >= specLimit) {
            throw new HttpsError(
              'resource-exhausted',
              `Daily audio transcription limit reached (${specLimit} per day). Please try again tomorrow.`
            );
          }

          transaction.set(
            overallUsageRef,
            {
              count: currentOverallUsage + 1,
              email,
              lastUsed: admin.firestore.FieldValue.serverTimestamp(),
              ...usageDistrict(request.auth?.token ?? {}),
            },
            { merge: true }
          );

          transaction.set(
            specificUsageRef,
            {
              count: currentSpecUsage + 1,
              email,
              lastUsed: admin.firestore.FieldValue.serverTimestamp(),
              ...usageDistrict(request.auth?.token ?? {}),
            },
            { merge: true }
          );
        });
        charge = {
          docIds: [overallUsageRef.id, specificUsageRef.id],
          id: randomUUID(),
        };
      } catch (error) {
        if (error instanceof HttpsError) throw error;
        console.error('Transcription usage check error:', safeErr(error));
        throw new HttpsError(
          'internal',
          'Failed to verify audio transcription usage limits.'
        );
      }
    } else {
      charge = await recordAiUsage(
        db,
        request.auth.token,
        uid,
        'video-activity-audio-transcription'
      );
    }

    const ai = chargedAi(db, charge);
    const systemPrompt = buildVideoActivityPrompt(
      counts,
      total,
      bufferedTotal,
      cleanDuration
    );

    try {
      const result = await ai.generate({
        integration: 'video-transcription',
        legacyModel: perm.config?.model,
        parts: [
          { text: systemPrompt },
          {
            fileData: {
              fileUri: `https://www.youtube.com/watch?v=${videoId}`,
              mimeType: 'video/mp4',
            },
          },
        ],
        responseMimeType: 'application/json',
        responseSchema: buildVideoActivityResponseSchema(),
      });

      const text = result.text;
      if (!text) throw new Error('Empty response from AI');

      const parsed = parseGeminiJson<{
        title?: unknown;
        questions?: unknown;
      }>(text);

      if (!parsed.title || typeof parsed.title !== 'string') {
        throw new Error('Invalid response structure from AI (missing title).');
      }

      const validatedQuestions = validateAndBucketVideoQuestions(
        parsed.questions,
        counts,
        cleanDuration
      );

      if (validatedQuestions.length === 0) {
        throw new Error(
          'The AI did not produce any usable questions for this video. Try a different video or adjust the question mix.'
        );
      }

      return {
        title: parsed.title,
        questions: validatedQuestions,
      };
    } catch (error: unknown) {
      console.error(
        '[transcribeVideoWithGemini] Gemini error:',
        safeErr(error)
      );
      await ai.refundIfUnanswered();
      if (error instanceof HttpsError) throw error;
      const detail = error instanceof Error ? error.message : 'unknown error';
      const msg = `AI generation failed: ${detail}`;
      throw new HttpsError('internal', msg);
    }
  })
);

interface GuidedLearningStep {
  id: string;
  xPct: number;
  yPct: number;
  imageIndex?: number;
  label?: string;
  interactionType: string;
  showOverlay?: 'none' | 'popover' | 'tooltip' | 'banner';
  bannerTone?: 'blue' | 'red' | 'neutral';
  region?: { shape: string; wPct: number; hPct: number; cornerPct?: number };
  calloutBox?: { xPct: number; yPct: number; wPct: number; hPct: number };
  calloutTone?: string;
  cursor?: { hide?: boolean };
  text?: string;
  panZoomScale?: number;
  spotlightRadius?: number;
  question?: {
    type: string;
    text: string;
    choices?: string[];
    correctAnswer?: string;
    matchingPairs?: { left: string; right: string }[];
    sortingItems?: string[];
  };
  autoAdvanceDuration?: number;
}

interface GeneratedGuidedLearning {
  suggestedTitle: string;
  suggestedMode: string;
  steps: GuidedLearningStep[];
  _modelConfigUsedFallback?: boolean;
}

interface GuidedLearningImageInput {
  base64: string;
  mimeType: string;
  caption?: string;
}

export const generateGuidedLearning = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 180,
    cors: ALLOWED_ORIGINS,
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const data = request.data as {
      images?: GuidedLearningImageInput[];
      prompt?: string;
      imageBase64?: string;
      mimeType?: string;
    };
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError(
        'unauthenticated',
        'Must be authenticated to use this feature.'
      );
    }

    const userEmail = request.auth?.token.email;
    if (!userEmail) {
      throw new HttpsError(
        'invalid-argument',
        'Authenticated user must have an email address.'
      );
    }
    const db = admin.firestore();
    await assertAiTeacherCaller(db, request.auth?.token ?? {});

    const { prompt } = data;
    const images: GuidedLearningImageInput[] =
      Array.isArray(data.images) && data.images.length > 0
        ? data.images
        : data.imageBase64 && data.mimeType
          ? [{ base64: data.imageBase64, mimeType: data.mimeType }]
          : [];

    if (images.length === 0) {
      throw new HttpsError(
        'invalid-argument',
        'At least one image is required.'
      );
    }

    const MAX_IMAGES = 10;
    const MAX_TOTAL_RAW_BYTES = 20 * 1024 * 1024;
    if (images.length > MAX_IMAGES) {
      throw new HttpsError(
        'invalid-argument',
        `Too many images — please limit to ${MAX_IMAGES} per request.`
      );
    }

    let totalRawBytes = 0;
    for (const img of images) {
      if (!img.base64 || !img.mimeType) {
        throw new HttpsError(
          'invalid-argument',
          'Every image must include base64 data and mimeType.'
        );
      }
      totalRawBytes += Math.ceil((img.base64.length * 3) / 4);
    }
    if (totalRawBytes > MAX_TOTAL_RAW_BYTES) {
      throw new HttpsError(
        'invalid-argument',
        'Image payload is too large. Please use fewer or smaller images (under 20 MB total).'
      );
    }

    const token = request.auth?.token ?? {};
    const charge = (await resolveCallerIsAdminFor(db, token, [
      'gemini-functions',
      'guided-learning-ai',
    ]))
      ? await recordAiUsage(db, token, uid, 'guided-learning-ai')
      : await enforceAiFeatureAccess(
          db,
          token,
          uid,
          'guided-learning-ai',
          false
        );
    const ai = chargedAi(db, charge);

    try {
      const imageCount = images.length;
      const maxIndex = imageCount - 1;
      const systemInstruction = `You are an educational content creator helping teachers build interactive guided learning experiences.
Analyze the provided image(s) and generate a guided learning experience as a JSON object.

Return ONLY valid JSON with this exact structure:
{
  "suggestedTitle": "string",
  "suggestedMode": "structured" | "guided" | "explore",
  "steps": [
    {
      "id": "unique-string",
      "xPct": number (0-100, centre of the target),
      "yPct": number (0-100, centre of the target),
      "label": "string (1-4 words naming the target)",
      "interactionType": "text-popover" | "tooltip" | "pan-zoom" | "spotlight" | "pan-zoom-spotlight" | "question",
      "imageIndex": number (0-based index into the provided images, 0..${maxIndex}),
      "region": { "shape": "rect" | "ellipse", "wPct": number, "hPct": number, "cornerPct": number (rect only, 0-50, optional) } (optional),
      "showOverlay": "none" | "popover" | "tooltip" | "banner" (for pan-zoom, spotlight, pan-zoom-spotlight),
      "bannerTone": "blue" | "red" | "neutral" (only with showOverlay "banner"),
      "text": "string",
      "panZoomScale": number (1.5-4, for pan-zoom and pan-zoom-spotlight),
      "spotlightRadius": number (5-40, for spotlight and pan-zoom-spotlight without a region),
      "calloutBox": { "xPct": number, "yPct": number, "wPct": number, "hPct": number } (optional),
      "calloutTone": "light" | "accent" (optional),
      "cursor": { "hide": true } (optional, steps with no target),
      "question": {
        "type": "multiple-choice" | "matching" | "sorting",
        "text": "string",
        "choices": ["string"] (MC: the correct answer + 2-3 incorrect, similar length),
        "correctAnswer": "string (MC: must match one choice)",
        "matchingPairs": [{"left": "string", "right": "string"}],
        "sortingItems": ["string"] (in correct order)
      }
    }
  ]
}

Guidelines:
- You have been given ${imageCount} image${imageCount === 1 ? '' : 's'} (imageIndex ${imageCount === 1 ? '0' : `0..${maxIndex}`}).
- Each step's imageIndex MUST be the 0-based position of the image it refers to.
- Distribute steps across the images in a pedagogically meaningful order; do not cluster everything on image 0 unless only one image was provided.
- Respect any per-image notes the teacher provided (sent as text before each image).
- Create 4-8 meaningful steps per image that guide learners through the content (scale total step count with image count, cap at ~${Math.min(24, imageCount * 6)}).
- All coordinates are percentages of the referenced image (0-100), measured from its top-left corner.

Targets:
- Give every step that points at one part of the image a "region" that tightly covers that part: a "rect" for buttons, labels, boxes and table cells, an "ellipse" for round or organic shapes. xPct/yPct is the region's centre and wPct/hPct its size, so xPct ± wPct/2 and yPct ± hPct/2 must stay within 0-100. The region is what the learner clicks, and the spotlight and zoom follow its shape.
- Question steps and steps about the whole image have no region: put xPct/yPct on an empty part of the image and set "cursor": { "hide": true }.

Interaction choice:
- A control or part the learner should find or click: "spotlight" with "showOverlay": "tooltip" and a region.
- A small detail on a large image: "pan-zoom" with panZoomScale 2-3, or "pan-zoom-spotlight" when the surroundings distract.
- A concept that belongs to one area: "text-popover" with a region. A note about a wide area such as a column or panel: "tooltip".
- A warning or must-read rule: a spotlight or pan-zoom step with "showOverlay": "banner" and "bannerTone" "red" for danger, "blue" for information or "neutral". The banner text is one short sentence.
- Check understanding with question steps placed after the steps that teach the answer. Include at least 1 question step. Matching and sorting need 3-5 items.

Callouts:
- Leave out calloutBox and calloutTone on most steps; automatic placement keeps the callout off the target.
- Use a calloutBox only for a callout that should sit in a specific empty area, such as a margin beside a diagram. xPct/yPct is its top-left corner and wPct/hPct its size, and it must not cover the step's region. It applies only to text-popover and tooltip steps, and to a "popover" or "tooltip" overlay.
- calloutTone "light" (white card) or "accent" (blue card) only when the default dark card would clash with the image.

Writing:
- label: 1-4 words naming the thing ("Nucleus", "Save button"). It is also read aloud to screen reader users, so it must make sense on its own.
- text: 1-2 sentences, 25 words at most, one idea per step. Imperative voice for actions ("Click Save."), declarative for concepts ("The nucleus stores DNA.").
- Wrap the one key term a step teaches in **double asterisks**, at most once per step. No other markup, lists, headings or line breaks.
- No filler: no "Let's", "Simply", "Just", "Great!", "Notice how", "dive in", "explore", "journey", rhetorical questions, exclamation points or em-dashes. Do not welcome, congratulate or summarize.
- Make content educational and age-appropriate.`;

      const userPromptHeader = prompt
        ? `Additional instructions: ${sanitizePrompt(prompt)}`
        : 'Analyze the image(s) below and create an engaging guided learning experience.';

      const parts: AiPart[] = [{ text: userPromptHeader }];

      images.forEach((img, index) => {
        const caption = img.caption ? sanitizePrompt(img.caption) : '';
        const header = caption
          ? `Image ${index} notes: ${caption}`
          : `Image ${index}:`;
        parts.push({ text: header });
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64,
          },
        });
      });

      const response = await ai.generate({
        integration: 'guided-learning',
        parts,
        systemInstruction,
        responseMimeType: 'application/json',
      });

      const rawText = response.text;
      const parsed = parseGeminiJson<GeneratedGuidedLearning>(rawText);

      if (
        !parsed.suggestedTitle ||
        !Array.isArray(parsed.steps) ||
        parsed.steps.length === 0
      ) {
        throw new Error('Invalid response structure from AI');
      }

      parsed.steps = parsed.steps.map((step, i) => ({
        ...step,
        id: step.id || `step-${i + 1}-${Date.now()}`,
        imageIndex:
          typeof step.imageIndex === 'number' &&
          step.imageIndex >= 0 &&
          step.imageIndex <= maxIndex
            ? step.imageIndex
            : 0,
      }));

      return {
        ...parsed,
        _modelConfigUsedFallback: response.usedFallbackConfig,
      };
    } catch (error: unknown) {
      await ai.refundIfUnanswered();
      if (error instanceof HttpsError) throw error;
      console.error('[generateGuidedLearning] Gemini error:', safeErr(error));
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new HttpsError('internal', `AI generation failed: ${detail}`);
    }
  })
);

export const draftGuidedLearningStepTextV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 180,
    cors: ALLOWED_ORIGINS,
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth?.uid) {
      throw new HttpsError(
        'unauthenticated',
        'Must be authenticated to use this feature.'
      );
    }
    const db = admin.firestore();
    await assertAiTeacherCaller(db, request.auth.token);
    const parsedRequest = parseStepTextRequest(request.data);
    const { uid, token } = request.auth;
    const charge = (await resolveCallerIsAdminFor(db, token, [
      'gemini-functions',
      'guided-learning-ai',
    ]))
      ? await recordAiUsage(db, token, uid, 'guided-learning-ai')
      : await enforceAiFeatureAccess(
          db,
          token,
          uid,
          'guided-learning-ai',
          false
        );
    const ai = chargedAi(db, charge);
    try {
      const response = await ai.generate({
        integration: 'guided-learning-step-text',
        parts: buildStepTextParts(parsedRequest),
        systemInstruction: STEP_TEXT_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
      });
      return {
        steps: clampStepTextResponse(
          parseGeminiJson<unknown>(response.text),
          parsedRequest.steps.length
        ),
      };
    } catch (error: unknown) {
      await ai.refundIfUnanswered();
      if (error instanceof HttpsError) throw error;
      console.error(
        '[draftGuidedLearningStepTextV1] Gemini error:',
        safeErr(error)
      );
      const detail = error instanceof Error ? error.message : 'unknown error';
      throw new HttpsError('internal', `AI drafting failed: ${detail}`);
    }
  })
);
