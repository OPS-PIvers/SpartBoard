import React from 'react';
import { AuthContext } from '@/context/AuthContextValue';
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

const PKG: DistrictPackage = { plan: 'expanded', aiAddOn: false };

// Another district's admin on the Live class package, with two items switched off.
const districtAdmin = {
  ...mockAuth,
  isAdmin: false,
  roleId: 'domain_admin',
  orgId: 'lakeview',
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
} as unknown as React.ContextType<typeof AuthContext>;

// The Organization tab only needs toasts from the board.
const dashboardStub = {
  addToast: () => undefined,
} as unknown as DashboardContextValue;

/** DEV-only: Admin Settings as another district's admin sees it. ?tab=district-features opens Features. */
export const DistrictAdminDevHarness: React.FC = () => {
  const tab = new URLSearchParams(window.location.search).get('tab');
  return (
    <AuthContext.Provider value={districtAdmin}>
      <DashboardContext.Provider value={dashboardStub}>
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
