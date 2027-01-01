import type * as admin from '../firebaseAdmin';
import { widgetPermissionType } from '../shared/widgetPermissionType';
import { isLiveAdmin } from '../authz';
import { canonicalizeBuildingIdsServer } from '../buildingIds';
import { isExcludedFrom } from '../permissionExclusion';
import {
  packageAllowsWidget,
  type DistrictPackage,
} from '../shared/districtPackages';
import { WIDGET_CONFIG_RUNTIME } from './widgetConfigRuntime.gen';
import { WIDGET_TYPE_LIST } from './widgetTypeList';
import {
  checkWidgetSettings,
  hasWidgetSchema,
  loadWidgetSchemas,
} from './widgetConfigValidator';
import { isRecord } from '../utils/guards';
import { AUTO_TEXT_SIZE, newNoteUsesAutoText } from '../shared/noteAutoText';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export interface WidgetAccessContext {
  db: Firestore;
  uid: string;
  email: string;
  isAdmin: boolean;
  featurePermissions: Doc[];
  selectedBuildings: string[];
  savedWidgetConfigs: Record<string, Doc>;
  materialsPreferences?: Doc;
  timeToolStartSeconds?: number;
  cache?: {
    previews?: Map<string, Promise<boolean>>;
    tier?: Promise<string>;
    beta?: Map<string, Promise<boolean>>;
    pkg?: Promise<DistrictPackage | null>;
  };
}

export async function loadWidgetAccessContext(
  db: Firestore,
  uid: string,
  email: string
): Promise<WidgetAccessContext> {
  const lower = email.toLowerCase();
  const [isAdmin, perms, profile] = await Promise.all([
    lower ? isLiveAdmin(db, lower) : false,
    db.collection('feature_permissions').get(),
    db.doc(`users/${uid}/userProfile/profile`).get(),
  ]);
  const data = profile.data() ?? {};
  const rawBuildings: unknown = data.selectedBuildings;
  const rawSaved: unknown = data.savedWidgetConfigs;
  const rawMaterials: unknown = data.materialsPreferences;
  return {
    db,
    uid,
    email: lower,
    isAdmin,
    featurePermissions: perms.docs.map((d) => d.data()),
    selectedBuildings: Array.isArray(rawBuildings)
      ? canonicalizeBuildingIdsServer(rawBuildings)
      : [],
    savedWidgetConfigs: isRecord(rawSaved)
      ? (Object.fromEntries(
          Object.entries(rawSaved).filter(([, v]) => isRecord(v))
        ) as Record<string, Doc>)
      : {},
    ...(isRecord(rawMaterials) ? { materialsPreferences: rawMaterials } : {}),
    ...(typeof data.timeToolStartSeconds === 'number'
      ? { timeToolStartSeconds: data.timeToolStartSeconds }
      : {}),
  };
}

export type WidgetAccess =
  | { ok: true }
  | {
      ok: false;
      reason: 'unknown' | 'disabled' | 'no-access';
      message: string;
    };

export async function canUseWidget(
  ctx: WidgetAccessContext,
  type: string
): Promise<WidgetAccess> {
  await loadWidgetSchemas();
  if (!WIDGET_TYPE_LIST.includes(type) || !hasWidgetSchema(type))
    return {
      ok: false,
      reason: 'unknown',
      message: `"${type}" is not a widget teachers can add to a board`,
    };
  const noAccess: WidgetAccess = {
    ok: false,
    reason: 'no-access',
    message: `This teacher doesn't have the "${type}" widget`,
  };
  const archive = await import('../featureGrant');
  if (
    type === 'routineGuide' &&
    !(await archive.isGlobalFeatureGranted(
      ctx.db,
      'routine-guide',
      ctx.email,
      ctx.uid
    ))
  )
    return noAccess;
  const cache = (ctx.cache ??= {});
  const scope = await import('../districtScope');
  const caller = scope.teacherCaller(ctx.email, ctx.uid);
  const pkg = await (cache.pkg ??= scope.resolveCallerPackage(ctx.db, caller));
  if (!packageAllowsWidget(pkg, type))
    return {
      ok: false,
      reason: 'no-access',
      message: `The "${type}" widget isn't in this district's Spartboard package`,
    };
  const gateType = widgetPermissionType(type);
  const settings = await import('../districtSettings');
  if (
    !(await settings.districtSettingAllows(ctx.db, caller, 'widget', gateType))
  )
    return {
      ok: false,
      reason: 'no-access',
      message: `The "${type}" widget is off in this district's Spartboard settings`,
    };
  const tier = () =>
    (cache.tier ??= ctx.email
      ? archive.deriveTeacherTier(ctx.db, ctx.email)
      : Promise.resolve('free'));
  const perm = ctx.featurePermissions.find((p) => p.widgetType === gateType);
  if (!perm) {
    if (ctx.isAdmin) return { ok: true };
    if (WIDGET_CONFIG_RUNTIME.accessLevels[gateType] === 'admin')
      return noAccess;
    return archive.meetsMinTierServer(
      await tier(),
      WIDGET_CONFIG_RUNTIME.minTiers[gateType]
    )
      ? { ok: true }
      : noAccess;
  }
  if (perm.enabled !== true)
    return {
      ok: false,
      reason: 'disabled',
      message: `The "${type}" widget is turned off in this district`,
    };
  if (isExcludedFrom(perm, ctx.email)) return noAccess;
  if (ctx.isAdmin) return { ok: true };
  if (perm.accessLevel === 'beta') {
    const betaUsers = Array.isArray(perm.betaUsers) ? perm.betaUsers : [];
    const beta = (cache.beta ??= new Map());
    if (!beta.has(type))
      beta.set(type, archive.isBetaTeacher(ctx.db, betaUsers, ctx.email));
    if (!(await beta.get(type))) return noAccess;
  } else if (perm.accessLevel !== 'public') {
    return noAccess;
  }
  if (
    perm.minTier !== undefined &&
    perm.minTier !== null &&
    !archive.meetsMinTierServer(await tier(), perm.minTier)
  )
    return noAccess;
  if (Array.isArray(perm.buildings) && perm.buildings.length > 0) {
    const allowed = new Set(canonicalizeBuildingIdsServer(perm.buildings));
    if (!ctx.selectedBuildings.some((b) => allowed.has(b))) return noAccess;
  }
  return { ok: true };
}

async function previewOn(
  ctx: WidgetAccessContext,
  feature: 'note-auto-text' | 'board-arranging'
): Promise<boolean> {
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  const previews = ((ctx.cache ??= {}).previews ??= new Map<
    string,
    Promise<boolean>
  >());
  const known = previews.get(feature);
  if (known) return known;
  const granted = isGlobalFeatureGranted(ctx.db, feature, ctx.email, ctx.uid);
  previews.set(feature, granted);
  return granted;
}

export const canAutoSizeNotes = (ctx: WidgetAccessContext) =>
  previewOn(ctx, 'note-auto-text');

export const canArrangeBoards = (ctx: WidgetAccessContext) =>
  previewOn(ctx, 'board-arranging');

export interface WidgetConfigSources {
  buildingDefaults?: Doc;
  savedAppearance?: Doc;
  materialsPreferences?: Doc;
  timerStartSeconds?: number;
  autoNoteText?: boolean;
}

export function widgetConfigSources(
  ctx: Pick<
    WidgetAccessContext,
    | 'featurePermissions'
    | 'selectedBuildings'
    | 'savedWidgetConfigs'
    | 'materialsPreferences'
    | 'timeToolStartSeconds'
  >,
  type: string
): WidgetConfigSources {
  return {
    buildingDefaults: WIDGET_CONFIG_RUNTIME.getAdminBuildingConfig(
      type,
      ctx.featurePermissions,
      ctx.selectedBuildings
    ),
    savedAppearance: ctx.savedWidgetConfigs[type],
    ...(type === 'materials' && ctx.materialsPreferences
      ? { materialsPreferences: ctx.materialsPreferences }
      : {}),
    ...(type === 'time-tool' && ctx.timeToolStartSeconds
      ? { timerStartSeconds: ctx.timeToolStartSeconds }
      : {}),
  };
}

export type BuiltWidgetConfig =
  { ok: true; config: Doc } | { ok: false; errors: string[] };

const fixedNoteSize = (claude: Doc, config: Doc): Doc =>
  'fontSize' in claude &&
  !('textSizePreset' in claude) &&
  config.textSizePreset === AUTO_TEXT_SIZE
    ? { ...config, textSizePreset: 'medium' }
    : config;

const noteTextLayer = (claude: Doc, sources: WidgetConfigSources): Doc =>
  sources.autoNoteText &&
  newNoteUsesAutoText(
    [sources.buildingDefaults, sources.savedAppearance],
    claude
  )
    ? { ...claude, textSizePreset: AUTO_TEXT_SIZE }
    : claude;

export function reconcile(type: string, claude: Doc, config: Doc): Doc {
  if (type === 'text') return fixedNoteSize(claude, config);
  if (type !== 'time-tool') return config;
  const touchesTimer = 'duration' in claude || 'mode' in claude;
  if (!touchesTimer || 'elapsedTime' in claude) return config;
  const duration = typeof config.duration === 'number' ? config.duration : 0;
  return {
    ...config,
    elapsedTime: config.mode === 'stopwatch' ? 0 : duration,
    isRunning: false,
    startTime: null,
  };
}

export function buildWidgetConfig(
  type: string,
  claudeSettings: unknown,
  sources: WidgetConfigSources = {}
): BuiltWidgetConfig {
  const checked = checkWidgetSettings(type, claudeSettings);
  if (!checked.ok) return checked;
  const merged = WIDGET_CONFIG_RUNTIME.mergeWidgetConfig(
    WIDGET_CONFIG_RUNTIME.defaults[type]?.config,
    type === 'time-tool'
      ? WIDGET_CONFIG_RUNTIME.fitTimeToolClock(
          WIDGET_CONFIG_RUNTIME.withTimerStartSeconds(
            sources.buildingDefaults,
            sources.timerStartSeconds ?? 0
          )
        )
      : sources.buildingDefaults,
    sources.savedAppearance,
    type === 'materials'
      ? {
          ...WIDGET_CONFIG_RUNTIME.seedMaterialsConfig(
            sources.materialsPreferences
          ),
          ...checked.settings,
        }
      : type === 'text'
        ? noteTextLayer(checked.settings, sources)
        : checked.settings
  );
  return {
    ok: true,
    config: structuredClone(reconcile(type, checked.settings, merged)),
  };
}
