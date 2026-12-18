import type * as admin from '../firebaseAdmin';
import { isLiveAdmin } from '../authz';
import { canonicalizeBuildingIdsServer } from '../buildingIds';
import { isExcludedFrom } from '../permissionExclusion';
import { packageAllowsWidget, type DistrictPackage } from '../districtPackages';
import { WIDGET_CONFIG_RUNTIME } from './widgetConfigRuntime.gen';
import { WIDGET_TYPE_LIST } from './widgetTypeList';
import {
  checkWidgetSettings,
  hasWidgetSchema,
  loadWidgetSchemas,
} from './widgetConfigValidator';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const isObject = (value: unknown): value is Doc =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const APPEARANCE_KEYS: ReadonlySet<string> = new Set(
  WIDGET_CONFIG_RUNTIME.appearanceKeys
);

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
    savedWidgetConfigs: isObject(rawSaved)
      ? (Object.fromEntries(
          Object.entries(rawSaved).filter(([, v]) => isObject(v))
        ) as Record<string, Doc>)
      : {},
    ...(isObject(rawMaterials) ? { materialsPreferences: rawMaterials } : {}),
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
      message: `The "${type}" widget isn't in this district's SpartBoard package`,
    };
  const settings = await import('../districtSettings');
  if (!(await settings.districtSettingAllows(ctx.db, caller, 'widget', type)))
    return {
      ok: false,
      reason: 'no-access',
      message: `The "${type}" widget is off in this district's SpartBoard settings`,
    };
  const tier = () =>
    (cache.tier ??= ctx.email
      ? archive.deriveTeacherTier(ctx.db, ctx.email)
      : Promise.resolve('free'));
  const perm = ctx.featurePermissions.find((p) => p.widgetType === type);
  if (!perm) {
    if (ctx.isAdmin) return { ok: true };
    if (WIDGET_CONFIG_RUNTIME.accessLevels[type] === 'admin') return noAccess;
    return archive.meetsMinTierServer(
      await tier(),
      WIDGET_CONFIG_RUNTIME.minTiers[type]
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

export interface WidgetConfigSources {
  buildingDefaults?: Doc;
  savedAppearance?: Doc;
  materialsPreferences?: Doc;
  timerStartSeconds?: number;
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

export function reconcile(type: string, claude: Doc, config: Doc): Doc {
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
      : checked.settings
  );
  return {
    ok: true,
    config: structuredClone(reconcile(type, checked.settings, merged)),
  };
}
