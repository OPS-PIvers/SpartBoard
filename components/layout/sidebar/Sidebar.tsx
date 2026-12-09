import React, { useState, useEffect, useEffectEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useDialog } from '@/context/useDialog';
import {
  X,
  Menu,
  LogOut,
  Settings,
  LayoutGrid,
  Paintbrush,
  SquareSquare,
  ChevronRight,
  Maximize,
  Minimize,
  ArrowLeft,
  Pencil,
  Trash2,
  Cloud,
  CloudCheck,
  CloudAlert,
  AlertCircle,
  Zap,
  SlidersHorizontal,
  Users,
  UsersRound,
  HeartHandshake,
  Users2,
  Link2,
  Sparkles,
  ClipboardList,
  BookOpenCheck,
  ChartColumn,
  Library,
} from 'lucide-react';
import { GoogleDriveIcon } from '@/components/common/GoogleDriveIcon';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useDashboard } from '@/context/useDashboard';
import { DevSyncFromProdButton } from './DevSyncFromProdButton';
import { DevGradebookDemoButton } from './DevGradebookDemoButton';
import { useAuth } from '@/context/useAuth';
import { isOrgOnlyAdmin } from '@/utils/superAdmin';
import {
  clearAdminTabParam,
  readAdminTabParam,
} from '@/components/admin/adminSettingsLink';
import { ShortLinkQuickCreate } from '@/components/admin/ShortLinkQuickCreate';
import { WhatsNewModal } from '@/components/layout/WhatsNewModal';
import {
  useChangelog,
  readLastSeenVersion,
  writeLastSeenVersion,
  WHATSNEW_SEEN_EVENT_NAME,
  WHATSNEW_LAST_SEEN_STORAGE_KEY,
} from '@/hooks/useChangelog';
import { useWidgetNotesList } from '@/hooks/useWidgetWhatsNew';
import { useFirstRun } from '@/hooks/useFirstRun';
import { useAppVersion } from '@/hooks/useAppVersion';
import { GlassCard } from '@/components/common/GlassCard';
import { IconButton } from '@/components/common/IconButton';
import { Z_INDEX } from '@/config/zIndex';
import { LIBRARY_FROM_SIDEBAR } from '@/components/libraryPage/libraryRoute';
import {
  SettingsModal,
  type SettingsSectionId,
} from '@/components/settingsModal/SettingsModal';
import { AssignmentsHubModal } from '@/components/assignmentsHub/AssignmentsHubModal';
import { BackgroundsModal } from '@/components/backgroundsModal/BackgroundsModal';
import { QuickAccessModal } from '@/components/quickAccessModal/QuickAccessModal';
import { SidebarGoogleDrive } from './SidebarGoogleDrive';
import { SidebarClasses } from './SidebarClasses';
import { SidebarPlcs } from './SidebarPlcs';
import { SidebarGettingStarted } from './SidebarGettingStarted';
import { usePlcs } from '@/hooks/usePlcs';
import { usePlcInvitations } from '@/hooks/usePlcInvitations';
import { buildPlcPath, spaNavigate } from '@/utils/plcPath';
import {
  useSupportNotesEnabled,
  useSupportNotesUnread,
} from '@/hooks/supportStaff/useSupportNotes';
import { unreadTotal } from '@/utils/supportStaff/notes';
import { useHasCaseload } from '@/hooks/supportStaff/useCaseload';
import { BoardsModal } from '@/components/boardsModal/BoardsModal';
import { tourAttr } from '@/config/tourAnchors';
import {
  HELP_CENTER_OPEN_EVENT,
  TOUR_RECORD_EVENT,
  TOUR_START_EVENT,
  type HelpCenterOpenRequest,
} from '@/components/tours/tourState';
import { writeHelpCenterSelection } from '@/components/admin/HelpCenter/helpCenterSelection';
import type { AdminSettingsTabRequest } from '@/components/admin/AdminSettings';
import { TOUR_EDIT_EVENT } from '@/components/tours/editor/tourEditStore';
import { useTourFrameHold } from '@/components/tours/tourFrame';
import { AdminSettingsSlot } from './AdminSettingsSlot';
import {
  preloadAdminSettings,
  usePreloadAdminSettings,
} from './adminSettingsLoader';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';

declare const __APP_VERSION__: string;
declare const __APP_BUILD_ID__: string;
declare const __APP_BUILD_DATE__: string;

// Local dev builds carry 'dev' instead of a date, so the label hides there.
const buildDate = new Date(
  typeof __APP_BUILD_DATE__ === 'undefined' ? '' : __APP_BUILD_DATE__
);
const formatBuildDate = (language: string | undefined): string | null => {
  if (Number.isNaN(buildDate.getTime())) return null;
  const opts = { month: 'short', day: 'numeric', year: 'numeric' } as const;
  try {
    return buildDate.toLocaleDateString(language, opts);
  } catch {
    return buildDate.toLocaleDateString(undefined, opts);
  }
};

type MenuSection = 'main' | 'classes' | 'plcs' | 'google-drive';

interface PlcsMenuButtonProps {
  onClick: () => void;
  plcCount: number;
  pendingInviteCount: number;
}

const PlcsMenuButton: React.FC<PlcsMenuButtonProps> = ({
  onClick,
  plcCount,
  pendingInviteCount,
}) => {
  const { t } = useTranslation();
  return (
    <button
      {...tourAttr('sidebar.plcs')}
      onClick={onClick}
      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
    >
      <div className="relative w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
        <Users2 className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
        {pendingInviteCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-brand-red-primary border-2 border-white" />
        )}
      </div>
      <span className="grow text-[13px]">
        {t('sidebar.nav.groups', { defaultValue: 'My Teams' })}
      </span>
      <span className="text-xxs bg-brand-blue-lighter text-brand-blue-primary px-2 py-0.5 rounded-full font-bold">
        {plcCount}
      </span>
      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
    </button>
  );
};

export const Sidebar: React.FC = () => {
  const { t, i18n } = useTranslation();
  const buildDateLabel = formatBuildDate(i18n?.language);
  const { showConfirm } = useDialog();
  const [isOpen, setIsOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<MenuSection>('main');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const {
    user,
    signOut,
    isAdmin,
    appSettings,
    isExternalUser,
    canAccessFeature,
    roleId,
    orgId,
  } = useAuth();
  const unreadNotes = useSupportNotesUnread(useSupportNotesEnabled());
  const hasCaseload = useHasCaseload(canAccessFeature('support-staff'), isOpen);
  const noteCounts = {
    caseload: unreadTotal(unreadNotes.caseload),
    supports: unreadTotal(unreadNotes.supports),
  };
  const orgOnlyAdmin = isOrgOnlyAdmin(isAdmin, roleId, orgId);
  usePreloadAdminSettings(isAdmin === true || orgOnlyAdmin);
  const {
    dashboards,
    activeDashboard,
    isSaving,
    saveRetrying,
    clearAllWidgets,
    rosters,
    annotationActive,
    openAnnotation,
    closeAnnotation,
    isActiveBoardReadOnly,
  } = useDashboard();

  // Mount the PLC listeners once at the Sidebar level and drill the data into
  // the two consumers (`PlcsMenuButton`, `SidebarPlcs`) that are both always
  // rendered while the sidebar is open. Without this, each consumer calls
  // `usePlcs()` + `usePlcInvitations()` independently, duplicating the three
  // Firestore `onSnapshot` subscriptions (1 from usePlcs, 2 from
  // usePlcInvitations) for data that's semantically a singleton per session.
  //
  // The PLC dashboard is now a first-class route (`/plc/:id/:section`, Decision
  // 0.3) rendered by `PlcRouteHost`, which mounts its OWN `usePlcs` listener —
  // so the sidebar only needs the list while the drawer itself is open.
  //
  // Skip the PLC listeners entirely for external (no-org/free-tier) users: PLCs
  // are an org-only surface that's hidden for them below, so attaching the
  // three Firestore `onSnapshot` subscriptions (1 from usePlcs, 2 from
  // usePlcInvitations) would be pure waste. Gating on `!isExternalUser` (which
  // is false while membership resolves) means org members keep their listeners
  // unchanged.
  const plcsEnabled = isOpen && !isExternalUser;
  const plcsHook = usePlcs({ enabled: plcsEnabled });
  const plcInvitationsHook = usePlcInvitations({ enabled: plcsEnabled });

  const { isConnected: isDriveConnected } = useGoogleDrive();

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err: unknown) => {
        if (err instanceof Error) {
          console.error(
            `Error attempting to enable fullscreen: ${err.message}`
          );
        }
      });
    } else {
      if (document.exitFullscreen) {
        void document.exitFullscreen();
      }
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    const handleOpenSidebar = (e: Event) => {
      setIsOpen(true);
      const detail = (e as CustomEvent<{ section?: MenuSection }>).detail;
      if (detail?.section) setActiveSection(detail.section);
    };
    window.addEventListener('open-sidebar', handleOpenSidebar);

    return () => {
      window.removeEventListener('open-sidebar', handleOpenSidebar);
    };
  }, []);

  const [showAdminSettings, setShowAdminSettings] = useState(false);
  const [adminTabRequest, setAdminTabRequest] =
    useState<AdminSettingsTabRequest>();
  const closeAdminSettings = () => {
    setShowAdminSettings(false);
    setAdminTabRequest(undefined);
  };

  // The Playground's exit links here with ?admin-tab=playground; open that tab once admin status loads.
  const [linkedAdminTab, setLinkedAdminTab] = useState(() =>
    readAdminTabParam(window.location.search)
  );
  useEffect(() => clearAdminTabParam(), []);
  if (linkedAdminTab && isAdmin !== null) {
    setLinkedAdminTab(null);
    if (isAdmin === true && !orgOnlyAdmin) {
      setAdminTabRequest({ tab: linkedAdminTab });
      setShowAdminSettings(true);
    }
  }

  // Recording, editing and live tours can start from Admin Settings; get out of the way of the board.
  useEffect(() => {
    const clearBoard = () => {
      setShowAdminSettings(false);
      setAdminTabRequest(undefined);
      setIsOpen(false);
    };
    window.addEventListener(TOUR_RECORD_EVENT, clearBoard);
    window.addEventListener(TOUR_START_EVENT, clearBoard);
    window.addEventListener(TOUR_EDIT_EVENT, clearBoard);
    return () => {
      window.removeEventListener(TOUR_RECORD_EVENT, clearBoard);
      window.removeEventListener(TOUR_START_EVENT, clearBoard);
      window.removeEventListener(TOUR_EDIT_EVENT, clearBoard);
    };
  }, []);
  // Only admins who see the Help Center tab can be sent to it (H2, H13).
  const onOpenHelpCenter = useEffectEvent((e: Event) => {
    if (isAdmin !== true || orgOnlyAdmin) return;
    const selectId = (e as CustomEvent<HelpCenterOpenRequest | null>).detail
      ?.selectId;
    if (selectId) writeHelpCenterSelection(selectId);
    setAdminTabRequest({ tab: 'help-center' });
    setShowAdminSettings(true);
    setIsOpen(false);
  });
  useEffect(() => {
    const open = (e: Event) => onOpenHelpCenter(e);
    window.addEventListener(HELP_CENTER_OPEN_EVENT, open);
    return () => window.removeEventListener(HELP_CENTER_OPEN_EVENT, open);
  }, []);
  // A live tour starts with the menu closed and leaves it closed, as a tour start always has (C1).
  useTourFrameHold(() => {
    setIsOpen(false);
    return () => undefined;
  });
  const [settingsModalSection, setSettingsModalSection] =
    useState<SettingsSectionId | null>(null);
  const [showAssignmentsHub, setShowAssignmentsHub] = useState(false);
  const [showShortLinkQuickCreate, setShowShortLinkQuickCreate] =
    useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [lastSeenWhatsNew, setLastSeenWhatsNew] = useState<string | null>(() =>
    readLastSeenVersion()
  );
  const [isBoardsModalOpen, setIsBoardsModalOpen] = useState(false);
  const [isBackgroundsModalOpen, setIsBackgroundsModalOpen] = useState(false);
  const [isQuickAccessModalOpen, setIsQuickAccessModalOpen] = useState(false);
  const { latestVersion } = useChangelog();
  const { updateAvailable, reloadApp } = useAppVersion();
  const firstRun = useFirstRun();
  const widgetNotes = useWidgetNotesList();
  const widgetNotesInMenu = !isExternalUser;
  // Quiet start holds the badge (D7).
  const hasUnreadWhatsNew =
    !firstRun.quiet &&
    ((latestVersion !== null && latestVersion !== lastSeenWhatsNew) ||
      (widgetNotesInMenu && widgetNotes.hasUnseen));
  // A brand-new teacher's What's New starts from today, so there's no backlog when quiet start ends (D7).
  const startsFromToday =
    firstRun.firstRun && lastSeenWhatsNew === null && latestVersion !== null;
  const markWidgetNotesSeen = widgetNotes.markSeen;
  useEffect(() => {
    if (!startsFromToday) return;
    writeLastSeenVersion(latestVersion);
    if (widgetNotesInMenu) markWidgetNotesSeen();
  }, [startsFromToday, latestVersion, widgetNotesInMenu, markWidgetNotesSeen]);
  const closeWhatsNew = () => {
    setShowWhatsNew(false);
    setLastSeenWhatsNew(readLastSeenVersion());
  };

  // Keep the unread badge in sync when the modal is opened from another
  // entry point (the update toast) in the same tab, and across tabs via
  // the native `storage` event.
  useEffect(() => {
    const onSeen = (e: Event) => {
      const next = (e as CustomEvent<string | null>).detail ?? null;
      setLastSeenWhatsNew(next ?? readLastSeenVersion());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== WHATSNEW_LAST_SEEN_STORAGE_KEY) return;
      setLastSeenWhatsNew(e.newValue);
    };
    window.addEventListener(WHATSNEW_SEEN_EVENT_NAME, onSeen);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WHATSNEW_SEEN_EVENT_NAME, onSeen);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return (
    <>
      <GlassCard
        globalStyle={activeDashboard?.globalStyle}
        data-screenshot="exclude"
        data-tour-obstacle=""
        className="fixed flex items-center gap-2 p-2 rounded-full"
        style={{
          top: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
          left: 'calc(1.5rem + env(safe-area-inset-left, 0px))',
          // The ink canvas in #dashboard-ink-layer is pointer-events-auto in
          // every tool mode and covers more than the viewport, so it would
          // swallow clicks on this pill — including the pencil toggle that
          // ends annotation. Lift the pill above that layer.
          zIndex: annotationActive
            ? Z_INDEX.annotationChromeLift
            : Z_INDEX.dock,
        }}
      >
        <IconButton
          {...tourAttr('sidebar.open-menu')}
          onClick={() => setIsOpen(true)}
          icon={<Menu className="w-5 h-5" />}
          label={t('sidebar.header.openMenu')}
          variant="primary"
          size="md"
          className="shadow-brand-blue-dark/20"
        />

        <div className="h-6 w-px bg-slate-200 mx-1" />

        {(isAdmin === true || orgOnlyAdmin) && (
          <IconButton
            {...tourAttr('sidebar.admin-settings')}
            onClick={() => setShowAdminSettings(true)}
            onPointerEnter={preloadAdminSettings}
            onFocus={preloadAdminSettings}
            icon={<Settings className="w-5 h-5" />}
            label={t('sidebar.header.adminSettings')}
            variant="brand-ghost"
            size="md"
          />
        )}

        {isAdmin && (
          <IconButton
            {...tourAttr('sidebar.quick-link')}
            onClick={() => setShowShortLinkQuickCreate(true)}
            icon={<Link2 className="w-5 h-5" />}
            label="Shorten URL"
            variant="brand-ghost"
            size="md"
          />
        )}

        <IconButton
          {...tourAttr('sidebar.fullscreen')}
          onClick={toggleFullscreen}
          icon={
            isFullscreen ? (
              <Minimize className="w-5 h-5" />
            ) : (
              <Maximize className="w-5 h-5" />
            )
          }
          label={
            isFullscreen
              ? t('sidebar.header.exitFullscreen')
              : t('sidebar.header.enterFullscreen')
          }
          variant="brand-ghost"
          size="md"
        />

        {/* Pencil button is hidden on View-Only shared boards. Viewers
            can't push annotations through the live mirror (the host's
            strokes flow in read-only via the dashboard subscribe path),
            so exposing the toggle would be a dead control. */}
        {!isActiveBoardReadOnly && (
          <IconButton
            {...tourAttr('sidebar.annotate')}
            onClick={() =>
              annotationActive ? closeAnnotation() : openAnnotation()
            }
            icon={<Pencil className="w-5 h-5" />}
            label={
              annotationActive
                ? t('sidebar.header.stopAnnotating')
                : t('sidebar.header.annotateScreen')
            }
            variant="brand-ghost"
            size="md"
            className={
              annotationActive
                ? 'bg-brand-blue-lighter! text-brand-blue-primary!'
                : ''
            }
          />
        )}

        <IconButton
          {...tourAttr('sidebar.clear-board')}
          onClick={async () => {
            const confirmed = await showConfirm(
              t('sidebar.confirmClearBoard'),
              {
                title: 'Clear Board',
                variant: 'danger',
                confirmLabel: 'Clear All',
              }
            );
            if (confirmed) clearAllWidgets();
          }}
          icon={<Trash2 className="w-5 h-5" />}
          label={t('sidebar.header.clearAllWindows')}
          variant="brand-danger-ghost"
          size="md"
        />
      </GlassCard>

      {showAdminSettings && (
        <AdminSettingsSlot
          onClose={closeAdminSettings}
          tabRequest={adminTabRequest}
        />
      )}

      {settingsModalSection && (
        <SettingsModal
          initialSection={settingsModalSection}
          onClose={() => setSettingsModalSection(null)}
        />
      )}
      {showAssignmentsHub && canAccessFeature('assignments-hub') && (
        <AssignmentsHubModal onClose={() => setShowAssignmentsHub(false)} />
      )}

      {showShortLinkQuickCreate && (
        <ShortLinkQuickCreate
          onClose={() => setShowShortLinkQuickCreate(false)}
        />
      )}

      {showWhatsNew && (
        <WhatsNewModal
          isOpen={showWhatsNew}
          onClose={closeWhatsNew}
          mode="browse"
          currentVersion={__APP_VERSION__}
          updateAvailable={updateAvailable}
          onUpdate={reloadApp}
          widgetUpdates={widgetNotesInMenu ? widgetNotes : undefined}
        />
      )}

      {isBoardsModalOpen && (
        <BoardsModal onClose={() => setIsBoardsModalOpen(false)} />
      )}

      {isBackgroundsModalOpen && (
        <BackgroundsModal
          isOpen={isBackgroundsModalOpen}
          onClose={() => setIsBackgroundsModalOpen(false)}
        />
      )}

      {isQuickAccessModalOpen && (
        <QuickAccessModal
          isOpen={isQuickAccessModalOpen}
          onClose={() => setIsQuickAccessModalOpen(false)}
        />
      )}

      {isOpen && (
        <div className="fixed inset-0 z-modal flex">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => {
              setIsOpen(false);
              setActiveSection('main');
            }}
          />
          <div className="relative w-full max-w-80 h-full bg-white shadow-2xl flex flex-col p-0 animate-in slide-in-from-left duration-300 border-r border-slate-200">
            {/* Header */}
            <div className="h-16 flex items-center justify-between px-4 shrink-0 bg-brand-blue-primary text-white z-10">
              <div className="flex items-center gap-3 min-w-0">
                {activeSection !== 'main' ? (
                  <IconButton
                    {...tourAttr('sidebar.back')}
                    onClick={() => setActiveSection('main')}
                    icon={<ArrowLeft className="w-5 h-5" />}
                    label={t('sidebar.header.back')}
                    variant="ghost"
                    size="md"
                    shape="square"
                    className="-ml-1.5 text-white/80! hover:bg-white/15! hover:text-white! focus-visible:ring-white! focus-visible:ring-offset-brand-blue-primary!"
                  />
                ) : (
                  <div className="w-9 h-9 shrink-0 bg-white/15 rounded-lg flex items-center justify-center overflow-hidden">
                    {appSettings?.logoUrl ? (
                      <img
                        src={appSettings.logoUrl}
                        alt="Custom Logo"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <LayoutGrid className="w-5 h-5 text-white" />
                    )}
                  </div>
                )}
                <SectionLabel
                  as="span"
                  size="sm"
                  tracking="wider"
                  tone="white"
                  block={false}
                  className="truncate"
                >
                  {activeSection === 'main'
                    ? t('sidebar.header.classroomManager')
                    : activeSection === 'plcs'
                      ? t('sidebar.nav.groups', { defaultValue: 'My Teams' })
                      : t(`sidebar.nav.${activeSection}`, {
                          defaultValue: activeSection.replace('-', ' '),
                        })}
                </SectionLabel>
              </div>
              <IconButton
                {...tourAttr('sidebar.close-menu')}
                onClick={() => {
                  setIsOpen(false);
                  setActiveSection('main');
                }}
                icon={<X className="w-5 h-5" />}
                label={t('sidebar.header.closeMenu')}
                variant="ghost"
                size="md"
                className="text-white/80! hover:bg-white/15! hover:text-white! focus-visible:ring-white! focus-visible:ring-offset-brand-blue-primary!"
              />
            </div>

            {/* Content Area */}
            <div className="flex-1 relative overflow-clip bg-white">
              {/* MAIN MENU */}
              <nav
                className={`absolute inset-0 pt-3 pb-3 flex flex-col overflow-y-auto transition-[translate,opacity,visibility] duration-200 ease-out-strong motion-reduce:transition-[opacity,visibility] motion-reduce:translate-x-0 ${
                  activeSection === 'main'
                    ? 'translate-x-0 opacity-100 visible'
                    : '-translate-x-full opacity-0 invisible'
                }`}
              >
                {/* WORKSPACE Section */}
                <div className="px-5 mb-1.5 mt-1">
                  <span className="text-xxs font-bold text-slate-400 uppercase tracking-[0.15em]">
                    {t('sidebar.nav.workspace')}
                  </span>
                </div>
                <div className="flex flex-col px-2.5 mb-1">
                  <button
                    {...tourAttr('sidebar.boards')}
                    onClick={() => {
                      // Skip the intermediate sidebar "boards" panel — its
                      // board list duplicates what the FAB already exposes.
                      // Open the full management modal instead and close
                      // the sidebar so the user lands directly on Boards.
                      setIsBoardsModalOpen(true);
                      setIsOpen(false);
                    }}
                    className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                  >
                    <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                      <SquareSquare className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                    </div>
                    <span className="grow text-[13px]">
                      {t('sidebar.nav.boards')}
                    </span>
                    <span className="text-xxs bg-brand-blue-lighter text-brand-blue-primary px-2 py-0.5 rounded-full font-bold">
                      {dashboards.length}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                  </button>
                  <button
                    {...tourAttr('sidebar.backgrounds')}
                    onClick={() => setIsBackgroundsModalOpen(true)}
                    className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                  >
                    <div className="w-8 h-8 rounded-lg bg-pink-50 group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                      <Paintbrush className="w-4 h-4 text-pink-400 group-hover:text-brand-blue-primary transition-colors" />
                    </div>
                    <span className="grow text-[13px]">
                      {t('sidebar.nav.backgrounds')}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                  </button>
                  {canAccessFeature('library-page') && (
                    <button
                      {...tourAttr('sidebar.library')}
                      onClick={() => {
                        spaNavigate('/library', LIBRARY_FROM_SIDEBAR);
                        setIsOpen(false);
                      }}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <Library className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.library', { defaultValue: 'Library' })}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  )}
                  {canAccessFeature('analysis') && (
                    <button
                      {...tourAttr('sidebar.analysis')}
                      onClick={() => {
                        spaNavigate('/analysis');
                        setIsOpen(false);
                      }}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <ChartColumn className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.analysis', {
                          defaultValue: 'Analysis',
                        })}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  )}
                  {/* Gradebook replaces Assignments; the hub stays for teachers without the flag. */}
                  {canAccessFeature('gradebook') ? (
                    <button
                      {...tourAttr('sidebar.gradebook')}
                      onClick={() => {
                        spaNavigate('/gradebook');
                        setIsOpen(false);
                      }}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <BookOpenCheck className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.gradebook', {
                          defaultValue: 'Gradebook',
                        })}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  ) : canAccessFeature('assignments-hub') ? (
                    <button
                      {...tourAttr('sidebar.assignments')}
                      onClick={() => {
                        setShowAssignmentsHub(true);
                        setIsOpen(false);
                      }}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <ClipboardList className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.assignments', {
                          defaultValue: 'Assignments',
                        })}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  ) : null}
                  {hasCaseload && (
                    <button
                      {...tourAttr('sidebar.caseload')}
                      onClick={() => {
                        spaNavigate('/caseload');
                        setIsOpen(false);
                      }}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <UsersRound className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.caseload', {
                          defaultValue: 'Caseload',
                        })}
                      </span>
                      {noteCounts.caseload > 0 && (
                        <span className="text-xxs bg-brand-blue-lighter text-brand-blue-primary px-2 py-0.5 rounded-full font-bold">
                          {noteCounts.caseload}
                          <span className="sr-only"> new notes</span>
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  )}
                  {canAccessFeature('support-staff') && rosters.length > 0 && (
                    <button
                      {...tourAttr('sidebar.student-supports')}
                      onClick={() => {
                        spaNavigate('/student-supports');
                        setIsOpen(false);
                      }}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <HeartHandshake className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.studentSupports', {
                          defaultValue: 'Student supports',
                        })}
                      </span>
                      {noteCounts.supports > 0 && (
                        <span className="text-xxs bg-brand-blue-lighter text-brand-blue-primary px-2 py-0.5 rounded-full font-bold">
                          {noteCounts.supports}
                          <span className="sr-only"> new notes</span>
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  )}
                  {/* Org-only surfaces: My Classes (incl. ClassLink import),
                      My Teams, and My Building(s). Hidden for external (no-org/
                      free-tier) users — buildings/PLCs/ClassLink are all org
                      concepts. `isExternalUser` is false while membership
                      resolves, so org/internal members never see these flicker
                      off during load. */}
                  {!isExternalUser && (
                    <>
                      <button
                        {...tourAttr('sidebar.classes')}
                        onClick={() => setActiveSection('classes')}
                        className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                      >
                        <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                          <Users className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                        </div>
                        <span className="grow text-[13px]">
                          {t('sidebar.nav.classes', {
                            defaultValue: 'My Classes',
                          })}
                        </span>
                        <span className="text-xxs bg-brand-blue-lighter text-brand-blue-primary px-2 py-0.5 rounded-full font-bold">
                          {rosters.length}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                      </button>
                      <PlcsMenuButton
                        onClick={() => setActiveSection('plcs')}
                        plcCount={plcsHook.plcs.length}
                        pendingInviteCount={
                          plcInvitationsHook.pendingInvites.length
                        }
                      />
                    </>
                  )}
                </div>

                <div className="mx-5 my-2.5 border-t border-slate-100" />

                {/* CUSTOMIZE Section */}
                <div className="px-5 mb-1.5">
                  <span className="text-xxs font-bold text-slate-400 uppercase tracking-[0.15em]">
                    {t('sidebar.nav.configuration', {
                      defaultValue: 'Customize',
                    })}
                  </span>
                </div>
                <div className="flex flex-col px-2.5 mb-1">
                  <button
                    {...tourAttr('sidebar.profile-settings')}
                    onClick={() => {
                      // Settings is a focused modal with its own rail; close
                      // the drawer so we don't stack modal-over-drawer.
                      setSettingsModalSection('profile');
                      setIsOpen(false);
                      setActiveSection('main');
                    }}
                    className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                  >
                    <div className="w-8 h-8 rounded-lg bg-brand-blue-lighter group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                      <SlidersHorizontal className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
                    </div>
                    <span className="grow text-[13px]">
                      {t('settings.profileAndSettings', {
                        defaultValue: 'Profile & Settings',
                      })}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                  </button>
                  <button
                    {...tourAttr('sidebar.quick-access')}
                    onClick={() => setIsQuickAccessModalOpen(true)}
                    className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                  >
                    <div className="w-8 h-8 rounded-lg bg-amber-50 group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                      <Zap className="w-4 h-4 text-amber-400 group-hover:text-brand-blue-primary transition-colors" />
                    </div>
                    <span className="grow text-[13px]">
                      {t('sidebar.nav.quickAccess', {
                        defaultValue: 'Quick Access',
                      })}
                    </span>
                    <StatusBadge tone="warn" uppercase={false}>
                      {activeDashboard?.settings?.quickAccessWidgets?.length ??
                        0}
                      /2
                    </StatusBadge>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                  </button>
                </div>

                <div className="mx-5 my-2.5 border-t border-slate-100" />

                {/* ACCOUNT Section */}
                <div className="px-5 mb-1.5">
                  <span className="text-xxs font-bold text-slate-400 uppercase tracking-[0.15em]">
                    {t('sidebar.nav.account', { defaultValue: 'Account' })}
                  </span>
                </div>
                <div className="flex flex-col px-2.5">
                  {/* Google Drive backup/sync is a Google-API feature excluded
                      from the free tier (docs/wide-distro-plan.md Phase 3:
                      "excludes all Google-API features"). Hide the entry for
                      external (no-org/free-tier) users so they never connect
                      Drive — keeping their boards Firestore-only and the Sheets
                      export inert. `isExternalUser` is false while membership
                      resolves, so org/internal members are unaffected. */}
                  {!isExternalUser && (
                    <button
                      {...tourAttr('sidebar.google-drive')}
                      onClick={() => setActiveSection('google-drive')}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-blue-50 group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <GoogleDriveIcon className="w-4 h-4" />
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.googleDrive', {
                          defaultValue: 'Google Drive',
                        })}
                      </span>
                      <div
                        className={`w-2 h-2 rounded-full shrink-0 ${isDriveConnected ? 'bg-emerald-500' : 'bg-amber-400'}`}
                      />
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  )}
                  {/* "What's New" / announcements: org-only surface, hidden for
                      external (no-org/free-tier) users along with the other org
                      menu items. `isExternalUser` is false during the
                      membership-loading window, so org members never see it
                      flicker off. */}
                  {!isExternalUser && (
                    <button
                      {...tourAttr('sidebar.whats-new')}
                      onClick={() => setShowWhatsNew(true)}
                      className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
                    >
                      <div className="relative w-8 h-8 rounded-lg bg-emerald-50 group-hover:bg-brand-blue-lighter flex items-center justify-center transition-colors shrink-0">
                        <Sparkles className="w-4 h-4 text-emerald-500 group-hover:text-brand-blue-primary transition-colors" />
                        {hasUnreadWhatsNew && (
                          <span
                            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-brand-red-primary border-2 border-white"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <span className="grow text-[13px]">
                        {t('sidebar.nav.whatsNew', {
                          defaultValue: "What's New",
                        })}
                      </span>
                      {hasUnreadWhatsNew && (
                        <>
                          <span className="sr-only">
                            {t('sidebar.nav.whatsNewSrAnnouncement', {
                              defaultValue: 'New release notes available',
                            })}
                          </span>
                          <span
                            className="text-xxs font-bold text-brand-red-primary group-hover:text-brand-red-dark uppercase tracking-wide transition-colors"
                            aria-hidden="true"
                          >
                            {t('sidebar.nav.whatsNewBadge', {
                              defaultValue: 'New',
                            })}
                          </span>
                        </>
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
                    </button>
                  )}
                  <SidebarGettingStarted
                    onOpen={() => {
                      setIsOpen(false);
                      setActiveSection('main');
                    }}
                  />
                </div>
              </nav>

              {/* Org-only section panels (Classes / PLCs / Buildings). Not
                  rendered for external (no-org/free-tier) users — their menu
                  buttons are hidden above, so the panels are unreachable, but
                  skipping them entirely is defense-in-depth (and avoids passing
                  the disabled PLC hook's empty data into SidebarPlcs).
                  `isExternalUser` is false while membership resolves. */}
              {!isExternalUser && (
                <>
                  {/* CLASSES SECTION */}
                  <SidebarClasses isVisible={activeSection === 'classes'} />

                  {/* PLCS SECTION */}
                  <SidebarPlcs
                    isVisible={activeSection === 'plcs'}
                    plcs={plcsHook.plcs}
                    plcsLoading={plcsHook.loading}
                    createPlc={plcsHook.createPlc}
                    leavePlc={plcsHook.leavePlc}
                    deletePlc={plcsHook.deletePlc}
                    pendingInvites={plcInvitationsHook.pendingInvites}
                    onOpenDashboard={(plcId) => {
                      // Navigate to the first-class PLC route (Decision 0.3)
                      // instead of opening an overlay. Close the drawer + reset
                      // the section so returning to the board lands on the main
                      // menu.
                      setIsOpen(false);
                      setActiveSection('main');
                      spaNavigate(buildPlcPath(plcId));
                    }}
                  />
                </>
              )}

              {/* STYLE / LANGUAGE / PREFERENCES — now consolidated into the
                  SettingsModal (opened from the "Settings" entry above). */}

              {/* GOOGLE DRIVE SECTION */}
              {!isExternalUser && (
                <SidebarGoogleDrive
                  isVisible={activeSection === 'google-drive'}
                />
              )}
            </div>

            {/* Footer */}
            <footer className="mt-auto border-t border-slate-200 bg-slate-50/50">
              <div className="px-4 py-3 flex items-center gap-3">
                <div className="relative shrink-0">
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user?.displayName ?? ''}
                      className="w-8 h-8 rounded-full object-cover ring-1 ring-slate-200 shadow-xs"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-brand-blue-primary flex items-center justify-center text-xxs font-bold text-white shadow-xs">
                      {user?.displayName?.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white" />
                </div>
                <div className="flex flex-col min-w-0 grow">
                  <span className="text-xxs font-bold text-slate-900 truncate">
                    {user?.displayName}
                  </span>
                  <span className="text-xxs text-slate-500 truncate">
                    {user?.email}
                  </span>
                </div>

                <div className="flex items-center gap-2 mr-1">
                  {/* Sync Status */}
                  <div
                    className={`transition-colors duration-500 ${
                      isSaving || saveRetrying
                        ? 'text-amber-500'
                        : 'text-emerald-500'
                    }`}
                    title={
                      saveRetrying
                        ? t('sidebar.header.saveRetryingTooltip')
                        : isSaving
                          ? t('sidebar.header.syncingChanges')
                          : t('sidebar.header.allChangesSavedTooltip')
                    }
                  >
                    {saveRetrying ? (
                      <CloudAlert className="w-4 h-4" />
                    ) : isSaving ? (
                      <Cloud className="w-4 h-4 animate-pulse" />
                    ) : (
                      <CloudCheck className="w-4 h-4" />
                    )}
                  </div>

                  {/* Drive Status */}
                  <div className="relative">
                    <div
                      className={`transition-[filter,opacity] duration-500 ${
                        isDriveConnected ? '' : 'grayscale opacity-30'
                      }`}
                      title={
                        isDriveConnected
                          ? t('sidebar.header.googleDriveConnected')
                          : t('sidebar.header.googleDriveDisconnected')
                      }
                    >
                      <GoogleDriveIcon className="w-4 h-4" />
                    </div>
                    {!isDriveConnected && (
                      <div className="absolute -top-1 -right-1 bg-white rounded-full">
                        <AlertCircle className="w-2.5 h-2.5 text-brand-red-primary fill-white" />
                      </div>
                    )}
                  </div>
                </div>

                <IconButton
                  {...tourAttr('sidebar.sign-out')}
                  onClick={() => void signOut()}
                  icon={<LogOut className="w-4 h-4" />}
                  label={t('sidebar.header.signOut')}
                  variant="ghost"
                  size="sm"
                />
              </div>
              <div className="px-4 pb-3 flex justify-between items-center">
                <span
                  className="text-xxs text-slate-400"
                  title={t('sidebar.header.buildId', {
                    version: __APP_VERSION__,
                    build: __APP_BUILD_ID__,
                  })}
                >
                  {buildDateLabel &&
                    t('sidebar.header.lastUpdated', { date: buildDateLabel })}
                </span>
                <div className="flex items-center gap-3">
                  <DevGradebookDemoButton />
                  <DevSyncFromProdButton />
                </div>
              </div>
            </footer>
          </div>
        </div>
      )}
    </>
  );
};
