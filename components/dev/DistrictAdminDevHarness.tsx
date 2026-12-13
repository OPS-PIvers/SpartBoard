import React from 'react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { mockAuth } from '@/components/student/studentMocks';
import { AdminSettings } from '@/components/admin/AdminSettings';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import {
  packageAllowsFeature,
  packageAllowsWidget,
  type DistrictPackage,
} from '@/config/districtPackages';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import type { GlobalFeature } from '@/types';
import type {
  BuildingRecord,
  CapabilityAccess,
  CapabilityId,
  MemberRecord,
  RoleRecord,
} from '@/types/organization';
import { ALL_CAPABILITY_IDS } from '@/config/organizationCapabilities';
import { setDevOrgFixture } from '@/utils/devOrgFixture';
import { AppPickersSwitch } from '@/components/common/AppPickersSwitch';
import {
  UnlicensedNotice,
  UnlicensedScreen,
} from '@/components/auth/UnlicensedScreen';
import { SubsAuthGate } from '@/components/subs/SubsAuthGate';

const ORG = 'lakeview';
const DOMAIN = 'lakeview.k12.mn.us';

const BUILDINGS: BuildingRecord[] = [
  ['lakeview-elementary', 'Lakeview Elementary', 'elementary', 'K-5', 412],
  ['lakeview-middle', 'Lakeview Middle School', 'middle', '6-8', 298],
  ['lakeview-high', 'Lakeview High School', 'high', '9-12', 377],
].map(([id, name, type, grades, users]) => ({
  id: id as string,
  orgId: ORG,
  name: name as string,
  type: type as BuildingRecord['type'],
  address: '',
  grades: grades as string,
  users: users as number,
  adminEmails: [],
}));

const perms = (
  fill: CapabilityAccess,
  overrides: Partial<Record<CapabilityId, CapabilityAccess>> = {}
): Record<CapabilityId, CapabilityAccess> => ({
  ...(Object.fromEntries(ALL_CAPABILITY_IDS.map((c) => [c, fill])) as Record<
    CapabilityId,
    CapabilityAccess
  >),
  ...overrides,
});

const ROLES: RoleRecord[] = [
  {
    id: 'domain_admin',
    name: 'Domain admin',
    blurb: 'District IT. Full access within this organization.',
    color: 'indigo',
    system: true,
    perms: perms('full', {
      manageOrgs: 'none',
      toggleAI: 'none',
      viewPlatform: 'none',
    }),
  },
  {
    id: 'building_admin',
    name: 'Building admin',
    blurb: 'Principals and site leads. Scoped to their building(s).',
    color: 'violet',
    system: true,
    perms: perms('none', {
      viewBoards: 'full',
      editBoards: 'full',
      shareBoards: 'full',
      accessAdmin: 'full',
      manageUsers: 'building',
    }),
  },
  {
    id: 'teacher',
    name: 'Teacher',
    blurb: 'Classroom teachers. Can build and share boards.',
    color: 'emerald',
    system: true,
    perms: perms('none', {
      viewBoards: 'full',
      editBoards: 'full',
      shareBoards: 'full',
      saveTemplate: 'full',
      joinSession: 'full',
    }),
  },
];

const member = (
  name: string,
  roleId: string,
  buildingIds: string[],
  status: MemberRecord['status'] = 'active'
): MemberRecord => {
  const [first, last] = name.split(' ');
  return {
    email: `${first[0]}${last}@${DOMAIN}`.toLowerCase(),
    orgId: ORG,
    roleId,
    buildingIds,
    status,
    name,
    invitedAt: '2026-11-30T15:00:00.000Z',
    lastActive: status === 'active' ? '2026-12-11T19:20:00.000Z' : null,
  };
};

setDevOrgFixture({
  organization: {
    id: ORG,
    name: 'Lakeview Public Schools',
    shortName: 'Lakeview',
    shortCode: 'LV',
    state: 'MN',
    plan: 'expanded',
    aiEnabled: false,
    primaryAdminEmail: `admin@${DOMAIN}`,
    createdAt: '2026-11-30T15:00:00.000Z',
    users: 9,
    buildings: BUILDINGS.length,
    status: 'active',
    seedColor: 'bg-teal-600',
  },
  domains: [
    {
      id: 'lakeview',
      orgId: ORG,
      domain: `@${DOMAIN}`,
      authMethod: 'google',
      status: 'verified',
      role: 'primary',
      users: 9,
      addedAt: '2026-11-30T15:00:00.000Z',
    },
    {
      id: 'lakeview-students',
      orgId: ORG,
      domain: '@students.lakeview.k12.mn.us',
      authMethod: 'google',
      status: 'pending',
      role: 'student',
      users: 0,
      addedAt: '2026-12-02T15:00:00.000Z',
    },
  ],
  roles: ROLES,
  members: [
    { ...member('Dana Okafor', 'domain_admin', []), email: `admin@${DOMAIN}` },
    member('Marcus Lindqvist-Haugen', 'building_admin', ['lakeview-high']),
    member('Priya Raman', 'building_admin', ['lakeview-elementary']),
    member('Elena Vasquez', 'teacher', ['lakeview-elementary']),
    member('Tomás Herrera', 'teacher', ['lakeview-middle']),
    member('Grace Nakamura', 'teacher', ['lakeview-high']),
    member('Owen Fitzgerald', 'teacher', ['lakeview-high', 'lakeview-middle']),
    member('Amina Yusuf', 'teacher', ['lakeview-middle'], 'invited'),
    member('Ben Carlson', 'teacher', ['lakeview-elementary'], 'inactive'),
  ],
});

const PKG: DistrictPackage = { plan: 'expanded', aiAddOn: false };

// Another district's admin on the Live class package, with two items switched off.
const districtAdmin = {
  ...mockAuth,
  isAdmin: false,
  roleId: 'domain_admin',
  orgId: ORG,
  orgBuildings: BUILDINGS,
  orgBuildingsLoaded: true,
  user: { uid: 'mock-user-id', email: 'admin@lakeview.k12.mn.us' },
  districtPackage: PKG,
  canAccessFeature: (id: GlobalFeature) => id === 'district-admins',
  districtOffLists: {
    widgetsOff: new Set(['soundboard', 'webcam']),
    featuresOff: new Set(['remote-control']),
  },
  districtOffers: {
    widget: (t: string) => packageAllowsWidget(PKG, t),
    feature: (id: GlobalFeature) =>
      packageAllowsFeature(PKG, id) &&
      FEATURE_DEFAULTS[id].stage === 'permanent' &&
      FEATURE_DEFAULTS[id].missingDocPublic,
  },
} as unknown as AuthContextType;

// The Organization tab only needs toasts from the board.
const dashboardStub = {
  addToast: () => undefined,
} as unknown as DashboardContextValue;

/** DEV-only: Admin Settings as another district's admin sees it. ?tab=district-features opens Features; ?screen=unlicensed(-subs|-student) shows the not-licensed screen. */
export const DistrictAdminDevHarness: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  const screenParam = params.get('screen');
  if (screenParam === 'unlicensed') {
    return (
      <AuthContext.Provider value={districtAdmin}>
        <UnlicensedScreen />
      </AuthContext.Provider>
    );
  }
  if (screenParam === 'unlicensed-subs') {
    return (
      <AuthContext.Provider
        value={{ ...districtAdmin, orgId: null, signInUnlicensed: true }}
      >
        <SubsAuthGate>{null}</SubsAuthGate>
      </AuthContext.Provider>
    );
  }
  if (screenParam === 'unlicensed-student') {
    return <UnlicensedNotice onSignOut={() => undefined} />;
  }
  return (
    <AuthContext.Provider value={districtAdmin}>
      <DashboardContext.Provider value={dashboardStub}>
        <AppPickersSwitch isStudentRole={false} />
        <AdminSettings
          onClose={() => undefined}
          tabRequest={
            tab === 'district-features' || tab === 'organization'
              ? { tab }
              : { tab: 'district-widgets' }
          }
        />
      </DashboardContext.Provider>
    </AuthContext.Provider>
  );
};
