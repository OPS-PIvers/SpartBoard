import type * as admin from './firebaseAdmin';
import { widgetPermissionType } from './shared/widgetPermissionType';
import { isLiveAdmin } from './authz';
import { canonicalizeBuildingIdsServer } from './buildingIds';
import { normalizeEmailDomain, resolveOrgIdForDomain } from './classlinkShared';
import {
  packageAllowsFeature,
  packageAllowsWidget,
} from './shared/districtPackages';
import { resolveCallerPackage, teacherCaller } from './districtScope';
import { districtSettingAllows } from './districtSettings';
import { missingDocAccess } from './featureMissingDoc';
import { isExcludedFrom } from './permissionExclusion';
import { inRollout } from './shared/rolloutBucket';
import { INTERNAL_TIER_DOMAINS, TIER_RANK } from './userTierServer';

type Firestore = admin.firestore.Firestore;

export function meetsMinTierServer(tier: string, minTier: unknown): boolean {
  if (typeof minTier !== 'string' || !minTier) return true;
  return (TIER_RANK[tier] ?? 0) >= (TIER_RANK[minTier] ?? 0);
}

export async function loadTeacherBuildings(
  db: Firestore,
  teacherUid: string
): Promise<string[]> {
  if (!teacherUid) return [];
  const snap = await db
    .doc(`users/${teacherUid}/userProfile/profile`)
    .get()
    .catch(() => null);
  const raw: unknown = snap?.data()?.selectedBuildings;
  return Array.isArray(raw) ? canonicalizeBuildingIdsServer(raw) : [];
}

export async function deriveTeacherTier(
  db: Firestore,
  teacherEmail: string
): Promise<string> {
  const domain = teacherEmail.split('@')[1] ?? '';
  if (domain && INTERNAL_TIER_DOMAINS.includes(domain)) return 'internal';
  const domainWithAt = normalizeEmailDomain(teacherEmail);
  if (!domainWithAt) return 'free';
  const orgId = await resolveOrgIdForDomain(db, domainWithAt).catch(() => null);
  if (!orgId) return 'free';
  const member = await db
    .doc(`organizations/${orgId}/members/${teacherEmail}`)
    .get()
    .catch(() => null);
  return member?.exists ? 'org' : 'free';
}

export async function isBetaTeacher(
  db: Firestore,
  betaUsers: readonly unknown[],
  emailLower: string
): Promise<boolean> {
  if (!emailLower) return false;
  const listHas = (list: unknown): boolean =>
    Array.isArray(list) &&
    list.some((e) => typeof e === 'string' && e.toLowerCase() === emailLower);
  if (listHas(betaUsers)) return true;
  const roles = await db
    .doc('admin_settings/user_roles')
    .get()
    .catch(() => null);
  if (roles?.exists && listHas(roles.get('betaTeachers'))) return true;
  const domain = normalizeEmailDomain(emailLower);
  const orgId = domain
    ? await resolveOrgIdForDomain(db, domain).catch(() => null)
    : null;
  if (!orgId) return false;
  const member = await db
    .doc(`organizations/${orgId}/members/${emailLower}`)
    .get()
    .catch(() => null);
  const roleId: unknown = member?.exists ? member.get('roleId') : null;
  return typeof roleId === 'string' && roleId.trim() === 'super_admin';
}

export async function isGlobalFeatureGranted(
  db: Firestore,
  featureId: string,
  teacherEmail: string | null,
  teacherUid: string
): Promise<boolean> {
  const email = (teacherEmail ?? '').toLowerCase();
  const caller = teacherCaller(email, teacherUid);
  const pkg = await resolveCallerPackage(db, caller);
  if (!packageAllowsFeature(pkg, featureId)) return false;
  if (!(await districtSettingAllows(db, caller, 'feature', featureId)))
    return false;
  const snap = await db.collection('global_permissions').doc(featureId).get();
  const isAdmin = async (): Promise<boolean> =>
    !!email && (await isLiveAdmin(db, email));
  if (!snap.exists) {
    const access = missingDocAccess(featureId);
    if (access.audience === 'nobody') return false;
    if (await isAdmin()) return true;
    if (access.audience === 'admins') return false;
    return permissionAudienceAllows(
      db,
      { minTier: access.minTier },
      email,
      teacherUid
    );
  }
  const data = snap.data() ?? {};
  if (data.enabled !== true) return false;
  if (isExcludedFrom(data, email)) return false;
  if (await isAdmin()) return true;
  if (!(await accessLevelAllows(db, data, email, featureId))) return false;
  return permissionAudienceAllows(db, data, email, teacherUid);
}

export async function accessLevelAllows(
  db: Firestore,
  perm: {
    accessLevel?: unknown;
    betaUsers?: unknown;
    rolloutPercent?: unknown;
  },
  teacherEmail: string,
  featureId: string
): Promise<boolean> {
  if (perm.accessLevel === 'public')
    return rolloutAllows(db, featureId, perm, teacherEmail);
  if (perm.accessLevel !== 'beta' || !teacherEmail) return false;
  const betaUsers = Array.isArray(perm.betaUsers) ? perm.betaUsers : [];
  return isBetaTeacher(db, betaUsers, teacherEmail.toLowerCase());
}

export async function rolloutAllows(
  db: Firestore,
  featureId: string,
  perm: { rolloutPercent?: unknown; betaUsers?: unknown },
  teacherEmail: string
): Promise<boolean> {
  if (inRollout(featureId, teacherEmail, perm.rolloutPercent)) return true;
  if (!teacherEmail) return false;
  const betaUsers = Array.isArray(perm.betaUsers) ? perm.betaUsers : [];
  return isBetaTeacher(db, betaUsers, teacherEmail.toLowerCase());
}

export async function permissionAudienceAllows(
  db: Firestore,
  perm: { minTier?: unknown; buildings?: unknown },
  teacherEmail: string,
  teacherUid: string
): Promise<boolean> {
  if (perm.minTier !== undefined && perm.minTier !== null) {
    const tier = teacherEmail
      ? await deriveTeacherTier(db, teacherEmail.toLowerCase())
      : 'free';
    if (!meetsMinTierServer(tier, perm.minTier)) return false;
  }
  if (Array.isArray(perm.buildings) && perm.buildings.length > 0) {
    const allowed = new Set(canonicalizeBuildingIdsServer(perm.buildings));
    const selected = await loadTeacherBuildings(db, teacherUid);
    if (!selected.some((b) => allowed.has(b))) return false;
  }
  return true;
}

export async function isWidgetGranted(
  db: Firestore,
  widgetType: string,
  teacherEmail: string | null,
  teacherUid: string
): Promise<boolean> {
  const email = (teacherEmail ?? '').toLowerCase();
  const caller = teacherCaller(email, teacherUid);
  const pkg = await resolveCallerPackage(db, caller);
  if (!packageAllowsWidget(pkg, widgetType)) return false;
  const gateType = widgetPermissionType(widgetType);
  if (!(await districtSettingAllows(db, caller, 'widget', gateType)))
    return false;
  const [snap, isAdmin] = await Promise.all([
    db.collection('feature_permissions').doc(gateType).get(),
    email ? isLiveAdmin(db, email) : false,
  ]);
  if (!snap.exists) {
    if (isAdmin) return true;
    const { WIDGET_CONFIG_RUNTIME } =
      await import('./mcp/widgetConfigRuntime.gen');
    if (WIDGET_CONFIG_RUNTIME.accessLevels[gateType] === 'admin') return false;
    const minTier = WIDGET_CONFIG_RUNTIME.minTiers[gateType];
    return permissionAudienceAllows(db, { minTier }, email, teacherUid);
  }
  const data = snap.data() ?? {};
  if (data.enabled !== true) return false;
  if (isExcludedFrom(data, email)) return false;
  if (isAdmin) return true;
  if (data.accessLevel === 'beta') {
    const betaUsers = Array.isArray(data.betaUsers) ? data.betaUsers : [];
    if (!(await isBetaTeacher(db, betaUsers, email))) return false;
  } else if (data.accessLevel !== 'public') {
    return false;
  }
  return permissionAudienceAllows(
    db,
    { minTier: data.minTier, buildings: data.buildings },
    email,
    teacherUid
  );
}
