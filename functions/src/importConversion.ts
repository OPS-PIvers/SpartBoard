// Import's AI Conversions callable: Flashcards, Activity Wall prompt and Board from a Source (docs/plans/IMPORT.md D8, D10, D11, D28).
import './functionsInit';
import { ANTHROPIC_API_KEY } from './secrets';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { withDistrictCaller } from './districtScope';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  enforceAiFeatureAccess,
  isExternalCaller,
  recordAiUsage,
  refundAiUsage,
  resolveCallerIsAdminFor,
  type AiExtraCap,
  type AiUsageCharge,
} from './aiGeneration';
import { importAiAccess, type ImportAiAccess } from './importSettings';
import { isExcludedFrom } from './permissionExclusion';
import { assertViewAsAllowed } from './viewAsGuard';
import { generateAi } from './aiRouter';
import { getAiModelConfig } from './aiModelConfig';
import { maxInputCharsFor } from './aiLimits';
import { readAllowedWidgets } from './boardTemplateLayout';
import { isDistrictStaffToken } from './districtStaff';
import {
  buildConversionPrompt,
  CONVERSION_INTEGRATION,
  fitSourceText,
  parseActivityWallResponse,
  parseBoardResponse,
  parseConversionRequest,
  parseFlashcardsResponse,
  parseRubricResponse,
  type ConversionRequest,
  type ConversionResult,
} from './importConversionAi';
import type { AiIntegrationId } from './aiIntegrations';
import { safeErr } from './safeLog';

type Firestore = admin.firestore.Firestore;
type Token = {
  email?: string;
  email_verified?: boolean;
  studentRole?: unknown;
  pinLogin?: unknown;
};

/** The preview flag that gates Import; AI Conversions are metered under it too. */
export const UNIVERSAL_IMPORT_FEATURE_ID = 'universal-import';
/** Rubric reading has its own preview flag, since it is also offered outside Import (the Library page). */
export const RUBRIC_AI_IMPORT_FEATURE_ID = 'rubric-ai-import';
/** The flag that grants and meters each target. */
export const conversionFeatureId = (target: ConversionRequest['target']) =>
  target === 'rubric'
    ? RUBRIC_AI_IMPORT_FEATURE_ID
    : UNIVERSAL_IMPORT_FEATURE_ID;
/** Mirrors config/importConversion.ts: the org-wide AI Conversion kill switch. */
export const IMPORT_CONVERSION_SETTINGS_DOC = 'import_conversion';

export interface ConversionDeps {
  db: Firestore;
  /** This widget's AI switch and daily limit (`admin_settings/import_conversion`). */
  aiAccess: (
    target: ConversionRequest['target'],
    token: Token
  ) => Promise<ImportAiAccess>;
  isAdmin: (token: Token, featureId: string) => Promise<boolean>;
  /** Neither `gemini-functions` nor the target's flag is switched off. */
  flagsOn: (featureId: string) => Promise<boolean>;
  /** Board only: the Magic Layout (`dashboard-layout`) flag lets this caller in. */
  layoutAllowed: (
    token: Token,
    uid: string,
    isAdmin: boolean
  ) => Promise<boolean>;
  isStaff: (token: Token) => Promise<boolean>;
  /** Non-admins: the target's flag grants this caller, by the same rules as Send. */
  granted: (token: Token, uid: string, featureId: string) => Promise<boolean>;
  charge: (
    token: Token,
    uid: string,
    cap: AiExtraCap,
    featureId: string
  ) => Promise<AiUsageCharge>;
  refund: (charge: AiUsageCharge) => Promise<void>;
  record: (
    token: Token,
    uid: string,
    key: string,
    featureId: string
  ) => Promise<AiUsageCharge>;
  maxInputChars: (integration: AiIntegrationId) => Promise<number>;
  generate: (
    integration: AiIntegrationId,
    prompt: ReturnType<typeof buildConversionPrompt>
  ) => Promise<string>;
}

/** The widget's AI switch, staff, then the flag and quota, then one model call; a failed call refunds its charge. */
export async function runConversion(
  req: ConversionRequest,
  uid: string,
  token: Token,
  deps: ConversionDeps
): Promise<ConversionResult> {
  const access = await deps.aiAccess(req.target, token);
  if (!access.on) {
    throw new HttpsError(
      'failed-precondition',
      'AI conversion is turned off by an administrator.'
    );
  }
  const featureId = conversionFeatureId(req.target);
  const isAdmin = await deps.isAdmin(token, featureId);
  if (isAdmin && !(await deps.flagsOn(featureId))) {
    throw new HttpsError(
      'permission-denied',
      'Import with AI is turned off by an administrator.'
    );
  }
  if (!isAdmin && !(await deps.isStaff(token))) {
    throw new HttpsError(
      'permission-denied',
      'Only district staff can import with AI.'
    );
  }
  if (!isAdmin && !(await deps.granted(token, uid, featureId))) {
    throw new HttpsError(
      'permission-denied',
      'Import is not turned on for your account.'
    );
  }
  // Checked before the charge, so a bad widget list costs nothing.
  const allowed =
    req.target === 'board' ? readAllowedWidgets(req.allowedWidgets) : null;
  if (
    req.target === 'board' &&
    !(await deps.layoutAllowed(token, uid, isAdmin))
  ) {
    throw new HttpsError(
      'permission-denied',
      'Building boards with AI is turned off by an administrator.'
    );
  }
  const integration = CONVERSION_INTEGRATION[req.target];
  const charge = isAdmin
    ? await deps.record(token, uid, access.usageKey, featureId)
    : await deps.charge(
        token,
        uid,
        {
          key: access.usageKey,
          limit: access.limit,
          message: access.limitMessage,
        },
        featureId
      );
  let modelReplied = false;
  try {
    const fitted = fitSourceText(
      req.source.text,
      await deps.maxInputChars(integration)
    );
    const source = { ...req.source, text: fitted.text };
    const text = await deps.generate(
      integration,
      buildConversionPrompt({ ...req, source }, allowed)
    );
    modelReplied = true;
    const truncated = fitted.truncated || req.clipped;
    switch (req.target) {
      case 'flashcards':
        return {
          target: 'flashcards',
          ...parseFlashcardsResponse(text, source),
          truncated,
        };
      case 'activityWall':
        return {
          target: 'activityWall',
          ...parseActivityWallResponse(text, source),
          truncated,
        };
      case 'board':
        return {
          target: 'board',
          ...parseBoardResponse(text, source, allowed),
          truncated,
        };
      case 'rubric':
        return {
          target: 'rubric',
          ...parseRubricResponse(text, source),
          truncated,
        };
    }
  } catch (error) {
    // A billed reply stays charged even when unusable; a failure before or in the call refunds.
    const billed = modelReplied || error instanceof BilledReplyError;
    if (!billed && charge.docIds.length > 0) {
      await deps.refund(charge).catch(() => undefined);
    }
    if (error instanceof HttpsError) throw error;
    console.error('[importConvertV1] failed:', safeErr(error));
    throw new HttpsError(
      'internal',
      'The AI could not convert this. Try again.'
    );
  }
}

/** Admins skip the quota, but a flag switched off still stops them. */
export async function importFlagsOn(
  db: Firestore,
  featureId: string = UNIVERSAL_IMPORT_FEATURE_ID
): Promise<boolean> {
  const flags = await Promise.all(
    ['gemini-functions', featureId].map((id) =>
      db.collection('global_permissions').doc(id).get()
    )
  );
  return flags.every((d) => d.data()?.enabled !== false);
}

const verifiedEmail = (token: Token): string | null =>
  token.email_verified === true && token.email
    ? token.email.toLowerCase()
    : null;

/** The Magic Layout flag for this caller: open when no doc is saved, as its default is public. */
export async function layoutFlagAllows(
  db: Firestore,
  token: Token,
  uid: string,
  isAdmin: boolean
): Promise<boolean> {
  const perm = (
    await db.collection('global_permissions').doc('dashboard-layout').get()
  ).data();
  if (!perm) return true;
  if (perm.enabled === false) return false;
  if (isExcludedFrom(perm, verifiedEmail(token))) return false;
  if (isAdmin) return true;
  const { isGlobalFeatureGranted } = await import('./featureGrant');
  return isGlobalFeatureGranted(
    db,
    'dashboard-layout',
    verifiedEmail(token),
    uid
  );
}

/** The model replied and was billed, but the reply can't be used. */
export class BilledReplyError extends Error {}

function defaultDeps(): ConversionDeps {
  const db = admin.firestore();
  return {
    db,
    aiAccess: async (target, token) => {
      const [settings, flag, external] = await Promise.all([
        db
          .collection('admin_settings')
          .doc(IMPORT_CONVERSION_SETTINGS_DOC)
          .get(),
        db
          .collection('global_permissions')
          .doc(UNIVERSAL_IMPORT_FEATURE_ID)
          .get(),
        isExternalCaller(db, token),
      ]);
      const config = (
        flag.data() as
          | {
              config?: {
                dailyLimit?: unknown;
                externalDailyLimit?: unknown;
                dailyLimitEnabled?: unknown;
              };
            }
          | undefined
      )?.config;
      return importAiAccess(settings.data(), target, config?.dailyLimit, {
        external,
        externalDailyLimit: config?.externalDailyLimit,
        dailyLimitEnabled: config?.dailyLimitEnabled,
      });
    },
    isAdmin: (token, featureId) =>
      resolveCallerIsAdminFor(db, token, ['gemini-functions', featureId]),
    flagsOn: (featureId) => importFlagsOn(db, featureId),
    layoutAllowed: (token, uid, isAdmin) =>
      layoutFlagAllows(db, token, uid, isAdmin),
    isStaff: (token) => isDistrictStaffToken(db, token),
    granted: async (token, uid, featureId) => {
      const { isGlobalFeatureGranted } = await import('./featureGrant');
      return isGlobalFeatureGranted(db, featureId, verifiedEmail(token), uid);
    },
    // Each widget's own limit replaces the old Import anything limit.
    charge: (token, uid, cap, featureId) =>
      enforceAiFeatureAccess(db, token, uid, featureId, false, cap, true, true),
    refund: (charge) => refundAiUsage(db, charge),
    record: (token, uid, key, featureId) =>
      recordAiUsage(db, token, uid, featureId, key),
    maxInputChars: async (integration) =>
      maxInputCharsFor(
        integration,
        (await getAiModelConfig(db)).integrationLimits
      ),
    generate: async (integration, prompt) => {
      const result = await generateAi(db, {
        integration,
        parts: [
          { text: prompt.userText },
          ...(prompt.file ? [{ inlineData: prompt.file }] : []),
        ],
        systemInstruction: prompt.systemInstruction,
        responseMimeType: 'application/json',
        ...(prompt.responseSchema
          ? { responseSchema: prompt.responseSchema }
          : {}),
        temperature: 0.2,
        claudeTimeoutMs: 180_000,
      });
      if (result.stopped !== 'complete') {
        throw new BilledReplyError(
          `${result.model} stopped early: ${result.finishReason}`
        );
      }
      if (!result.text)
        throw new BilledReplyError('Empty response from the AI model.');
      return result.text;
    },
  };
}

export const importConvertV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    return runConversion(
      parseConversionRequest(request.data),
      request.auth.uid,
      request.auth.token,
      defaultDeps()
    );
  })
);
