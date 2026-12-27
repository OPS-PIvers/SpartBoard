import React, { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { parseGradebookPath } from '@/utils/gradebookPath';
import { isGettingStartedRoute } from '@/config/gettingStarted';
import { useReconcileExpiredSubShares } from '@/hooks/useReconcileExpiredSubShares';
import { usePendingTeammateQuizCopies } from '@/hooks/usePendingTeammateQuizCopies';
import { CustomWidgetsProvider } from '@/context/CustomWidgetsContext';
import { SavedWidgetsProvider } from '@/context/SavedWidgetsContext';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import { UpdateNotification } from '@/components/layout/UpdateNotification';
import { DriveDisconnectBanner } from '@/components/common/DriveDisconnectBanner';
import { DriveOfflineGrantCard } from '@/components/common/DriveOfflineGrantCard';
import { SchoologyLinkNudge } from '@/components/classes/SchoologyLinkNudge';
import { SPA_NAVIGATE_EVENT, parsePlcPath } from '@/utils/plcPath';
import { useAuth } from '@/context/useAuth';
import { PageLoader } from '@/components/common/PageLoader';
import { ForceReloadWatcher } from '@/components/layout/ForceReloadWatcher';

const GettingStartedWelcome = lazy(() =>
  import('@/components/gettingStarted/GettingStartedWelcome').then(
    (module) => ({ default: module.GettingStartedWelcome })
  )
);
const FirstRunSetup = lazy(() =>
  import('@/components/gettingStarted/FirstRunSetup').then((module) => ({
    default: module.FirstRunSetup,
  }))
);
const StarterBoardGate = lazy(() =>
  import('@/components/gettingStarted/StarterBoardGate').then((module) => ({
    default: module.StarterBoardGate,
  }))
);
const MobileRemoteApp = lazy(() =>
  import('@/components/remote/MobileRemoteView').then((module) => ({
    default: module.MobileRemoteView,
  }))
);
const DashboardView = lazy(() =>
  import('@/components/layout/DashboardView').then((module) => ({
    default: module.DashboardView,
  }))
);
const PlcRouteHost = lazy(() =>
  import('@/components/plc/PlcRouteHost').then((module) => ({
    default: module.PlcRouteHost,
  }))
);
const GradebookRouteHost = lazy(() =>
  import('@/components/gradebook/GradebookRouteHost').then((module) => ({
    default: module.GradebookRouteHost,
  }))
);
const LibraryRouteHost = lazy(() =>
  import('@/components/libraryPage/LibraryRouteHost').then((module) => ({
    default: module.LibraryRouteHost,
  }))
);
const CaseloadRouteHost = lazy(() =>
  import('@/components/supportStaff/caseload/CaseloadRouteHost').then(
    (module) => ({ default: module.CaseloadRouteHost })
  )
);
const GettingStartedPage = lazy(() =>
  import('@/components/gettingStarted/GettingStartedPage').then((module) => ({
    default: module.GettingStartedPage,
  }))
);
const AdminWeatherFetcher = lazy(() =>
  import('@/components/admin/AdminWeatherFetcher').then((module) => ({
    default: module.AdminWeatherFetcher,
  }))
);
const AdminCalendarFetcher = lazy(() =>
  import('@/components/admin/AdminCalendarFetcher').then((module) => ({
    default: module.AdminCalendarFetcher,
  }))
);
const AnalysisRouteHost = lazy(() =>
  import('@/components/analysis/AnalysisRouteHost').then((module) => ({
    default: module.AnalysisRouteHost,
  }))
);
const StudentSupportsRouteHost = lazy(() =>
  import('@/components/supportStaff/studentSupports/StudentSupportsRouteHost').then(
    (module) => ({ default: module.StudentSupportsRouteHost })
  )
);

const FullPageLoader = () => <PageLoader />;

const OverBoardLoader = () => (
  <PageLoader className="fixed inset-0 z-modal bg-slate-50" />
);

function subscribePathname(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(SPA_NAVIGATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(SPA_NAVIGATE_EVENT, onChange);
  };
}
const getPathnameSnapshot = (): string => window.location.pathname;
function usePathname(): string {
  return useSyncExternalStore(subscribePathname, getPathnameSnapshot);
}

const AppContent: React.FC = () => {
  const pathname = usePathname();
  const {
    user,
    isAdmin,
    profileLoaded,
    setupCompleted,
    roleId,
    isStudentRole,
    roleResolved,
    googleAccessToken,
    refreshGoogleToken,
    signOut,
    canAccessFeature,
    globalPermissionsLoaded,
    returningTeacherChecked,
  } = useAuth();
  const {
    loading: dashLoading,
    activeDashboard,
    driveService,
    addToast,
  } = useDashboard();

  useReconcileExpiredSubShares({
    uid: user?.uid ?? null,
    email: user?.email ?? null,
    driveService,
    onPartialFailure: () => {
      addToast(
        'A substitute can still open some class lists. Reconnect Google Drive to remove their access.',
        'error'
      );
    },
  });

  usePendingTeammateQuizCopies({
    uid: user?.uid ?? null,
    googleAccessToken,
    refreshGoogleToken,
    onCopyAdded: ({ title, requestedByName }) => {
      addToast(
        `${requestedByName} printed response sheets for "${title}", so it has been added to your quiz library.`,
        'info'
      );
    },
  });

  const isStudent = isStudentRole || roleId === 'student';
  useEffect(() => {
    if (!profileLoaded || !roleResolved || !isStudent) return;

    if (isStudentRole) {
      window.location.replace('/my-assignments');
      return;
    }

    void Promise.race([
      signOut().catch((err) => {
        console.error(
          '[AppContent] Failed to sign legacy student out before redirect:',
          err
        );
      }),
      new Promise<void>((resolve) => window.setTimeout(resolve, 2000)),
    ]).then(() => {
      window.location.replace('/my-assignments');
    });
  }, [profileLoaded, roleResolved, isStudent, isStudentRole, signOut]);

  if (!roleResolved || isStudent) {
    return <FullPageLoader />;
  }

  if (!profileLoaded || dashLoading || !activeDashboard) {
    return <FullPageLoader />;
  }

  if (!setupCompleted) {
    if (
      !returningTeacherChecked ||
      !globalPermissionsLoaded ||
      isAdmin === null
    )
      return <FullPageLoader />;
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FirstRunSetup fallback={<FullPageLoader />} />
      </Suspense>
    );
  }

  const plcParsed = pathname.startsWith('/plc') ? parsePlcPath(pathname) : null;
  const isPlcRoute =
    plcParsed !== null && (pathname === '/plc' || plcParsed.plcId !== null);
  const gradebookParsed = canAccessFeature('gradebook')
    ? parseGradebookPath(pathname)
    : null;

  return (
    <Suspense fallback={<FullPageLoader />}>
      {isAdmin && (
        <>
          <AdminWeatherFetcher />
          <AdminCalendarFetcher />
        </>
      )}
      <DashboardView />
      <UpdateNotification />
      <ForceReloadWatcher />
      <DriveDisconnectBanner />
      <DriveOfflineGrantCard />
      <SchoologyLinkNudge />
      {pathname === '/' && (
        <Suspense fallback={null}>
          <StarterBoardGate />
          <GettingStartedWelcome />
        </Suspense>
      )}
      {isPlcRoute && plcParsed && (
        <Suspense fallback={<OverBoardLoader />}>
          <PlcRouteHost parsed={plcParsed} />
        </Suspense>
      )}
      {gradebookParsed && (
        <Suspense fallback={<OverBoardLoader />}>
          <GradebookRouteHost parsed={gradebookParsed} />
        </Suspense>
      )}
      {pathname === '/library' && canAccessFeature('library-page') && (
        <Suspense fallback={<OverBoardLoader />}>
          <LibraryRouteHost />
        </Suspense>
      )}
      {pathname === '/analysis' && canAccessFeature('analysis') && (
        <Suspense fallback={<OverBoardLoader />}>
          <AnalysisRouteHost />
        </Suspense>
      )}
      {pathname === '/caseload' && canAccessFeature('support-staff') && (
        <Suspense fallback={<OverBoardLoader />}>
          <CaseloadRouteHost />
        </Suspense>
      )}
      {pathname === '/student-supports' &&
        canAccessFeature('support-staff') && (
          <Suspense fallback={<OverBoardLoader />}>
            <StudentSupportsRouteHost />
          </Suspense>
        )}
      {isGettingStartedRoute(pathname) && (
        <Suspense fallback={<OverBoardLoader />}>
          <GettingStartedPage />
        </Suspense>
      )}
    </Suspense>
  );
};

export const TeacherApp: React.FC<{ isRemote: boolean }> = ({ isRemote }) => (
  <CustomWidgetsProvider>
    <SavedWidgetsProvider>
      <DashboardProvider>
        {isRemote ? (
          <Suspense fallback={<OverBoardLoader />}>
            <MobileRemoteApp />
          </Suspense>
        ) : (
          <AppContent />
        )}
      </DashboardProvider>
    </SavedWidgetsProvider>
  </CustomWidgetsProvider>
);
