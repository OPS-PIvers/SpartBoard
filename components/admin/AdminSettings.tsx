import React, { useState } from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { getOpenModalCount } from '@/components/common/modalStore';
import {
  Settings,
  Shield,
  Image as ImageIcon,
  Zap,
  FlaskConical,
  Bell,
  ChevronLeft,
  ChevronRight,
  Building2,
  BarChart,
  LayoutTemplate,
  Footprints,
  LifeBuoy,
  Link2,
  GraduationCap,
  Sparkles,
  X,
  ArrowLeft,
  BookOpenCheck,
  Library,
  Landmark,
  ClipboardList,
  History,
  ShieldBan,
  HandHeart,
  PencilRuler,
} from 'lucide-react';

import { useAuth } from '@/context/useAuth';
import {
  isOrgOnlyAdmin,
  isSiteAdminActor,
  isSuperAdminActor,
} from '@/utils/superAdmin';
import { FeaturePermissionsManager } from './FeaturePermissionsManager';
import { BackgroundManager } from './BackgroundManager';
import { FeaturesPanel } from './access/FeaturesPanel';
import { PreviewsPanel } from './access/PreviewsPanel';
import { AiModelsPanel } from './access/AiModelsPanel';
import { AnnouncementsManager } from './Announcements';
import { OrganizationPanel } from './Organization/OrganizationPanel';
import { AnalyticsManager } from './Analytics/AnalyticsManager';
import { DashboardTemplatesManager } from './DashboardTemplatesManager';
import { LinkShortenerManager } from './LinkShortenerManager';
import { PlaygroundTab } from './Playground/PlaygroundTab';
import { PresetSubEmailsManager } from './PresetSubEmailsManager';
import { PlcResourcesManager } from './PlcResourcesManager/PlcResourcesManager';
import { BuildingGroupsManager } from './PlcResourcesManager/BuildingGroupsManager';
import { TeamTypeDefaultsPanel } from '@/components/plc/teams/admin/TeamTypeDefaultsPanel';
import { HelpCenterManager } from './HelpCenter/HelpCenterManager';
import { GettingStartedPanel } from './GettingStarted/GettingStartedPanel';
import { StandardsPanel } from './StandardsPanel';
import { SubjectsPanel } from './SubjectsPanel';
import { SchoologyCategoriesPanel } from './SchoologyCategoriesPanel';
import { AccessSearchProvider } from './access/AccessSearchProvider';
import { GradebookAdminPanel } from './Gradebook/GradebookAdminPanel';
import { ViewAsLogPanel } from './ViewAsLog/ViewAsLogPanel';
import { ImportBlockListPanel } from './ImportBlockList/ImportBlockListPanel';
import { DistrictLibraryPanel } from './DistrictLibrary/DistrictLibraryPanel';
import { SupportStaffAdminPanel } from './SupportStaff/SupportStaffAdminPanel';
import { ProfessionalLearningAdminPanel } from './ProfessionalLearning/ProfessionalLearningAdminPanel';
import type { GlobalFeature } from '@/types';
import {
  DistrictFeaturesPanel,
  DistrictWidgetsPanel,
} from './District/DistrictSwitchesPanel';
import { DISTRICT_SETTINGS_FEATURE } from '@/config/districtSettings';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { EditorTabs } from '@/components/common/EditorTabs';

interface AdminSettingsProps {
  onClose: () => void;
  /** Opens on this tab; a new request switches an open Admin Settings to it. */
  tabRequest?: AdminSettingsTabRequest;
}

// Tabs are grouped into labelled sections so the vertical rail reads as
// organized clusters rather than nine flat entries. The flat `TABS` list
// (derived below) still drives panel rendering and the active-tab state.
const TAB_GROUPS = [
  {
    id: 'access',
    label: 'Access',
    tabs: [
      {
        id: 'widgets',
        label: 'Widgets',
        icon: Shield,
        component: FeaturePermissionsManager,
      },
      {
        id: 'features',
        label: 'Features',
        icon: Zap,
        component: FeaturesPanel,
      },
      {
        id: 'previews',
        label: 'Previews',
        icon: FlaskConical,
        component: PreviewsPanel,
      },
      {
        id: 'ai',
        label: 'AI',
        icon: Sparkles,
        component: AiModelsPanel,
      },
    ],
  },
  {
    id: 'content',
    label: 'Content',
    tabs: [
      {
        id: 'backgrounds',
        label: 'Background Manager',
        icon: ImageIcon,
        component: BackgroundManager,
      },
      {
        id: 'announcements',
        label: 'Announcements',
        icon: Bell,
        component: AnnouncementsManager,
      },
      {
        id: 'templates',
        label: 'Templates',
        icon: LayoutTemplate,
        component: DashboardTemplatesManager,
      },
      {
        id: 'help-center',
        label: 'Help Center',
        icon: LifeBuoy,
        component: HelpCenterManager,
        fillHeight: true,
      },
      {
        id: 'getting-started',
        label: 'Getting Started',
        icon: Footprints,
        component: GettingStartedPanel,
      },
      {
        id: 'standards',
        label: 'Standards',
        icon: BookOpenCheck,
        component: StandardsPanel,
      },
      {
        id: 'subjects',
        label: 'Content areas',
        icon: Library,
        component: SubjectsPanel,
      },
      {
        id: 'district-library',
        label: 'District library',
        icon: Landmark,
        component: DistrictLibraryPanel,
        feature: 'district-library',
        siteAdminOnly: true,
      },
    ],
  },
  {
    id: 'organization',
    label: 'Organization',
    tabs: [
      {
        id: 'organization',
        label: 'Organization',
        icon: Building2,
        component: OrganizationPanel,
        // Fills the viewport and scrolls its own column.
        fillHeight: true,
      },
      {
        id: 'gradebook',
        label: 'Gradebook',
        icon: ClipboardList,
        component: GradebookAdminPanel,
        feature: 'gradebook',
      },
      {
        id: 'schoology-categories',
        label: 'Schoology categories',
        icon: GraduationCap,
        component: SchoologyCategoriesPanel,
      },
      {
        id: 'support-staff',
        label: 'Support staff',
        icon: HandHeart,
        component: SupportStaffAdminPanel,
        feature: 'support-staff',
      },
      {
        id: 'professional-learning',
        label: 'Professional Learning',
        icon: GraduationCap,
        component: ProfessionalLearningAdminPanel,
        feature: 'professional-learning',
        siteAdminOnly: true,
      },
      {
        id: 'sub-presets',
        label: 'Sub Presets',
        icon: GraduationCap,
        component: PresetSubEmailsManager,
      },
      {
        id: 'analytics',
        label: 'Analytics',
        icon: BarChart,
        component: AnalyticsManager,
      },
      {
        id: 'view-as-log',
        label: 'View as log',
        icon: History,
        component: ViewAsLogPanel,
        superAdminOnly: true,
      },
    ],
  },
  {
    id: 'district',
    label: 'District',
    tabs: [
      {
        id: 'district-widgets',
        label: 'Widgets',
        icon: Zap,
        component: DistrictWidgetsPanel,
        districtOnly: true,
      },
      {
        id: 'district-features',
        label: 'Features',
        icon: Sparkles,
        component: DistrictFeaturesPanel,
        districtOnly: true,
      },
    ],
  },
  {
    id: 'tools',
    label: 'Tools',
    tabs: [
      {
        id: 'links',
        label: 'Links',
        icon: Link2,
        component: LinkShortenerManager,
      },
      {
        id: 'playground',
        label: 'Playground',
        icon: PencilRuler,
        component: PlaygroundTab,
      },
      {
        id: 'import-block-list',
        label: 'Import block list',
        icon: ShieldBan,
        component: ImportBlockListPanel,
        feature: 'universal-import',
      },
    ],
  },
  {
    id: 'plc',
    label: 'PLC',
    tabs: [
      {
        id: 'plc-resources',
        label: 'PLC Resources',
        icon: Sparkles,
        component: PlcResourcesManager,
        // Rules let only super admins write plc_resources.
        superAdminOnly: true,
      },
      {
        id: 'building-groups',
        label: 'Building groups',
        icon: Building2,
        component: BuildingGroupsManager,
      },
      {
        id: 'team-type-defaults',
        label: 'Team type defaults',
        icon: LayoutTemplate,
        component: TeamTypeDefaultsPanel,
      },
    ],
  },
] as const;

type TabId = (typeof TAB_GROUPS)[number]['tabs'][number]['id'];

/** A fresh object per request, so asking for the same tab again still switches to it. */
export interface AdminSettingsTabRequest {
  tab: TabId;
}

interface TabConfig {
  id: TabId;
  label: string;
  icon: typeof Shield;
  component: React.FC;
  fillHeight?: boolean;
  superAdminOnly?: boolean;
  /** Hidden from building admins; the rules let only site admins write it. */
  siteAdminOnly?: boolean;
  /** Hidden until this preview feature is on for the admin. */
  feature?: GlobalFeature;
  /** Only on another district's own District page. */
  districtOnly?: boolean;
}

const TABS: readonly TabConfig[] = TAB_GROUPS.flatMap<TabConfig>(
  (group) => group.tabs
);

/** The groups and tabs this admin can open; empty groups drop out. */
const visibleGroups = (
  isSuperAdmin: boolean,
  isSiteAdmin: boolean,
  canAccessFeature: (id: GlobalFeature) => boolean
) =>
  TAB_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    tabs: (group.tabs as readonly TabConfig[]).filter(
      (tab) =>
        !tab.districtOnly &&
        (isSuperAdmin || !tab.superAdminOnly) &&
        (isSiteAdmin || !tab.siteAdminOnly) &&
        (!tab.feature || canAccessFeature(tab.feature))
    ),
  })).filter((group) => group.tabs.length > 0);

const LAST_TAB_KEY = 'spart.adminSettings.lastTab';

/** Reopen on the last-used tab (plan D15), falling back to Widgets. */
const readLastTab = (): TabId => {
  try {
    const stored = window.localStorage.getItem(LAST_TAB_KEY);
    const match = TABS.find((t) => t.id === stored);
    if (match) return match.id;
  } catch {
    // Storage can be blocked; use the default.
  }
  return 'widgets';
};

export const AdminSettings: React.FC<AdminSettingsProps> = ({
  onClose,
  tabRequest,
}) => {
  const { isAdmin, user, roleId, orgId, adminDoc, canAccessFeature } =
    useAuth();
  const isSuperAdmin = isSuperAdminActor(user?.email, roleId, orgId);
  const orgOnly = isOrgOnlyAdmin(isAdmin, roleId, orgId);
  // Another district's own admins get a District page: Organization plus their widget and feature switches.
  const districtAdmin =
    orgOnly &&
    roleId === 'domain_admin' &&
    orgId !== OPERATOR_ORG_ID &&
    canAccessFeature(DISTRICT_SETTINGS_FEATURE);
  const groups = districtAdmin
    ? [
        {
          id: 'district',
          label: 'District',
          tabs: TABS.filter(
            (t) => t.id === 'organization' || t.districtOnly === true
          ),
        },
      ]
    : orgOnly
      ? [
          {
            id: 'organization',
            label: 'Organization',
            tabs: TABS.filter((t) => t.id === 'organization'),
          },
        ]
      : visibleGroups(
          isSuperAdmin,
          isSiteAdminActor(isAdmin, adminDoc),
          canAccessFeature
        );
  const tabs = groups.flatMap((group) => group.tabs);
  const railTabs = groups.flatMap((group) =>
    group.tabs.map((tab) => ({
      key: tab.id,
      label: tab.label,
      icon: tab.icon,
      section: group.label,
      anchor: tourFieldAttr('admin.settings.tab', 'admin', tab.id),
    }))
  );
  const [storedTab, setActiveTabState] = useState<TabId>(
    () => tabRequest?.tab ?? readLastTab()
  );
  // A remembered tab this admin can't open falls back to their first tab.
  const activeTab: TabId = tabs.some((t) => t.id === storedTab)
    ? storedTab
    : orgOnly
      ? 'organization'
      : 'widgets';
  const setActiveTab = (tab: TabId) => setActiveTabState(tab);
  // Remembered with the tab, so a reload after the Help Center round trip lands back here.
  React.useEffect(() => {
    try {
      window.localStorage.setItem(LAST_TAB_KEY, storedTab);
    } catch {
      // Storage can be blocked; the tab still switches.
    }
  }, [storedTab]);
  // Mobile only: the drill-in list (true) vs. the selected panel (false).
  // The desktop rail is always visible, so this flag is inert there.
  const [showMobileMenu, setShowMobileMenu] = useState(!tabRequest);
  const [seenRequest, setSeenRequest] = useState(tabRequest);
  if (tabRequest !== seenRequest) {
    setSeenRequest(tabRequest);
    if (tabRequest) {
      setActiveTabState(tabRequest.tab);
      setShowMobileMenu(false);
    }
  }
  const activeTabFills =
    TABS.find((t) => t.id === activeTab)?.fillHeight === true;

  // Close modal on Escape key press. Guard: if Escape originates from an input
  // inside a DraggableWindow and reaches this listener (e.g. the widget's own
  // handler stopped React propagation before DraggableWindow could call
  // stopImmediatePropagation), don't close — the user was cancelling an inline
  // edit, not dismissing this panel.
  React.useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isEscapeFromWidgetInput(event)) return;
      // A dialog opened from a panel (a help item, an activity editor) owns Escape.
      if (
        getOpenModalCount() > 0 ||
        document.querySelector('[data-testid="gl-studio"]')
      )
        return;
      onClose();
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  if (!isAdmin && !orgOnly) {
    return null;
  }

  const activeTabConfig = TABS.find((t) => t.id === activeTab);
  const mobileTitle =
    !showMobileMenu && activeTabConfig
      ? activeTabConfig.label
      : 'Admin Settings';

  return (
    <div
      className="fixed inset-0 z-modal bg-slate-50 flex flex-col overscroll-none pointer-coarse:[&_input]:text-base pointer-coarse:[&_select]:text-base pointer-coarse:[&_textarea]:text-base"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-settings-title"
    >
      <div className="bg-white w-full h-full overflow-hidden flex flex-col">
        {/* Mobile-only header — back button + current section title. Desktop closes from the rail. */}
        <div className="md:hidden bg-brand-blue-dark text-white pt-[env(safe-area-inset-top,0px)] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] shrink-0">
          <div className="h-14 flex items-center justify-between">
            <div className="flex items-center gap-2 overflow-hidden min-w-0">
              {!showMobileMenu && (
                <button
                  onClick={() => setShowMobileMenu(true)}
                  className="p-2 hover:bg-white/20 rounded-lg transition-colors shrink-0 -ml-2"
                  aria-label="Back to menu"
                  {...tourAttr('admin.settings.mobile-back')}
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
              )}
              <h2
                id="admin-settings-title"
                className="text-lg font-bold truncate"
              >
                {mobileTitle}
              </h2>
            </div>

            <button
              onClick={onClose}
              className="p-2 hover:bg-white/20 rounded-lg transition-colors shrink-0 -mr-2"
              aria-label="Close settings"
              {...tourAttr('admin.settings.close')}
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Body — dark rail (desktop) + light content panel */}
        <div className="flex-1 flex overflow-hidden">
          {/* Vertical rail (desktop/tablet): icon+label at lg, icon-only at md */}
          <div className="hidden md:flex flex-col md:w-[calc(76px+env(safe-area-inset-left,0px))] lg:w-[calc(15rem+env(safe-area-inset-left,0px))] shrink-0 bg-brand-blue-dark text-white pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] pb-[env(safe-area-inset-bottom,0px)]">
            <div className="flex items-center gap-1 h-14 px-3 lg:px-2 shrink-0">
              <button
                onClick={onClose}
                className="relative touch-target-expand p-2 mx-auto lg:mx-0 hover:bg-white/20 rounded-lg transition-colors shrink-0"
                aria-label="Back to board"
                title="Back to board"
                {...tourAttr('admin.settings.close')}
              >
                <ArrowLeft className="w-5 h-5" aria-hidden />
              </button>
              <span className="hidden lg:flex items-center gap-2 text-base font-bold truncate">
                <Settings className="w-4 h-4 text-white/70 shrink-0" />
                Admin Settings
              </span>
            </div>
            <div className="flex flex-col flex-1 overflow-y-auto px-2 pt-2 pb-3">
              <EditorTabs
                variant="side"
                tone="onDark"
                collapse
                ariaLabel="Admin sections"
                tabs={railTabs}
                value={activeTab}
                onChange={setActiveTab}
                tabId={(id) => `tab-${id}`}
                panelId={(id) => `panel-${id}`}
              />
            </div>
          </div>

          {/* Content column */}
          <div className="flex-1 min-w-0 overflow-y-auto overscroll-none touch-pan-y bg-slate-50 md:pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] md:pl-0 pr-[env(safe-area-inset-right,0px)]">
            {/* Mobile drill-in menu */}
            <div className={`md:hidden ${showMobileMenu ? 'block' : 'hidden'}`}>
              <div className="flex flex-col pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]">
                {groups.map((group) => (
                  <div key={group.id}>
                    <div className="px-4 pt-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {group.label}
                    </div>
                    {group.tabs.map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => {
                          setActiveTab(tab.id);
                          setShowMobileMenu(false);
                        }}
                        {...tourFieldAttr(
                          'admin.settings.tab',
                          'admin',
                          tab.id
                        )}
                        className="flex items-center justify-between p-4 min-h-[60px] hover:bg-slate-100 active:bg-slate-200 transition-colors border-b border-slate-100 last:border-b-0 w-full text-left"
                      >
                        <div className="flex items-center gap-4">
                          <div className="bg-slate-100 p-2.5 rounded-xl text-slate-600">
                            <tab.icon className="w-5 h-5" />
                          </div>
                          <span className="font-semibold text-slate-700 text-base">
                            {tab.label}
                          </span>
                        </div>
                        <ChevronRight className="w-5 h-5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* Tab panels (desktop always; mobile when a panel is selected) */}
            <AccessSearchProvider goToTab={setActiveTab}>
              <div
                className={`${!showMobileMenu ? 'block' : 'hidden md:block'} p-4 md:p-6 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] ${activeTabFills ? 'h-full' : ''}`}
              >
                {tabs.map((tab) => {
                  const TabComponent = tab.component;
                  return (
                    activeTab === tab.id && (
                      <div
                        key={tab.id}
                        id={`panel-${tab.id}`}
                        role="tabpanel"
                        aria-label={tab.label}
                        className={`animate-in fade-in slide-in-from-bottom-2 duration-300 ${tab.fillHeight ? 'h-full' : ''}`}
                      >
                        <TabComponent />
                      </div>
                    )
                  );
                })}
              </div>
            </AccessSearchProvider>
          </div>
        </div>
      </div>
    </div>
  );
};
