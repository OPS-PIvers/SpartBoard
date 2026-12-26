import { PageSkeleton } from '@/components/common/PageSkeleton';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  Building2,
  LayoutGrid,
  Globe,
  School,
  Shield,
  Users as UsersIcon,
  GraduationCap,
  ChevronLeft,
  FlaskConical,
  KeyRound,
  Copy,
  Check,
  ShieldAlert,
  Palette,
} from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type { Toast } from '@/types';
import { isSuperAdminActor } from '@/utils/superAdmin';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { openViewAsTab, type ViewAsPage } from '@/utils/viewAsOpener';
import { useAllPresetSubEmails } from '@/hooks/usePresetSubEmails';
import { useOrganizations } from '@/hooks/useOrganizations';
import { useOrganization } from '@/hooks/useOrganization';
import { useOrgBuildings } from '@/hooks/useOrgBuildings';
import { useOrgDomains } from '@/hooks/useOrgDomains';
import { useOrgRoles } from '@/hooks/useOrgRoles';
import { useOrgMembers, type DeleteUserResponse } from '@/hooks/useOrgMembers';
import { useTestClasses } from '@/hooks/useTestClasses';
import type {
  ActorRole,
  BuildingRecord,
  DomainRecord,
  OrgRecord,
  RoleRecord,
  UserRecord,
} from '@/types/organization';
import { withDerivedUserCounts } from './lib/buildingUserCounts';
import { resolveActorBuildingIds } from './lib/actorBuildingScope';
import { filterVisibleSections } from './lib/sectionVisibility';
import { withoutProtectedMembers } from './lib/protectedMembers';
import { AllOrganizationsView } from './views/AllOrganizationsView';
import { OverviewView } from './views/OverviewView';
import { DomainsView } from './views/DomainsView';
import { BuildingsView } from './views/BuildingsView';
import { RolesView } from './views/RolesView';
import { UsersView } from './views/UsersView';
import { StudentPageView } from './views/StudentPageView';
import { TestClassesView } from './views/TestClassesView';
import { MediaReviewSection } from './views/MediaReviewView';
import { AppSettingsView } from './views/AppSettingsView';
import { Btn, Confirm, LocalModal, OrgLogoTile } from './components/primitives';
import { copyText } from '@/utils/copyText';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { Spinner } from '@/components/common/Spinner';

type SectionId =
  | 'orgs'
  | 'overview'
  | 'domains'
  | 'buildings'
  | 'roles'
  | 'users'
  | 'student'
  | 'testClasses'
  | 'mediaReview'
  | 'app';

interface SectionDef {
  id: SectionId;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  superOnly?: boolean;
  domainAdminOnly?: boolean;
  operatorOnly?: boolean;
  districtSublabel?: string;
}

const SECTIONS: SectionDef[] = [
  {
    id: 'orgs',
    label: 'All organizations',
    sublabel: 'Every district on the platform.',
    icon: Building2,
    superOnly: true,
  },
  {
    id: 'overview',
    label: 'Overview',
    sublabel: 'Org-level settings, plan & AI toggle.',
    districtSublabel: 'District name, short code and primary admin.',
    icon: LayoutGrid,
  },
  {
    id: 'domains',
    label: 'Sign-in domains',
    sublabel: 'Email domains + SSO.',
    icon: Globe,
    domainAdminOnly: true,
  },
  {
    id: 'buildings',
    label: 'Buildings',
    sublabel: 'Schools and sites.',
    icon: School,
  },
  {
    id: 'roles',
    label: 'Roles & perms',
    sublabel: 'Capability matrix.',
    icon: Shield,
    domainAdminOnly: true,
  },
  {
    id: 'users',
    label: 'Users',
    sublabel: 'Invite, assign, deactivate.',
    icon: UsersIcon,
  },
  {
    id: 'student',
    label: 'Student page',
    sublabel: 'What students see.',
    icon: GraduationCap,
    domainAdminOnly: true,
  },
  {
    id: 'testClasses',
    label: 'Test classes',
    sublabel: 'Mock classes for PII-free SSO testing.',
    icon: FlaskConical,
    domainAdminOnly: true,
    operatorOnly: true,
  },
  {
    id: 'mediaReview',
    label: 'Student media',
    sublabel: 'Review & delete recorded responses.',
    icon: ShieldAlert,
    domainAdminOnly: true,
    operatorOnly: true,
  },
  {
    id: 'app',
    label: 'App-wide',
    sublabel: 'Logo and admin edits.',
    icon: Palette,
    domainAdminOnly: true,
    operatorOnly: true,
  },
];

const STORAGE_KEY = 'adm.section';

const resolveActorRole = (
  superAdmin: boolean,
  legacyIsAdmin: boolean | null,
  memberRoleId: string | null
): ActorRole => {
  if (superAdmin) return 'super_admin';
  if (memberRoleId === 'domain_admin') return 'domain_admin';
  if (memberRoleId === 'building_admin') return 'building_admin';
  if (memberRoleId) return 'building_admin';
  if (legacyIsAdmin) return 'domain_admin';
  return 'building_admin';
};

export const OrganizationPanel: React.FC = () => {
  const {
    isAdmin,
    user,
    orgId: authOrgId,
    roleId: memberRoleId,
    buildingIds: memberBuildingIds,
    canAccessFeature,
  } = useAuth();
  const isSuperAdmin = isSuperAdminActor(user?.email, memberRoleId, authOrgId);
  const actorRole = resolveActorRole(isSuperAdmin, isAdmin, memberRoleId);
  const otherDistrict =
    !isSuperAdmin && authOrgId !== null && authOrgId !== OPERATOR_ORG_ID;

  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const activeOrgId = selectedOrgId ?? authOrgId;

  const defaultSection: SectionId = isSuperAdmin ? 'orgs' : 'overview';
  const [section, setSection] = useState<SectionId>(() => {
    if (typeof window === 'undefined') return defaultSection;
    const stored = window.localStorage.getItem(STORAGE_KEY) as SectionId | null;
    if (stored && SECTIONS.some((s) => s.id === stored)) return stored;
    return defaultSection;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, section);
    }
  }, [section]);

  const visibleSections = useMemo(
    () => filterVisibleSections(SECTIONS, actorRole, otherDistrict),
    [actorRole, otherDistrict]
  );

  const effectiveSection: SectionId = visibleSections.some(
    (s) => s.id === section
  )
    ? section
    : (visibleSections[0]?.id ?? 'overview');

  if (section !== effectiveSection) {
    setSection(effectiveSection);
  }

  const orgScopedOrgId = effectiveSection === 'orgs' ? null : activeOrgId;
  const isMembershipHydrating =
    !isSuperAdmin && Boolean(user) && authOrgId === null;
  const {
    organizations,
    loading: orgsLoading,
    createOrg,
    archiveOrganization,
  } = useOrganizations();
  const {
    organization: activeOrg,
    loading: orgLoadingRaw,
    updateOrg,
    archiveOrg,
  } = useOrganization(orgScopedOrgId);
  const {
    buildings,
    loading: buildingsLoadingRaw,
    addBuilding,
    updateBuilding,
    removeBuilding,
  } = useOrgBuildings(orgScopedOrgId);
  const {
    domains,
    loading: domainsLoadingRaw,
    addDomain,
    removeDomain,
  } = useOrgDomains(orgScopedOrgId);
  const {
    roles,
    loading: rolesLoadingRaw,
    saveRoles,
    resetRoles,
  } = useOrgRoles(orgScopedOrgId);
  const {
    users,
    loading: usersLoadingRaw,
    activityPartial,
    updateMember,
    bulkUpdateMembers,
    removeMembers,
    deleteUserAccount,
    inviteMembers,
    bulkInviteMembers,
    resendInvite,
    resetPassword,
  } = useOrgMembers(orgScopedOrgId);
  const {
    testClasses,
    loading: testClassesLoadingRaw,
    addTestClass,
    updateTestClass,
    removeTestClass,
  } = useTestClasses(orgScopedOrgId);
  const orgLoading = orgLoadingRaw || isMembershipHydrating;
  const buildingsLoading = buildingsLoadingRaw || isMembershipHydrating;
  const domainsLoading = domainsLoadingRaw || isMembershipHydrating;
  const rolesLoading = rolesLoadingRaw || isMembershipHydrating;
  const usersLoading = usersLoadingRaw || isMembershipHydrating;
  const testClassesLoading = testClassesLoadingRaw || isMembershipHydrating;

  const manualResetUrlRef = useRef<string | null>(null);
  const getManualResetUrl = useCallback(() => manualResetUrlRef.current, []);
  const [manualResetEmail, setManualResetEmail] = useState<string | null>(null);
  const closeManualResetLink = () => {
    manualResetUrlRef.current = null;
    setManualResetEmail(null);
  };
  const [deleteTarget, setDeleteTarget] = useState<{
    email: string;
    preflight: DeleteUserResponse | null;
  } | null>(null);
  const [deletePhase, setDeletePhase] = useState<
    'idle' | 'preflight' | 'deleting'
  >('idle');
  const { addToast } = useDashboard();
  const showToast = (message: string, type: Toast['type'] = 'info') =>
    addToast(message, type);

  const writesEnabled = canAccessFeature('org-admin-writes');
  const comingSoon = (label: string) =>
    showToast(`${label} — coming soon`, 'info');

  const run = (
    label: string,
    task: () => Promise<void>,
    successMsg?: string
  ) => {
    task()
      .then(() => {
        if (successMsg) showToast(successMsg, 'success');
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`${label} failed: ${msg}`, 'error');
      });
  };

  const handleCreateOrg = (o: Partial<OrgRecord>) => {
    if (!writesEnabled) return comingSoon('Create organization');
    run('Create organization', () => createOrg(o), `Created "${o.name ?? ''}"`);
  };
  const handleUpdateOrg = (patch: Partial<OrgRecord>) => {
    if (!writesEnabled) return comingSoon('Organization edits');
    run('Update organization', () => updateOrg(patch));
  };
  const handleArchiveOrg = (targetOrgId: string) => {
    if (!writesEnabled) return comingSoon('Archive organization');
    if (targetOrgId !== activeOrgId) {
      console.warn(
        '[OrganizationPanel] Archive skipped: targetOrgId mismatch',
        { targetOrgId, activeOrgId }
      );
      return;
    }
    run('Archive organization', archiveOrg, 'Organization archived');
  };
  const handleArchiveListedOrg = (targetOrgId: string) => {
    if (!writesEnabled) return comingSoon('Archive organization');
    run(
      'Archive organization',
      () => archiveOrganization(targetOrgId),
      'Organization archived'
    );
  };
  const handleAddBuilding = (b: Partial<BuildingRecord>) => {
    run('Add building', () => addBuilding(b), `Added "${b.name ?? ''}"`);
  };
  const handleUpdateBuilding = (id: string, patch: Partial<BuildingRecord>) => {
    run('Update building', () => updateBuilding(id, patch));
  };
  const handleRemoveBuilding = (id: string) => {
    run('Remove building', () => removeBuilding(id), 'Building removed');
  };
  const handleAddDomain = (d: Partial<DomainRecord>) => {
    if (!writesEnabled) return comingSoon('Add domain');
    run('Add domain', () => addDomain(d), `Added ${d.domain ?? 'domain'}`);
  };
  const handleRemoveDomain = (id: string) => {
    if (!writesEnabled) return comingSoon('Remove domain');
    run('Remove domain', () => removeDomain(id), 'Domain removed');
  };
  const handleSaveRoles = (working: RoleRecord[]) => {
    if (!writesEnabled) return comingSoon('Save roles');
    run(
      'Save roles',
      () => saveRoles(working, { canEditSystemRoles: isSuperAdmin }),
      'Roles saved'
    );
  };
  const handleResetRoles = () => {
    if (!writesEnabled) return comingSoon('Reset roles');
    run('Reset roles', resetRoles, 'Roles reset to defaults');
  };
  const handleUpdateUser = (id: string, patch: Partial<UserRecord>) => {
    if (!writesEnabled) return comingSoon('Update user');
    run('Update user', () => updateMember(id, patch));
  };
  const withoutSuperAdmins = (ids: string[]) =>
    withoutProtectedMembers(ids, users, actorRole);
  const withoutSelf = (ids: string[]) =>
    actorRole === 'super_admin'
      ? ids
      : ids.filter((id) => id !== user?.email?.toLowerCase());
  const handleBulkUpdateUsers = (ids: string[], patch: Partial<UserRecord>) => {
    if (!writesEnabled) return comingSoon('Bulk update users');
    const targetIds =
      'role' in patch || 'status' in patch
        ? withoutSelf(withoutSuperAdmins(ids))
        : ids;
    run(
      'Bulk update users',
      () => bulkUpdateMembers(targetIds, patch),
      `Updated ${targetIds.length} users`
    );
  };
  const handleRemoveUsers = (ids: string[]) => {
    if (!writesEnabled) return comingSoon('Remove users');
    const targetIds = withoutSuperAdmins(ids);
    run(
      'Remove users',
      () => removeMembers(targetIds),
      `Removed ${targetIds.length} users from the organization`
    );
  };

  const handleViewAs = (email: string, page: ViewAsPage = 'teacher') => {
    openViewAsTab(email, page).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`View as failed: ${msg}`, 'error');
    });
  };
  const handleViewAsSub = (email: string) => handleViewAs(email, 'subs');
  const viewAsSubEnabled = isSuperAdmin;
  const presetSubEmails = useAllPresetSubEmails(viewAsSubEnabled);

  const handleDeleteUserAccount = (email: string) => {
    if (!writesEnabled) return comingSoon('Delete user account');
    setDeleteTarget({ email, preflight: null });
    setDeletePhase('preflight');
    deleteUserAccount(email, { dryRun: true })
      // Only fill in the dialog the admin still has open — cancelling during
      // the scan must not silently reopen it.
      .then((preflight) =>
        setDeleteTarget((cur) =>
          cur && cur.email === email ? { email, preflight } : cur
        )
      )
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Could not check ${email}: ${msg}`, 'error');
        setDeleteTarget(null);
      })
      .finally(() => setDeletePhase('idle'));
  };

  const handleConfirmDelete = () => {
    const target = deleteTarget;
    if (!target) return;
    setDeletePhase('deleting');
    deleteUserAccount(target.email, { dryRun: false })
      .then((res) => {
        if (!res.deleted) {
          showToast(
            `${target.email} still has ${res.blockers.length} linked item(s) — reassign them first.`,
            'error'
          );
          setDeleteTarget({ email: target.email, preflight: res });
          return;
        }
        const preserved = res.summary.quizSessionsPreserved;
        showToast(
          preserved > 0
            ? `Deleted ${target.email}. ${preserved} student quiz session(s) preserved.`
            : `Deleted ${target.email} and all of their data.`,
          'success'
        );
        setDeleteTarget(null);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Delete failed: ${msg}`, 'error');
      })
      .finally(() => setDeletePhase('idle'));
  };
  const handleInviteSuccess = async (
    invitations: Array<{
      email: string;
      claimUrl: string;
      status: string;
    }>,
    errors: Array<{ email: string; reason: string }>
  ) => {
    const created = invitations.filter((r) => r.status === 'created');
    const skipped = invitations.filter((r) => r.status !== 'created');

    if (created.length === 1 && created[0]) {
      await copyLinkWithToast(created[0].claimUrl, showToast, {
        success: `Invite link copied for ${created[0].email}. Paste it into your email or chat.`,
        failure: `Invite created for ${created[0].email}. Link: ${created[0].claimUrl}`,
        failureType: 'success',
      });
    } else if (created.length > 1) {
      showToast(
        `Created ${created.length} invites. Copy each link from the users list.`,
        'success'
      );
    }
    if (skipped.length > 0) {
      const count = (status: string) =>
        skipped.filter((r) => r.status === status).length;
      const reasons = [
        { n: count('already_active'), label: 'already active' },
        { n: count('already_invited'), label: 'already invited' },
        { n: count('already_inactive'), label: 'deactivated' },
      ]
        .filter(({ n }) => n > 0)
        .map(({ n, label }) => `${n} ${label}`);
      showToast(
        reasons.length > 0
          ? `${skipped.length} skipped: ${reasons.join(', ')}.`
          : `${skipped.length} invite(s) skipped.`,
        'info'
      );
    }
    if (errors.length > 0) {
      showToast(
        `${errors.length} invite(s) failed: ${errors[0]?.reason ?? 'unknown'}`,
        'error'
      );
    }
  };

  const handleInvite = (
    emails: string[],
    role: string,
    bids: string[],
    message?: string
  ) => {
    if (!writesEnabled) return comingSoon('Invite users');
    inviteMembers(emails, role, bids, message)
      .then((response) =>
        handleInviteSuccess(response.invitations, response.errors)
      )
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Invite failed: ${msg}`, 'error');
      });
  };

  const handleBulkInvite = (
    intents: Array<{
      email: string;
      roleId: string;
      buildingIds: string[];
      name?: string;
    }>
  ) => {
    if (!writesEnabled) return comingSoon('Bulk import users');
    if (intents.length === 0) {
      showToast('No valid rows in the CSV.', 'info');
      return;
    }
    bulkInviteMembers(intents)
      .then((response) =>
        handleInviteSuccess(response.invitations, response.errors)
      )
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Bulk invite failed: ${msg}`, 'error');
      });
  };
  const handleAddTestClass = (input: {
    classId?: string;
    title: string;
    subject?: string;
    memberEmails: string;
  }) => {
    if (!writesEnabled) return comingSoon('Create test class');
    run(
      'Create test class',
      () => addTestClass(input),
      `Created "${input.title}"`
    );
  };
  const handleUpdateTestClass = (
    id: string,
    patch: { title?: string; subject?: string; memberEmails?: string }
  ) => {
    if (!writesEnabled) return comingSoon('Update test class');
    run('Update test class', () => updateTestClass(id, patch));
  };
  const handleRemoveTestClass = (id: string) => {
    if (!writesEnabled) return comingSoon('Delete test class');
    run('Delete test class', () => removeTestClass(id), 'Test class deleted');
  };

  const handleResendInvite = (target: UserRecord) => {
    if (!writesEnabled) return comingSoon('Resend invite');
    resendInvite(target.email)
      .then((response) =>
        handleInviteSuccess(response.invitations, response.errors)
      )
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Resend failed: ${msg}`, 'error');
      });
  };

  const handleResetPassword = (target: UserRecord) => {
    if (!writesEnabled) return comingSoon('Reset password');
    resetPassword(target.email)
      .then((response) => {
        if (response.resetUrl) {
          manualResetUrlRef.current = response.resetUrl;
          setManualResetEmail(target.email);
          return;
        }
        showToast(`Sent reset email to ${target.email}`, 'success');
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Reset failed: ${msg}`, 'error');
      });
  };

  const actorBuildingIds = useMemo(
    () => resolveActorBuildingIds(actorRole, memberBuildingIds, buildings),
    [actorRole, memberBuildingIds, buildings]
  );

  const buildingsWithCounts = useMemo(
    () => withDerivedUserCounts(buildings, users),
    [buildings, users]
  );

  const sectionLoading: Record<SectionId, boolean> = {
    orgs: orgsLoading,
    overview: orgLoading,
    domains: domainsLoading,
    buildings: buildingsLoading,
    roles: rolesLoading,
    users: usersLoading || rolesLoading,
    student: isMembershipHydrating,
    testClasses: testClassesLoading,
    mediaReview: isMembershipHydrating,
    app: false,
  };

  return (
    <div className="max-w-[1440px] mx-auto h-full">
      <div className="flex flex-col md:flex-row gap-6 h-full">
        {/* Left rail */}
        <aside className="w-[230px] shrink-0 hidden md:flex flex-col">
          {actorRole !== 'super_admin' ? (
            activeOrg && (
              <div className="mb-4 p-3 rounded-xl bg-white border border-slate-200 flex items-center gap-3">
                <OrgLogoTile
                  shortCode={activeOrg.shortCode}
                  seedColor={activeOrg.seedColor}
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 break-words">
                    {activeOrg.name}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    {activeOrg.users.toLocaleString()} users ·{' '}
                    {activeOrg.buildings} buildings
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="mb-4">
              <button
                type="button"
                onClick={() => setSection('orgs')}
                {...tourAttr('admin.org.all-organizations')}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-white hover:text-slate-900 transition-colors"
              >
                <ChevronLeft size={14} />
                All organizations
              </button>
              {effectiveSection !== 'orgs' && activeOrg && (
                <div className="mt-3 p-3 rounded-xl bg-white border border-slate-200 flex items-center gap-3">
                  <OrgLogoTile
                    shortCode={activeOrg.shortCode}
                    seedColor={activeOrg.seedColor}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 break-words">
                      {activeOrg.shortName}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      Viewing as super admin
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <nav
            className="flex flex-col gap-1 overflow-y-auto pb-3"
            aria-label="Organization sections"
          >
            {visibleSections.map((s) => {
              const Icon = s.icon;
              const active = effectiveSection === s.id;
              const isSuper = s.superOnly;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  {...tourFieldAttr('admin.org.section', 'admin', s.id)}
                  className={`text-left p-3 rounded-xl transition-colors flex items-start gap-3 ${
                    active
                      ? 'bg-brand-blue-lighter text-brand-blue-dark'
                      : 'hover:bg-white text-slate-700'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon
                    size={18}
                    className={
                      active ? 'text-brand-blue-primary' : 'text-slate-500'
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <div className="text-sm font-semibold truncate">
                        {s.label}
                      </div>
                      {isSuper && (
                        <span className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-sm bg-rose-100 text-rose-700">
                          Super
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-xs mt-0.5 leading-snug ${
                        active ? 'text-brand-blue-dark/70' : 'text-slate-500'
                      }`}
                    >
                      {(otherDistrict ? s.districtSublabel : undefined) ??
                        s.sublabel}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="mt-auto pt-4 border-t border-slate-200">
            <SectionLabel
              as="div"
              size="mini"
              weight="semibold"
              tracking="wide"
              space="none"
            >
              Acting as
            </SectionLabel>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  actorRole === 'super_admin'
                    ? 'bg-rose-500'
                    : actorRole === 'domain_admin'
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                }`}
              />
              <div className="text-sm font-semibold text-slate-800">
                {actorRole === 'super_admin'
                  ? 'Super admin'
                  : actorRole === 'domain_admin'
                    ? 'Domain admin'
                    : 'Building admin'}
              </div>
            </div>
            <div className="text-xs text-slate-500 font-mono break-all mt-0.5">
              {user?.email ?? 'signed out'}
            </div>
          </div>
        </aside>

        {/* Mobile section selector */}
        <div className="md:hidden w-full">
          <Select
            value={effectiveSection}
            onChange={(next) => setSection(next)}
            anchor={tourAttr('admin.org.section-select')}
            aria-label="Organization section"
            className="mb-4"
          >
            {visibleSections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>

        {/* Main content */}
        <main className="flex-1 min-w-0 overflow-y-auto pb-8">
          {sectionLoading[effectiveSection] ? (
            <PanelLoading />
          ) : (
            <>
              {effectiveSection === 'orgs' && (
                <AllOrganizationsView
                  orgs={organizations}
                  onOpen={(id) => {
                    setSelectedOrgId(id);
                    setSection('overview');
                  }}
                  onCreate={handleCreateOrg}
                  onArchive={handleArchiveListedOrg}
                />
              )}
              {effectiveSection === 'overview' &&
                (activeOrg ? (
                  <OverviewView
                    org={activeOrg}
                    isSuperAdmin={isSuperAdmin}
                    actorRole={actorRole}
                    otherDistrict={otherDistrict}
                    onUpdate={handleUpdateOrg}
                    onArchive={handleArchiveOrg}
                  />
                ) : (
                  <PanelEmpty message="No organization found for this account." />
                ))}
              {effectiveSection === 'domains' && (
                <DomainsView
                  domains={domains}
                  onAdd={handleAddDomain}
                  onRemove={handleRemoveDomain}
                />
              )}
              {effectiveSection === 'buildings' && (
                <BuildingsView
                  buildings={buildingsWithCounts}
                  actorRole={actorRole}
                  actorBuildingIds={actorBuildingIds}
                  onAdd={handleAddBuilding}
                  onUpdate={handleUpdateBuilding}
                  onRemove={handleRemoveBuilding}
                />
              )}
              {effectiveSection === 'roles' && (
                <RolesView
                  roles={roles}
                  onSave={handleSaveRoles}
                  onReset={handleResetRoles}
                  isSuperAdmin={isSuperAdmin}
                />
              )}
              {effectiveSection === 'users' && (
                <UsersView
                  users={users}
                  roles={roles}
                  buildings={buildings}
                  actorRole={actorRole}
                  actorBuildingIds={actorBuildingIds}
                  activityPartial={activityPartial}
                  onUpdate={handleUpdateUser}
                  onBulkUpdate={handleBulkUpdateUsers}
                  onRemove={handleRemoveUsers}
                  onDeleteAccount={handleDeleteUserAccount}
                  onViewAs={
                    isSuperAdmin ? (email) => handleViewAs(email) : undefined
                  }
                  onViewAsSub={viewAsSubEnabled ? handleViewAsSub : undefined}
                  viewAsSubEmails={presetSubEmails}
                  actorEmail={user?.email}
                  onInvite={handleInvite}
                  onBulkInvite={handleBulkInvite}
                  onResendInvite={handleResendInvite}
                  onResetPassword={handleResetPassword}
                />
              )}
              {effectiveSection === 'student' && <StudentPageView />}
              {effectiveSection === 'app' && <AppSettingsView />}
              {effectiveSection === 'mediaReview' && (
                <MediaReviewSection orgId={activeOrgId} />
              )}
              {effectiveSection === 'testClasses' && (
                <TestClassesView
                  testClasses={testClasses}
                  onAdd={handleAddTestClass}
                  onUpdate={handleUpdateTestClass}
                  onRemove={handleRemoveTestClass}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ManualResetLinkModal
        email={manualResetEmail}
        getUrl={getManualResetUrl}
        onClose={closeManualResetLink}
      />

      <Confirm
        isOpen={deleteTarget !== null}
        title="Delete this account?"
        destructive
        requireTyping={deleteTarget?.email}
        busy={deletePhase === 'deleting'}
        confirmDisabled={deleteTarget?.preflight == null}
        confirmLabel={
          deletePhase === 'deleting' ? 'Working...' : 'Delete permanently'
        }
        onCancel={() => {
          if (deletePhase !== 'deleting') setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        message={
          <DeleteUserConfirmBody
            email={deleteTarget?.email ?? ''}
            preflight={deleteTarget?.preflight ?? null}
          />
        }
      />
    </div>
  );
};

const DeleteUserConfirmBody: React.FC<{
  email: string;
  preflight: DeleteUserResponse | null;
}> = ({ email, preflight }) => {
  if (!preflight) {
    return (
      <div className="flex items-center gap-2 text-slate-500">
        <Spinner size="xs" />
        Checking what this account owns...
      </div>
    );
  }

  const { blockers, summary } = preflight;

  if (blockers.length > 0) {
    return (
      <div className="space-y-3">
        <p>
          <strong className="text-slate-900">{email}</strong> can&apos;t be
          deleted yet because this content belongs to other people too. Reassign
          or remove it first.
        </p>
        <ul className="rounded-lg bg-amber-50 border border-amber-200 divide-y divide-amber-200">
          {blockers.map((b) => (
            <li key={`${b.kind}-${b.id}`} className="px-3 py-2 text-amber-900">
              <span className="font-semibold">
                {b.kind === 'plc'
                  ? 'PLC'
                  : b.kind === 'org_membership'
                    ? 'Also a member of'
                    : 'Shared board'}
              </span>
              {' — '}
              {b.label}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p>
        This permanently deletes{' '}
        <strong className="text-slate-900">{email}</strong> and everything they
        own. It cannot be undone.
      </p>
      <ul className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200">
        <li className="px-3 py-2 flex justify-between gap-4">
          <span>Boards, quizzes, rosters &amp; all other documents</span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {summary.userDocsFound}
          </span>
        </li>
        <li className="px-3 py-2 flex justify-between gap-4">
          <span>Uploaded files</span>
          <span className="font-semibold text-slate-900 tabular-nums">
            {summary.storageObjectsFound}
          </span>
        </li>
        <li className="px-3 py-2 flex justify-between gap-4">
          <span>Sign-in account</span>
          <span className="font-semibold text-slate-900">
            {summary.uid ? 'Deleted' : 'Never signed in'}
          </span>
        </li>
      </ul>
      {summary.quizSessionsPreserved > 0 && (
        <p className="text-slate-500">
          {summary.quizSessionsPreserved} student quiz session(s) stay. Student
          work is a district record and is never deleted with a teacher.
        </p>
      )}
      {summary.uid && (
        <p className="text-slate-500">
          They can sign in again with Google and get a new, empty account.
        </p>
      )}
    </div>
  );
};

const ManualResetLinkModal: React.FC<{
  email: string | null;
  getUrl: () => string | null;
  onClose: () => void;
}> = ({ email, getUrl, onClose }) => {
  type CopyState = 'idle' | 'copied' | 'failed';
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const [lastEmail, setLastEmail] = useState<string | null>(null);
  if (email !== null && email !== lastEmail) {
    setLastEmail(email);
    setCopyState('idle');
  }
  if (email === null && lastEmail !== null) {
    setLastEmail(null);
  }

  useLayoutEffect(() => {
    if (urlInputRef.current) {
      urlInputRef.current.value = email !== null ? (getUrl() ?? '') : '';
    }
  }, [email, getUrl]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  const handleCopy = async () => {
    const url = getUrl();
    if (!url) return;
    if (await copyText(url)) {
      setCopyState('copied');
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopyState('idle'), 2000);
    } else {
      setCopyState('failed');
      if (copyTimer.current) clearTimeout(copyTimer.current);
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
    }
  };

  const copyLabel =
    copyState === 'copied'
      ? 'Copied'
      : copyState === 'failed'
        ? 'Retry'
        : 'Copy';
  const copyIcon =
    copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />;

  return (
    <LocalModal
      isOpen={email !== null}
      onClose={onClose}
      title="Copy password-reset link"
      icon={<KeyRound size={18} />}
      footer={
        <Btn
          variant="secondary"
          onClick={onClose}
          {...tourAttr('admin.org.reset-link-done')}
        >
          Done
        </Btn>
      }
    >
      <div className="space-y-4 text-sm text-slate-700">
        <p>
          Email delivery is disabled for this organization. Copy the link below
          and send it to{' '}
          <strong className="text-slate-900">{email ?? ''}</strong> through your
          preferred channel.
        </p>
        <div className="flex items-stretch gap-2">
          <input
            ref={urlInputRef}
            type="text"
            readOnly
            defaultValue=""
            onFocus={(e) => e.currentTarget.select()}
            {...tourAttr('admin.org.reset-link-url')}
            aria-label="Password reset URL"
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800 focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-brand-blue-primary/30"
          />
          <Btn
            variant="primary"
            onClick={handleCopy}
            icon={copyIcon}
            {...tourAttr('admin.org.reset-link-copy')}
          >
            {copyLabel}
          </Btn>
        </div>
        {copyState === 'failed' && (
          <p
            role="alert"
            className="text-xs text-brand-red-dark bg-brand-red-primary/10 border border-brand-red-primary/20 rounded-lg px-3 py-2"
          >
            Couldn&apos;t copy. The link is selected above, so press
            Ctrl/Cmd&nbsp;+&nbsp;C.
          </p>
        )}
        <p className="text-xs text-slate-500">
          This link grants access to reset the user&apos;s password. Don&apos;t
          share it in public channels.
        </p>
      </div>
    </LocalModal>
  );
};

const PanelLoading: React.FC = () => (
  <PageSkeleton
    layout="list"
    toolbar={false}
    padded={false}
    rows={4}
    label="Loading…"
  />
);

const PanelEmpty: React.FC<{ message: string }> = ({ message }) => (
  <div className="flex items-center justify-center h-64 text-slate-500">
    <span className="text-sm">{message}</span>
  </div>
);
