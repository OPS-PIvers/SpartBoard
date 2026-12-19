import { HttpsError } from 'firebase-functions/v2/https';
import type * as admin from './firebaseAdmin';
import type { GoogleGenAIOptions } from '@google/genai';
import { normalizeModelName } from './shared';
import { normalizeAiModelId } from './aiModels';
import { isAiIntegrationId, type AiIntegrationId } from './aiIntegrations';
import { parseIntegrationLimits, type AiIntegrationLimits } from './aiLimits';
import { safeErr } from './safeLog';

export const DEFAULT_ADVANCED_MODEL = 'gemini-3.7-flash';
export const DEFAULT_STANDARD_MODEL = 'gemini-3.5-flash-lite';

export const VERTEX_LOCATION = 'global';

export function vertexClientOptions(): GoogleGenAIOptions {
  const project =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    projectIdFromFirebaseConfig();
  if (!project) {
    console.error(
      'CRITICAL: no Cloud project id in the environment (checked GCLOUD_PROJECT, ' +
        'GOOGLE_CLOUD_PROJECT, FIREBASE_CONFIG.projectId); cannot reach Vertex AI'
    );
    throw new HttpsError('internal', 'AI service is not configured.');
  }
  return { vertexai: true, project, location: VERTEX_LOCATION };
}

export function projectIdFromFirebaseConfig(): string {
  try {
    const parsed = JSON.parse(process.env.FIREBASE_CONFIG || '{}') as {
      projectId?: unknown;
    };
    return typeof parsed.projectId === 'string' ? parsed.projectId : '';
  } catch {
    return '';
  }
}

export interface AiModelConfig {
  advancedModel: string;
  standardModel: string;
  integrationModels: Partial<Record<AiIntegrationId, string>>;
  allowedModels?: readonly string[];
  integrationLimits: Partial<Record<AiIntegrationId, AiIntegrationLimits>>;
  usedFallback: boolean;
}

interface StoredConfig {
  advancedModel?: unknown;
  standardModel?: unknown;
  integrationModels?: unknown;
  allowedModels?: unknown;
  integrationLimits?: unknown;
}

const READ_CACHE_TTL_MS = 5 * 60 * 1000;
let cached: { value: AiModelConfig; cachedAt: number } | null = null;

export function resetAiModelConfigCache(): void {
  cached = null;
}

export function parseIntegrationModels(
  raw: unknown,
  allowedRaw: unknown
): Partial<Record<AiIntegrationId, string>> {
  if (!raw || typeof raw !== 'object') return {};
  const allowed = Array.isArray(allowedRaw)
    ? new Set(allowedRaw.map(normalizeAiModelId).filter(Boolean))
    : null;
  const out: Partial<Record<AiIntegrationId, string>> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const model = normalizeAiModelId(value);
    if (!isAiIntegrationId(id) || !model) continue;
    if (allowed && !allowed.has(model)) continue;
    out[id] = model;
  }
  return out;
}

export async function getAiModelConfig(
  db: admin.firestore.Firestore
): Promise<AiModelConfig> {
  const now = Date.now();
  if (cached && now - cached.cachedAt < READ_CACHE_TTL_MS) return cached.value;
  try {
    const doc = await db
      .collection('global_permissions')
      .doc('gemini-functions')
      .get();
    const cfg = (doc.data()?.config ?? {}) as StoredConfig;
    const value: AiModelConfig = {
      advancedModel:
        normalizeModelName(cfg.advancedModel) ?? DEFAULT_ADVANCED_MODEL,
      standardModel:
        normalizeModelName(cfg.standardModel) ?? DEFAULT_STANDARD_MODEL,
      integrationModels: parseIntegrationModels(
        cfg.integrationModels,
        cfg.allowedModels
      ),
      integrationLimits: parseIntegrationLimits(cfg.integrationLimits),
      ...(Array.isArray(cfg.allowedModels)
        ? {
            allowedModels: cfg.allowedModels
              .map(normalizeAiModelId)
              .filter((m): m is string => !!m),
          }
        : {}),
      usedFallback: false,
    };
    cached = { value, cachedAt: now };
    return value;
  } catch (error) {
    console.warn(
      'Failed to read AI model config from Firestore; using defaults.',
      safeErr(error)
    );
    return {
      advancedModel: DEFAULT_ADVANCED_MODEL,
      standardModel: DEFAULT_STANDARD_MODEL,
      integrationModels: {},
      integrationLimits: {},
      usedFallback: true,
    };
  }
}

export async function getGeminiModelConfig(
  db: admin.firestore.Firestore
): Promise<{
  advancedModel: string;
  standardModel: string;
  usedFallback: boolean;
}> {
  const { advancedModel, standardModel, usedFallback } =
    await getAiModelConfig(db);
  return { advancedModel, standardModel, usedFallback };
}
