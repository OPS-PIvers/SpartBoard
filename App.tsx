import React, { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import { hasStoredTeacherSession } from './utils/teacherSession';
import { DialogProvider } from './context/DialogContext';
import { DialogContainer } from './components/common/DialogContainer';
import { PageLoader } from './components/common/PageLoader';
import { pageOnceLoaded } from './utils/pageOnceLoaded';
import { ForceReloadWatcher } from './components/layout/ForceReloadWatcher';
import { isConfigured, isAuthBypass } from './config/firebase';
import { StudentProvider } from './components/student/StudentContexts';
import {
  StudentAuthProvider,
  RequireStudentAuth,
} from './context/StudentAuthContext';
import { StudentIdleTimeoutGuard } from './components/student/StudentIdleTimeoutGuard';
import { StudentOfflineBanner } from './components/common/StudentOfflineBanner';
import {
  getStudentPreview,
  getViewAsTabState,
  isStudentPreviewTab,
  isViewAsTab,
  subscribeViewAsTab,
} from './utils/viewAsTab';
import { ViewAsGate } from './context/ViewAsContext';
import { ViewAsBanner } from './components/viewAs/ViewAsBanner';
import { StudentPreviewGate } from './components/viewAs/StudentPreviewGate';
import { StudentTours } from './components/student/tours/StudentTours';
import {
  CERTIFICATE_CHECK_PATH,
  PROFESSIONAL_LEARNING_PATH,
  inLearningFrame,
} from './config/professionalLearning';
import { EmbeddedContinue } from './components/professionalLearning/EmbeddedContinue';
import { watchFrameReady } from '@/utils/learningFrameReady';
import { preloadableLazy } from '@/utils/preloadableLazy';
import { lazyNamed } from '@/utils/lazyNamed';
import { devRouteFor, type DevRoute } from '@/components/dev/devRoutes';

watchFrameReady();

const { Component: TeacherApp, preload: loadTeacherApp } = preloadableLazy(() =>
  import('./components/layout/TeacherApp').then((module) => module.TeacherApp)
);
const preloadTeacherApp = (isRemote: boolean): void => {
  loadTeacherApp().catch(() => undefined);
  (isRemote
    ? import('./components/remote/MobileRemoteView')
    : import('./components/layout/DashboardView')
  ).catch(() => undefined);
};
const ShortLinkRedirect = lazyNamed(
  () => import('./components/common/ShortLinkRedirect'),
  'ShortLinkRedirect'
);
const StudentPreviewRecorder = lazyNamed(
  () => import('./components/student/tours/StudentPreviewRecorder'),
  'StudentPreviewRecorder'
);
const StudentApp = lazyNamed(
  () => import('./components/student/StudentApp'),
  'StudentApp'
);
const { Component: QuizStudentApp, preload: preloadQuizStudentApp } =
  pageOnceLoaded(
    () =>
      import('./components/quiz/QuizStudentApp').then(
        (module) => module.QuizStudentApp
      ),
    <PageLoader />
  );
const NextUpStudentApp = lazyNamed(
  () => import('./components/student/NextUpStudentApp'),
  'NextUpStudentApp'
);
const VideoActivityStudentApp = lazyNamed(
  () => import('./components/videoActivity/VideoActivityStudentApp'),
  'VideoActivityStudentApp'
);
const ClassroomAddonStudentSpike = lazyNamed(
  () => import('./components/classroomAddon/StudentSpikeRoute'),
  'ClassroomAddonStudentSpike'
);
const ClassroomAddonTeacherSpike = lazyNamed(
  () => import('./components/classroomAddon/TeacherDiscoveryRoute'),
  'ClassroomAddonTeacherSpike'
);
const ClassroomAddonTeacherReview = lazy(() =>
  Promise.all([
    import('./components/classroomAddon/TeacherReviewRoute'),
    import('./context/DashboardContext'),
  ]).then(
    ([{ ClassroomAddonTeacherReview: Review }, { DashboardProvider }]) => ({
      default: () => (
        <DashboardProvider>
          <Review />
        </DashboardProvider>
      ),
    })
  )
);
const LtiLaunchPage = lazyNamed(
  () => import('@/components/lti/LtiLaunchPage'),
  'LtiLaunchPage'
);
const LtiDeepLinkPicker = lazyNamed(
  () => import('@/components/lti/LtiDeepLinkPicker'),
  'LtiDeepLinkPicker'
);
const ActivityWallStudentApp = lazyNamed(
  () => import('./components/activityWall/ActivityWallStudentApp'),
  'ActivityWallStudentApp'
);
const ActivityWallGalleryView = lazyNamed(
  () => import('./components/activityWall/ActivityWallGalleryView'),
  'ActivityWallGalleryView'
);
const PollVoteApp = lazyNamed(
  () => import('./components/poll/PollVoteApp'),
  'PollVoteApp'
);
const MiniAppStudentApp = lazyNamed(
  () => import('./components/miniApp/MiniAppStudentApp'),
  'MiniAppStudentApp'
);
const GuidedLearningStudentApp = lazyNamed(
  () => import('./components/guidedLearning/GuidedLearningStudentApp'),
  'GuidedLearningStudentApp'
);
const FlashcardStaffRoute = lazyNamed(
  () => import('./components/flashcards/FlashcardStaffRoute'),
  'FlashcardStaffRoute'
);
const FlashcardAssignmentPage = lazyNamed(
  () => import('./components/flashcards/FlashcardAssignmentPage'),
  'FlashcardAssignmentPage'
);
const PublicFlashcardsPage = lazyNamed(
  () => import('./components/flashcards/PublicFlashcardsPage'),
  'PublicFlashcardsPage'
);
const { Component: StudentLoginPage, preload: preloadStudentLoginPage } =
  pageOnceLoaded(
    () =>
      import('./components/student/StudentLoginPage').then(
        (module) => module.StudentLoginPage
      ),
    <PageLoader />
  );
const { Component: MyAssignmentsPage, preload: preloadMyAssignmentsPage } =
  pageOnceLoaded(
    () =>
      import('./components/student/MyAssignmentsPage').then(
        (module) => module.MyAssignmentsPage
      ),
    <PageLoader />
  );
const ProjectStudentPage = lazyNamed(
  () => import('./components/student/ProjectStudentPage'),
  'ProjectStudentPage'
);
const AboutPage = lazyNamed(
  () => import('./components/landing/AboutPage'),
  'AboutPage'
);
const RequestRolloutPage = lazyNamed(
  () => import('./components/landing/RequestRolloutPage'),
  'RequestRolloutPage'
);
const WebTourIntakePage = lazyNamed(
  () => import('./components/tours/web/WebTourIntakePage'),
  'WebTourIntakePage'
);
const FamilyPage = lazyNamed(
  () => import('./components/family/FamilyPage'),
  'FamilyPage'
);
const PublicTourPage = lazyNamed(
  () => import('./components/tours/publicLink/PublicTourPage'),
  'PublicTourPage'
);
const WebTourHubPage = lazyNamed(
  () => import('./components/tours/web/WebTourHubPage'),
  'WebTourHubPage'
);
const PlaygroundGate = lazyNamed(
  () => import('./components/playground/PlaygroundGate'),
  'PlaygroundGate'
);
const PlaygroundWidgetPage = lazyNamed(
  () => import('./components/playground/workingWidget/PlaygroundWidgetPage'),
  'PlaygroundWidgetPage'
);
const WebToursGate = lazyNamed(
  () => import('./components/tours/web/WebToursGate'),
  'WebToursGate'
);
const CertificateCheckPage = lazyNamed(
  () => import('./components/professionalLearning/check/CertificateCheckPage'),
  'CertificateCheckPage'
);
const ProfessionalLearningGate = lazyNamed(
  () => import('./components/professionalLearning/ProfessionalLearningGate'),
  'ProfessionalLearningGate'
);
const SignInPage = lazyNamed(
  () => import('./components/auth/SignInPage'),
  'SignInPage'
);
const DeactivatedScreen = lazyNamed(
  () => import('./components/auth/DeactivatedScreen'),
  'DeactivatedScreen'
);
const UnlicensedScreen = lazyNamed(
  () => import('./components/auth/UnlicensedScreen'),
  'UnlicensedScreen'
);
const RoleUnconfirmedScreen = lazyNamed(
  () => import('./components/auth/RoleUnconfirmedScreen'),
  'RoleUnconfirmedScreen'
);
const InviteAcceptance = lazyNamed(
  () => import('./components/auth/InviteAcceptance'),
  'InviteAcceptance'
);
const ClaudeConnectPage = lazyNamed(
  () => import('./components/claudeConnector/ConnectPage'),
  'ConnectPage'
);
const ClaudePictureUploadPage = lazyNamed(
  () => import('./components/claudeConnector/PictureUploadPage'),
  'PictureUploadPage'
);
const PlcInviteAcceptance = lazyNamed(
  () => import('./components/auth/PlcInviteAcceptance'),
  'PlcInviteAcceptance'
);
const SubsApp = lazyNamed(() => import('./components/subs/SubsApp'), 'SubsApp');
const SpotifyCallback = lazyNamed(
  () => import('./components/spotify/SpotifyCallback'),
  'SpotifyCallback'
);
const ConverterPage = lazyNamed(
  () => import('./components/converter/ConverterPage'),
  'ConverterPage'
);
const PrivacyPolicyPage = lazyNamed(
  () => import('./components/legal/PrivacyPolicyPage'),
  'PrivacyPolicyPage'
);
const TermsOfServicePage = lazyNamed(
  () => import('./components/legal/TermsOfServicePage'),
  'TermsOfServicePage'
);
const SupportPage = lazyNamed(
  () => import('./components/legal/SupportPage'),
  'SupportPage'
);
const {
  Component: WritingAssignmentPage,
  preload: preloadWritingAssignmentPage,
} = pageOnceLoaded(
  () =>
    import('./components/student/writing/WritingAssignmentPage').then(
      (module) => module.WritingAssignmentPage
    ),
  <PageLoader />
);
const isQuizPath = (pathname: string) =>
  pathname === '/quiz' || pathname.startsWith('/quiz/');
const isWritingAssignmentPath = (pathname: string) =>
  pathname.startsWith('/writing/');
const isStudentLoginPath = (pathname: string) =>
  pathname === '/student/login' || pathname.startsWith('/student/login/');
const isMyAssignmentsPath = (pathname: string) =>
  pathname === '/my-assignments' || pathname.startsWith('/my-assignments/');

const preloadStudentPage = (pathname: string): void => {
  if (isQuizPath(pathname)) void preloadQuizStudentApp();
  else if (isMyAssignmentsPath(pathname)) void preloadMyAssignmentsPage();
  else if (isStudentLoginPath(pathname)) void preloadStudentLoginPage();
  else if (isWritingAssignmentPath(pathname))
    void preloadWritingAssignmentPage();
};
preloadStudentPage(window.location.pathname);

const FullPageLoader = () => <PageLoader />;

const whenLoaded = (page: React.ReactElement) => (
  <Suspense fallback={<FullPageLoader />}>{page}</Suspense>
);

const withAuth = (page: React.ReactElement) => (
  <AuthProvider>{page}</AuthProvider>
);

const withDialogs = (page: React.ReactElement) => (
  <DialogProvider>
    {page}
    <DialogContainer />
  </DialogProvider>
);

const studentPage = (
  page: React.ReactElement,
  { offlineBanner = false, tours = false } = {}
) => (
  <DialogProvider>
    <StudentIdleTimeoutGuard />
    {offlineBanner && <StudentOfflineBanner />}
    {whenLoaded(page)}
    {tours && <StudentTours />}
    <DialogContainer />
  </DialogProvider>
);

const AuthenticatedApp: React.FC<{ isRemote?: boolean }> = ({
  isRemote = false,
}) => {
  const {
    user,
    loading,
    accessDeactivated,
    roleUnconfirmed,
    signInUnlicensed,
    isAdmin,
    signOut,
  } = useAuth();

  const teacherExpected = user
    ? true
    : loading && !accessDeactivated && hasStoredTeacherSession();
  useEffect(() => {
    if (teacherExpected) preloadTeacherApp(isRemote);
  }, [teacherExpected, isRemote]);

  useEffect(() => {
    if (accessDeactivated && user) {
      void signOut().catch((err) => {
        console.error(
          '[AuthenticatedApp] sign-out on deactivation failed',
          err
        );
      });
    }
  }, [accessDeactivated, user, signOut]);

  if (accessDeactivated) {
    return whenLoaded(<DeactivatedScreen />);
  }

  if (!user) {
    if (loading) {
      return <FullPageLoader />;
    }
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SignInPage minimal={isRemote} />
      </Suspense>
    );
  }

  if (signInUnlicensed) {
    return whenLoaded(<UnlicensedScreen />);
  }

  if (roleUnconfirmed && isAdmin !== true) {
    if (isAdmin === null) return <FullPageLoader />;
    return whenLoaded(<RoleUnconfirmedScreen />);
  }

  return (
    <Suspense key="teacher" fallback={<FullPageLoader />}>
      <TeacherApp isRemote={isRemote} />
    </Suspense>
  );
};

const StudentPreviewApp: React.FC = () => {
  const page = useSyncExternalStore(
    subscribeViewAsTab,
    () => getViewAsTabState().studentPage
  );
  if (page === 'my-assignments')
    return (
      <StudentAuthProvider>
        <RequireStudentAuth>
          <MyAssignmentsPage />
        </RequireStudentAuth>
      </StudentAuthProvider>
    );
  switch (getStudentPreview()?.kind) {
    case 'quiz':
      return <QuizStudentApp />;
    case 'video-activity':
      return <VideoActivityStudentApp />;
    case 'guided-learning':
      return <GuidedLearningStudentApp />;
    case 'activity-wall':
      return <ActivityWallStudentApp />;
    default:
      return null;
  }
};

const signedInStudentPage = (
  page: React.ReactElement,
  {
    before,
    after,
  }: { before?: React.ReactElement; after?: React.ReactElement } = {}
) => (
  <DialogProvider>
    <StudentAuthProvider>
      <RequireStudentAuth>
        {before}
        {whenLoaded(page)}
        {after}
      </RequireStudentAuth>
    </StudentAuthProvider>
    <DialogContainer />
  </DialogProvider>
);

const joinPage = (page: React.ReactElement) => (
  <DialogProvider>
    <StudentIdleTimeoutGuard stampOnly />
    {page}
    <DialogContainer />
  </DialogProvider>
);

const teacherPage = (page: React.ReactElement) => withDialogs(withAuth(page));

const devPage = ({ Page, within }: DevRoute) => {
  const page = whenLoaded(<Page />);
  if (within === 'dialogs') return withDialogs(page);
  return within === 'auth' ? withAuth(page) : page;
};

const searchParam = (name: string) =>
  new URLSearchParams(window.location.search).get(name);

const ConfigurationRequired = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
    <div className="max-w-md w-full bg-white rounded-xl shadow-lg p-8 text-center">
      <h1 className="text-2xl font-bold text-slate-800 mb-4">
        Configuration Required
      </h1>
      <p className="text-slate-600 mb-6">
        The application is missing Firebase configuration credentials. Please
        check your environment variables or <code>.env</code> file.
      </p>
      <div className="bg-slate-100 p-4 rounded-lg text-left overflow-x-auto">
        <code className="text-sm text-slate-700">
          VITE_FIREBASE_API_KEY=...
          <br />
          VITE_FIREBASE_AUTH_DOMAIN=...
          <br />
          VITE_FIREBASE_PROJECT_ID=...
        </code>
      </div>
    </div>
  </div>
);

interface Route {
  matches: (pathname: string) => boolean;
  render: () => React.ReactElement;
}

const at =
  (...paths: string[]) =>
  (pathname: string) =>
    paths.includes(pathname);
const atOrSlash = (path: string) => (pathname: string) =>
  pathname.replace(/\/+$/, '') === path;
const under = (path: string) => (pathname: string) =>
  pathname.startsWith(`${path}/`);
const from = (path: string) => (pathname: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

const BOARD: Route = {
  matches: () => true,
  render: () => teacherPage(<AuthenticatedApp />),
};

const ROUTES: readonly Route[] = [
  { matches: from('/r'), render: () => whenLoaded(<ShortLinkRedirect />) },
  {
    matches: under('/activity-wall/gallery'),
    render: () => whenLoaded(<ActivityWallGalleryView />),
  },
  {
    matches: under('/flashcards/a'),
    render: () =>
      searchParam('staff') === '1'
        ? withDialogs(whenLoaded(<FlashcardStaffRoute />))
        : signedInStudentPage(<FlashcardAssignmentPage />),
  },
  {
    matches: isWritingAssignmentPath,
    render: () => signedInStudentPage(<WritingAssignmentPage />),
  },
  {
    matches: under('/flashcards'),
    render: () => whenLoaded(<PublicFlashcardsPage />),
  },
  {
    matches: at('/spotify-callback'),
    render: () => whenLoaded(<SpotifyCallback />),
  },
  { matches: from('/convert'), render: () => whenLoaded(<ConverterPage />) },
  { matches: atOrSlash('/about'), render: () => whenLoaded(<AboutPage />) },
  {
    matches: atOrSlash('/privacy'),
    render: () => whenLoaded(<PrivacyPolicyPage />),
  },
  {
    matches: atOrSlash('/terms'),
    render: () => whenLoaded(<TermsOfServicePage />),
  },
  { matches: atOrSlash('/support'), render: () => whenLoaded(<SupportPage />) },
  {
    matches: at('/web-tour-intake'),
    render: () => withAuth(whenLoaded(<WebTourIntakePage />)),
  },
  {
    matches: at('/playground-widget'),
    render: () => (
      <Suspense fallback={null}>
        <PlaygroundWidgetPage />
      </Suspense>
    ),
  },
  {
    matches: at('/web-tours'),
    render: () => teacherPage(whenLoaded(<WebToursGate />)),
  },
  {
    matches: from(CERTIFICATE_CHECK_PATH),
    render: () => whenLoaded(<CertificateCheckPage />),
  },
  {
    matches: at(PROFESSIONAL_LEARNING_PATH),
    render: () =>
      inLearningFrame() ? (
        <EmbeddedContinue />
      ) : (
        teacherPage(whenLoaded(<ProfessionalLearningGate />))
      ),
  },
  {
    matches: under('/playground'),
    render: () => withAuth(whenLoaded(<PlaygroundGate />)),
  },
  { matches: under('/family'), render: () => whenLoaded(<FamilyPage />) },
  {
    matches: at('/claude-pictures'),
    render: () => whenLoaded(<ClaudePictureUploadPage />),
  },
  {
    matches: under('/tour-steps'),
    render: () => whenLoaded(<PublicTourPage />),
  },
  {
    matches: under('/tour'),
    render: () => teacherPage(whenLoaded(<WebTourHubPage />)),
  },
  {
    matches: atOrSlash('/request'),
    render: () => teacherPage(whenLoaded(<RequestRolloutPage />)),
  },
  {
    matches: under('/miniapp'),
    render: () => studentPage(<MiniAppStudentApp />, { offlineBanner: true }),
  },
  {
    matches: (pathname) => pathname.startsWith('/classroom-addon/teacher'),
    render: () =>
      teacherPage(
        whenLoaded(
          searchParam('addOnToken') === null ? (
            <ClassroomAddonTeacherReview />
          ) : (
            <ClassroomAddonTeacherSpike />
          )
        )
      ),
  },
  {
    matches: under('/classroom-addon'),
    render: () => withDialogs(whenLoaded(<ClassroomAddonStudentSpike />)),
  },
  {
    matches: (pathname) => pathname.startsWith('/lti/teacher'),
    render: () =>
      teacherPage(
        whenLoaded(
          searchParam('mode') === 'deeplink' ? (
            <LtiDeepLinkPicker />
          ) : (
            <LtiLaunchPage />
          )
        )
      ),
  },
  {
    matches: under('/lti'),
    render: () => withDialogs(whenLoaded(<LtiLaunchPage />)),
  },
  {
    matches: from('/activity'),
    render: () => studentPage(<VideoActivityStudentApp />, { tours: true }),
  },
  {
    matches: from('/activity-wall'),
    render: () =>
      studentPage(<ActivityWallStudentApp />, {
        offlineBanner: true,
        tours: true,
      }),
  },
  {
    matches: from('/poll'),
    render: () => studentPage(<PollVoteApp />, { offlineBanner: true }),
  },
  {
    matches: under('/guided-learning'),
    render: () =>
      studentPage(<GuidedLearningStudentApp />, {
        offlineBanner: true,
        tours: true,
      }),
  },
  {
    matches: isStudentLoginPath,
    render: () => withDialogs(whenLoaded(<StudentLoginPage />)),
  },
  {
    matches: isMyAssignmentsPath,
    render: () =>
      signedInStudentPage(<MyAssignmentsPage />, {
        after: (
          <>
            <StudentTours />
            <ForceReloadWatcher />
          </>
        ),
      }),
  },
  {
    matches: under('/project'),
    render: () =>
      signedInStudentPage(<ProjectStudentPage />, {
        before: <StudentOfflineBanner />,
      }),
  },
  {
    matches: from('/join'),
    render: () =>
      joinPage(<StudentProvider>{whenLoaded(<StudentApp />)}</StudentProvider>),
  },
  {
    matches: from('/subs'),
    render: () => teacherPage(whenLoaded(<SubsApp />)),
  },
  {
    matches: isQuizPath,
    render: () => studentPage(<QuizStudentApp />, { tours: true }),
  },
  {
    matches: from('/nextup'),
    render: () => joinPage(whenLoaded(<NextUpStudentApp />)),
  },
  {
    matches: () => !isConfigured && !isAuthBypass,
    render: () => <ConfigurationRequired />,
  },
  {
    matches: at('/connect'),
    render: () => withAuth(whenLoaded(<ClaudeConnectPage />)),
  },
  {
    matches: under('/invite'),
    render: () => teacherPage(whenLoaded(<InviteAcceptance />)),
  },
  {
    matches: under('/plc-invite'),
    render: () => teacherPage(whenLoaded(<PlcInviteAcceptance />)),
  },
  {
    matches: from('/remote'),
    render: () => teacherPage(<AuthenticatedApp isRemote />),
  },
];

const App: React.FC = () => {
  if (isStudentPreviewTab) {
    return (
      <StudentPreviewGate loader={<FullPageLoader />}>
        <DialogProvider>
          <Suspense fallback={<FullPageLoader />}>
            <StudentPreviewApp />
          </Suspense>
          <Suspense fallback={null}>
            <StudentPreviewRecorder />
          </Suspense>
          <DialogContainer />
        </DialogProvider>
      </StudentPreviewGate>
    );
  }

  if (isViewAsTab) {
    const viewAsPath = window.location.pathname;
    const viewAsSubs =
      viewAsPath === '/subs' || viewAsPath.startsWith('/subs/');
    return (
      <ViewAsGate loader={<FullPageLoader />}>
        <DialogProvider>
          <AuthProvider>
            <ViewAsBanner />
            {viewAsSubs ? (
              <>
                <div className="fixed inset-x-0 top-0 h-8 bg-slate-900" />
                {/* The portal fills the space below the banner; the transform also pins its fixed controls there. */}
                <div className="fixed inset-x-0 top-8 bottom-0 overflow-hidden [transform:translateZ(0)] [&_.h-dvh]:h-full [&_.min-h-screen]:min-h-full">
                  <Suspense fallback={<FullPageLoader />}>
                    <SubsApp />
                  </Suspense>
                </div>
              </>
            ) : (
              <AuthenticatedApp />
            )}
          </AuthProvider>
          <DialogContainer />
        </DialogProvider>
      </ViewAsGate>
    );
  }

  const pathname = window.location.pathname;
  const devRoute = devRouteFor(pathname);
  if (devRoute) return devPage(devRoute);
  return (ROUTES.find(({ matches }) => matches(pathname)) ?? BOARD).render();
};

export default App;
