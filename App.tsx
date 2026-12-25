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
const ShortLinkRedirect = lazy(() =>
  import('./components/common/ShortLinkRedirect').then((module) => ({
    default: module.ShortLinkRedirect,
  }))
);
const StudentPreviewRecorder = lazy(() =>
  import('./components/student/tours/StudentPreviewRecorder').then((m) => ({
    default: m.StudentPreviewRecorder,
  }))
);
const StudentApp = lazy(() =>
  import('./components/student/StudentApp').then((module) => ({
    default: module.StudentApp,
  }))
);
const { Component: QuizStudentApp, preload: preloadQuizStudentApp } =
  pageOnceLoaded(
    () =>
      import('./components/quiz/QuizStudentApp').then(
        (module) => module.QuizStudentApp
      ),
    <PageLoader />
  );
const NextUpStudentApp = lazy(() =>
  import('./components/student/NextUpStudentApp').then((module) => ({
    default: module.NextUpStudentApp,
  }))
);
const VideoActivityStudentApp = lazy(() =>
  import('./components/videoActivity/VideoActivityStudentApp').then(
    (module) => ({ default: module.VideoActivityStudentApp })
  )
);
const ClassroomAddonStudentSpike = lazy(() =>
  import('./components/classroomAddon/StudentSpikeRoute').then((module) => ({
    default: module.ClassroomAddonStudentSpike,
  }))
);
const ClassroomAddonTeacherSpike = lazy(() =>
  import('./components/classroomAddon/TeacherDiscoveryRoute').then(
    (module) => ({
      default: module.ClassroomAddonTeacherSpike,
    })
  )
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
const LtiLaunchPage = lazy(() =>
  import('@/components/lti/LtiLaunchPage').then((module) => ({
    default: module.LtiLaunchPage,
  }))
);
const LtiDeepLinkPicker = lazy(() =>
  import('@/components/lti/LtiDeepLinkPicker').then((module) => ({
    default: module.LtiDeepLinkPicker,
  }))
);
const ActivityWallStudentApp = lazy(() =>
  import('./components/activityWall/ActivityWallStudentApp').then((module) => ({
    default: module.ActivityWallStudentApp,
  }))
);
const ActivityWallGalleryView = lazy(() =>
  import('./components/activityWall/ActivityWallGalleryView').then(
    (module) => ({
      default: module.ActivityWallGalleryView,
    })
  )
);
const PollVoteApp = lazy(() =>
  import('./components/poll/PollVoteApp').then((module) => ({
    default: module.PollVoteApp,
  }))
);
const MiniAppStudentApp = lazy(() =>
  import('./components/miniApp/MiniAppStudentApp').then((module) => ({
    default: module.MiniAppStudentApp,
  }))
);
const GuidedLearningStudentApp = lazy(() =>
  import('./components/guidedLearning/GuidedLearningStudentApp').then(
    (module) => ({ default: module.GuidedLearningStudentApp })
  )
);
const FlashcardStaffRoute = lazy(() =>
  import('./components/flashcards/FlashcardStaffRoute').then((module) => ({
    default: module.FlashcardStaffRoute,
  }))
);
const FlashcardAssignmentPage = lazy(() =>
  import('./components/flashcards/FlashcardAssignmentPage').then((module) => ({
    default: module.FlashcardAssignmentPage,
  }))
);
const PublicFlashcardsPage = lazy(() =>
  import('./components/flashcards/PublicFlashcardsPage').then((module) => ({
    default: module.PublicFlashcardsPage,
  }))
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
const ProjectStudentPage = lazy(() =>
  import('./components/student/ProjectStudentPage').then((module) => ({
    default: module.ProjectStudentPage,
  }))
);
const AboutPage = lazy(() =>
  import('./components/landing/AboutPage').then((module) => ({
    default: module.AboutPage,
  }))
);
const RequestRolloutPage = lazy(() =>
  import('./components/landing/RequestRolloutPage').then((module) => ({
    default: module.RequestRolloutPage,
  }))
);
const WebTourIntakePage = lazy(() =>
  import('./components/tours/web/WebTourIntakePage').then((module) => ({
    default: module.WebTourIntakePage,
  }))
);
const FamilyPage = lazy(() =>
  import('./components/family/FamilyPage').then((module) => ({
    default: module.FamilyPage,
  }))
);
const PublicTourPage = lazy(() =>
  import('./components/tours/publicLink/PublicTourPage').then((module) => ({
    default: module.PublicTourPage,
  }))
);
const WebTourHubPage = lazy(() =>
  import('./components/tours/web/WebTourHubPage').then((module) => ({
    default: module.WebTourHubPage,
  }))
);
const PlaygroundGate = lazy(() =>
  import('./components/playground/PlaygroundGate').then((module) => ({
    default: module.PlaygroundGate,
  }))
);
const PlaygroundWidgetPage = lazy(() =>
  import('./components/playground/workingWidget/PlaygroundWidgetPage').then(
    (module) => ({ default: module.PlaygroundWidgetPage })
  )
);
const WebToursGate = lazy(() =>
  import('./components/tours/web/WebToursGate').then((module) => ({
    default: module.WebToursGate,
  }))
);
const CertificateCheckPage = lazy(() =>
  import('./components/professionalLearning/check/CertificateCheckPage').then(
    (module) => ({ default: module.CertificateCheckPage })
  )
);
const ProfessionalLearningGate = lazy(() =>
  import('./components/professionalLearning/ProfessionalLearningGate').then(
    (module) => ({ default: module.ProfessionalLearningGate })
  )
);
const SignInPage = lazy(() =>
  import('./components/auth/SignInPage').then((module) => ({
    default: module.SignInPage,
  }))
);
const DeactivatedScreen = lazy(() =>
  import('./components/auth/DeactivatedScreen').then((module) => ({
    default: module.DeactivatedScreen,
  }))
);
const UnlicensedScreen = lazy(() =>
  import('./components/auth/UnlicensedScreen').then((module) => ({
    default: module.UnlicensedScreen,
  }))
);
const RoleUnconfirmedScreen = lazy(() =>
  import('./components/auth/RoleUnconfirmedScreen').then((module) => ({
    default: module.RoleUnconfirmedScreen,
  }))
);
const InviteAcceptance = lazy(() =>
  import('./components/auth/InviteAcceptance').then((module) => ({
    default: module.InviteAcceptance,
  }))
);
const ClaudeConnectPage = lazy(() =>
  import('./components/claudeConnector/ConnectPage').then((module) => ({
    default: module.ConnectPage,
  }))
);
const ClaudePictureUploadPage = lazy(() =>
  import('./components/claudeConnector/PictureUploadPage').then((module) => ({
    default: module.PictureUploadPage,
  }))
);
const PlcInviteAcceptance = lazy(() =>
  import('./components/auth/PlcInviteAcceptance').then((module) => ({
    default: module.PlcInviteAcceptance,
  }))
);
const SubsApp = lazy(() =>
  import('./components/subs/SubsApp').then((module) => ({
    default: module.SubsApp,
  }))
);
const SpotifyCallback = lazy(() =>
  import('./components/spotify/SpotifyCallback').then((module) => ({
    default: module.SpotifyCallback,
  }))
);
const ConverterPage = lazy(() =>
  import('./components/converter/ConverterPage').then((module) => ({
    default: module.ConverterPage,
  }))
);
const PrivacyPolicyPage = lazy(() =>
  import('./components/legal/PrivacyPolicyPage').then((module) => ({
    default: module.PrivacyPolicyPage,
  }))
);
const TermsOfServicePage = lazy(() =>
  import('./components/legal/TermsOfServicePage').then((module) => ({
    default: module.TermsOfServicePage,
  }))
);
const SupportPage = lazy(() =>
  import('./components/legal/SupportPage').then((module) => ({
    default: module.SupportPage,
  }))
);
const NotebookEditorDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/NotebookEditorDevHarness').then((module) => ({
        default: module.NotebookEditorDevHarness,
      }))
    )
  : null;
const ClassEditorPageDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/ClassEditorPageDevHarness').then((module) => ({
        default: module.ClassEditorPageDevHarness,
      }))
    )
  : null;
const SupportAccommodationsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SupportAccommodationsDevHarness').then(
        (module) => ({ default: module.SupportAccommodationsDevHarness })
      )
    )
  : null;
const LibraryPageDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/LibraryPageDevHarness').then((module) => ({
        default: module.LibraryPageDevHarness,
      }))
    )
  : null;
const LibraryDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/LibraryDevHarness').then((module) => ({
        default: module.LibraryDevHarness,
      }))
    )
  : null;
const PlaygroundUnpackDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/PlaygroundUnpackDevHarness').then((module) => ({
        default: module.PlaygroundUnpackDevHarness,
      }))
    )
  : null;
const GradebookDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/GradebookDevHarness').then((module) => ({
        default: module.GradebookDevHarness,
      }))
    )
  : null;
const AnalysisDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/AnalysisDevHarness').then((module) => ({
        default: module.AnalysisDevHarness,
      }))
    )
  : null;
const DistrictAdminDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/DistrictAdminDevHarness').then((module) => ({
        default: module.DistrictAdminDevHarness,
      }))
    )
  : null;
const CaseloadDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/CaseloadDevHarness').then((module) => ({
        default: module.CaseloadDevHarness,
      }))
    )
  : null;
const TeamsRedesignDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/redesignMockup/TeamsRedesignDevHarness').then(
        (module) => ({ default: module.TeamsRedesignDevHarness })
      )
    )
  : null;
const TeamsShellDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/dev/TeamsShellDevHarness').then(
        (module) => ({ default: module.TeamsShellDevHarness })
      )
    )
  : null;
const TeamsNotesDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/notes/TeamsNotesDevHarness').then(
        (module) => ({ default: module.TeamsNotesDevHarness })
      )
    )
  : null;
const TeamsMentoringDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/mentoring/dev/TeamsMentoringDevHarness').then(
        (module) => ({ default: module.TeamsMentoringDevHarness })
      )
    )
  : null;
const TeamsB4DevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/building/TeamsB4DevHarness').then(
        (module) => ({ default: module.TeamsB4DevHarness })
      )
    )
  : null;
const TeamsPlcDataDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/data/dev/TeamsPlcDataDevHarness').then(
        (module) => ({ default: module.TeamsPlcDataDevHarness })
      )
    )
  : null;
const TeamsAdminDefaultsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/admin/TeamsAdminDefaultsDevHarness').then(
        (module) => ({ default: module.TeamsAdminDefaultsDevHarness })
      )
    )
  : null;
const WidgetAnalyticsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WidgetAnalyticsDevHarness').then((module) => ({
        default: module.WidgetAnalyticsDevHarness,
      }))
    )
  : null;
const MemberSuggestDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/plc/teams/dev/MemberSuggestDevHarness').then(
        (module) => ({ default: module.MemberSuggestDevHarness })
      )
    )
  : null;
const SpartyDevGallery = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SpartyDevGallery').then((module) => ({
        default: module.SpartyDevGallery,
      }))
    )
  : null;
const PronunciationDevHarness =
  import.meta.env.DEV ||
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'spartboard-dev'
    ? lazy(() =>
        import('./components/dev/PronunciationDevHarness').then((module) => ({
          default: module.PronunciationDevHarness,
        }))
      )
    : null;
const webTourDevBuild =
  import.meta.env.DEV ||
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'spartboard-dev';
const WebTourPlaybackDevHarness = webTourDevBuild
  ? lazy(() =>
      import('./components/dev/WebTourPlaybackDevHarness').then((module) => ({
        default: module.WebTourPlaybackDevHarness,
      }))
    )
  : null;
const WebTourFixtureSite = webTourDevBuild
  ? lazy(() =>
      import('./components/dev/WebTourFixtureSite').then((module) => ({
        default: module.WebTourFixtureSite,
      }))
    )
  : null;
const LibraryManagersDevHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/LibraryManagersDevHarness').then((module) => ({
          default: module.LibraryManagersDevHarness,
        }))
      )
    : null;
const DistrictFoldersDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/DistrictFoldersDevHarness').then((module) => ({
        default: module.DistrictFoldersDevHarness,
      }))
    )
  : null;
const SidebarListsDevHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/SidebarListsDevHarness').then((module) => ({
          default: module.SidebarListsDevHarness,
        }))
      )
    : null;
const BoardsFoldersDevHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/BoardsFoldersDevHarness').then((module) => ({
          default: module.BoardsFoldersDevHarness,
        }))
      )
    : null;
const WidgetGraderHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/widgetGrader/WidgetGraderHarness').then(
          (module) => ({ default: module.WidgetGraderHarness })
        )
      )
    : null;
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
const WritingDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WritingDevHarness').then((module) => ({
        default: module.WritingDevHarness,
      }))
    )
  : null;
const WritingPeerDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WritingPeerDevHarness').then((module) => ({
        default: module.WritingPeerDevHarness,
      }))
    )
  : null;
const WritingGraderDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WritingGraderDevHarness').then((module) => ({
        default: module.WritingGraderDevHarness,
      }))
    )
  : null;
const FamilyLinkDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/FamilyLinkDevHarness').then((module) => ({
        default: module.FamilyLinkDevHarness,
      }))
    )
  : null;
const SupportStaffDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SupportStaffDevHarness').then((module) => ({
        default: module.SupportStaffDevHarness,
      }))
    )
  : null;
const SupportStaffAdminDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SupportStaffAdminDevHarness').then((module) => ({
        default: module.SupportStaffAdminDevHarness,
      }))
    )
  : null;
const ClassStudentPageDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/ClassStudentPageDevHarness').then((module) => ({
        default: module.ClassStudentPageDevHarness,
      }))
    )
  : null;
const StudentScreensDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/StudentScreensDevHarness').then((m) => ({
        default: m.StudentScreensDevHarness,
      }))
    )
  : null;
const StudentLandingDevHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/StudentLandingDevHarness').then((module) => ({
          default: module.StudentLandingDevHarness,
        }))
      )
    : null;
const ImportConversionDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/ImportConversionDevHarness').then((module) => ({
        default: module.ImportConversionDevHarness,
      }))
    )
  : null;
const SharedBoardItemDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SharedBoardItemDevHarness').then((module) => ({
        default: module.SharedBoardItemDevHarness,
      }))
    )
  : null;
const SessionViewsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SessionViewsDevHarness').then((module) => ({
        default: module.SessionViewsDevHarness,
      }))
    )
  : null;

const WhiteboardReplayDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WhiteboardReplayDevHarness').then((module) => ({
        default: module.WhiteboardReplayDevHarness,
      }))
    )
  : null;

const PromptFormattingDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/PromptFormattingDevHarness').then((module) => ({
        default: module.PromptFormattingDevHarness,
      }))
    )
  : null;
const StudentWindowsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/StudentWindowsDevHarness').then((module) => ({
        default: module.StudentWindowsDevHarness,
      }))
    )
  : null;
const StudentKeyboardsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/StudentKeyboardsDevHarness').then((module) => ({
        default: module.StudentKeyboardsDevHarness,
      }))
    )
  : null;
const WhiteboardDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WhiteboardDevHarness').then((module) => ({
        default: module.WhiteboardDevHarness,
      }))
    )
  : null;

const WhiteboardCaptureDevView = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WhiteboardCaptureDevView').then((module) => ({
        default: module.WhiteboardCaptureDevView,
      }))
    )
  : null;

const MediaReviewDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/MediaReviewDevHarness').then((module) => ({
        default: module.MediaReviewDevHarness,
      }))
    )
  : null;

const NotebookViewsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/NotebookViewsDevHarness').then((module) => ({
        default: module.NotebookViewsDevHarness,
      }))
    )
  : null;

const LiveTourViewsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/LiveTourViewsDevHarness').then((module) => ({
        default: module.LiveTourViewsDevHarness,
      }))
    )
  : null;

const LiveTourFreshserviceDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/LiveTourFreshserviceDevHarness').then(
        (module) => ({
          default: module.LiveTourFreshserviceDevHarness,
        })
      )
    )
  : null;

const TourStepsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/TourStepsDevHarness').then((module) => ({
        default: module.TourStepsDevHarness,
      }))
    )
  : null;

const SharedPiecesDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SharedPiecesDevHarness').then((module) => ({
        default: module.SharedPiecesDevHarness,
      }))
    )
  : null;

const SectionLabelDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SectionLabelDevHarness').then((module) => ({
        default: module.SectionLabelDevHarness,
      }))
    )
  : null;

const PlaygroundEditorDevHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/PlaygroundEditorDevHarness').then(
          (module) => ({
            default: module.PlaygroundEditorDevHarness,
          })
        )
      )
    : null;

const PlaygroundWidgetsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/PlaygroundWidgetsDevHarness').then((module) => ({
        default: module.PlaygroundWidgetsDevHarness,
      }))
    )
  : null;

const WebToursDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WebToursDevHarness').then((module) => ({
        default: module.WebToursDevHarness,
      }))
    )
  : null;
const WebTourEditorDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/WebTourEditorDevHarness').then((module) => ({
        default: module.WebTourEditorDevHarness,
      }))
    )
  : null;

const QuizVersionImportDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/QuizVersionImportDevHarness').then((module) => ({
        default: module.QuizVersionImportDevHarness,
      }))
    )
  : null;

const ActivityWallTimelineDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/ActivityWallTimelineDevHarness').then(
        (module) => ({
          default: module.ActivityWallTimelineDevHarness,
        })
      )
    )
  : null;

const PaperTestDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/PaperTestDevHarness').then((module) => ({
        default: module.PaperTestDevHarness,
      }))
    )
  : null;
const PaperScanGraderDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/PaperScanGraderDevHarness').then((module) => ({
        default: module.PaperScanGraderDevHarness,
      }))
    )
  : null;
const PaperMarkupDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/PaperMarkupDevHarness').then((module) => ({
        default: module.PaperMarkupDevHarness,
      }))
    )
  : null;

const ScanSheetPrintDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/ScanSheetPrintDevHarness').then((module) => ({
        default: module.ScanSheetPrintDevHarness,
      }))
    )
  : null;
const AssignStepperDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/AssignStepperDevHarness').then((module) => ({
        default: module.AssignStepperDevHarness,
      }))
    )
  : null;

const CheckboxSwitchSitesDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/CheckboxSwitchSitesDevHarness').then(
        (module) => ({ default: module.CheckboxSwitchSitesDevHarness })
      )
    )
  : null;

const LearningModuleDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/LearningModuleDevHarness').then((module) => ({
        default: module.LearningModuleDevHarness,
      }))
    )
  : null;

const SpeakPlayerDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/SpeakPlayerDevHarness').then((module) => ({
        default: module.SpeakPlayerDevHarness,
      }))
    )
  : null;

const FlashcardsSpeakFlowDevHarness =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? lazy(() =>
        import('./components/dev/FlashcardsSpeakFlowDevHarness').then(
          (module) => ({ default: module.FlashcardsSpeakFlowDevHarness })
        )
      )
    : null;

const FlashcardsTestNavDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/FlashcardsTestNavDevHarness').then((module) => ({
        default: module.FlashcardsTestNavDevHarness,
      }))
    )
  : null;

const GlViewsDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/GlViewsDevHarness').then((module) => ({
        default: module.GlViewsDevHarness,
      }))
    )
  : null;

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
  const isMiniAppRoute = pathname.startsWith('/miniapp/');
  const isShortLinkRoute = pathname === '/r' || pathname.startsWith('/r/');
  const isStudentRoute = pathname === '/join' || pathname.startsWith('/join/');
  const isQuizRoute = isQuizPath(pathname);
  const isNextUpRoute =
    pathname === '/nextup' || pathname.startsWith('/nextup/');
  const isRemoteRoute =
    pathname === '/remote' || pathname.startsWith('/remote/');
  const isVideoActivityRoute =
    pathname === '/activity' || pathname.startsWith('/activity/');
  const isActivityWallGalleryRoute = pathname.startsWith(
    '/activity-wall/gallery/'
  );
  const isActivityWallRoute =
    !isActivityWallGalleryRoute &&
    (pathname === '/activity-wall' || pathname.startsWith('/activity-wall/'));
  const isPollVoteRoute = pathname === '/poll' || pathname.startsWith('/poll/');
  const isFlashcardAssignmentRoute = pathname.startsWith('/flashcards/a/');
  const isWritingAssignmentRoute = isWritingAssignmentPath(pathname);
  const isFlashcardsRoute =
    !isFlashcardAssignmentRoute && pathname.startsWith('/flashcards/');
  const isInviteRoute = pathname.startsWith('/invite/');
  const isPlcInviteRoute = pathname.startsWith('/plc-invite/');
  const isStudentLoginRoute = isStudentLoginPath(pathname);
  const isMyAssignmentsRoute = isMyAssignmentsPath(pathname);
  const isProjectRoute = pathname.startsWith('/project/');
  const isSubsRoute = pathname === '/subs' || pathname.startsWith('/subs/');
  const isClassroomAddonRoute = pathname.startsWith('/classroom-addon/');

  const isLtiRoute = pathname.startsWith('/lti/');

  if (isShortLinkRoute) {
    return whenLoaded(<ShortLinkRedirect />);
  }

  if (isActivityWallGalleryRoute) {
    return whenLoaded(<ActivityWallGalleryView />);
  }

  if (
    isFlashcardAssignmentRoute &&
    new URLSearchParams(window.location.search).get('staff') === '1'
  ) {
    return withDialogs(whenLoaded(<FlashcardStaffRoute />));
  }

  if (isFlashcardAssignmentRoute) {
    return (
      <DialogProvider>
        <StudentAuthProvider>
          <RequireStudentAuth>
            <Suspense fallback={<FullPageLoader />}>
              <FlashcardAssignmentPage />
            </Suspense>
          </RequireStudentAuth>
        </StudentAuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isWritingAssignmentRoute) {
    return (
      <DialogProvider>
        <StudentAuthProvider>
          <RequireStudentAuth>
            <Suspense fallback={<FullPageLoader />}>
              <WritingAssignmentPage />
            </Suspense>
          </RequireStudentAuth>
        </StudentAuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (WritingDevHarness && pathname === '/writing-dev') {
    return whenLoaded(<WritingDevHarness />);
  }

  if (WritingPeerDevHarness && pathname === '/writing-peer-dev') {
    return whenLoaded(<WritingPeerDevHarness />);
  }

  if (WritingGraderDevHarness && pathname === '/writing-grader-dev') {
    return whenLoaded(<WritingGraderDevHarness />);
  }

  if (isFlashcardsRoute) {
    return whenLoaded(<PublicFlashcardsPage />);
  }

  if (pathname === '/spotify-callback') {
    return whenLoaded(<SpotifyCallback />);
  }

  if (pathname === '/convert' || pathname.startsWith('/convert/')) {
    return whenLoaded(<ConverterPage />);
  }

  const legalPath = pathname.replace(/\/+$/, '');

  if (legalPath === '/about') {
    return whenLoaded(<AboutPage />);
  }

  if (
    legalPath === '/privacy' ||
    legalPath === '/terms' ||
    legalPath === '/support'
  ) {
    const LegalPage =
      legalPath === '/privacy'
        ? PrivacyPolicyPage
        : legalPath === '/terms'
          ? TermsOfServicePage
          : SupportPage;
    return whenLoaded(<LegalPage />);
  }

  if (pathname === '/web-tour-intake') {
    return withAuth(whenLoaded(<WebTourIntakePage />));
  }

  if (pathname === '/playground-widget') {
    return (
      <Suspense fallback={null}>
        <PlaygroundWidgetPage />
      </Suspense>
    );
  }

  if (pathname === '/web-tours') {
    return withDialogs(withAuth(whenLoaded(<WebToursGate />)));
  }

  if (
    pathname === CERTIFICATE_CHECK_PATH ||
    pathname.startsWith(`${CERTIFICATE_CHECK_PATH}/`)
  ) {
    return whenLoaded(<CertificateCheckPage />);
  }

  if (pathname === PROFESSIONAL_LEARNING_PATH) {
    if (inLearningFrame()) return <EmbeddedContinue />;
    return withDialogs(withAuth(whenLoaded(<ProfessionalLearningGate />)));
  }

  if (pathname.startsWith('/playground/')) {
    return withAuth(whenLoaded(<PlaygroundGate />));
  }

  if (pathname.startsWith('/family/')) {
    return whenLoaded(<FamilyPage />);
  }

  if (pathname === '/claude-pictures') {
    return whenLoaded(<ClaudePictureUploadPage />);
  }

  if (pathname.startsWith('/tour-steps/')) {
    return whenLoaded(<PublicTourPage />);
  }

  if (pathname.startsWith('/tour/')) {
    return withDialogs(withAuth(whenLoaded(<WebTourHubPage />)));
  }

  if (legalPath === '/request') {
    return withDialogs(withAuth(whenLoaded(<RequestRolloutPage />)));
  }

  if (
    import.meta.env.DEV &&
    NotebookEditorDevHarness &&
    pathname === '/notebook-editor-dev'
  ) {
    return whenLoaded(<NotebookEditorDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    ClassEditorPageDevHarness &&
    pathname === '/class-editor-dev'
  ) {
    return whenLoaded(<ClassEditorPageDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    SupportAccommodationsDevHarness &&
    pathname === '/support-accommodations-dev'
  ) {
    return whenLoaded(<SupportAccommodationsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    LibraryPageDevHarness &&
    pathname === '/library-page-dev'
  ) {
    return whenLoaded(<LibraryPageDevHarness />);
  }

  if (import.meta.env.DEV && LibraryDevHarness && pathname === '/library-dev') {
    return whenLoaded(<LibraryDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    PlaygroundUnpackDevHarness &&
    isAuthBypass &&
    pathname === '/playground-unpack-dev'
  ) {
    return whenLoaded(<PlaygroundUnpackDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    AnalysisDevHarness &&
    isAuthBypass &&
    pathname === '/analysis-dev'
  ) {
    return whenLoaded(<AnalysisDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    DistrictAdminDevHarness &&
    isAuthBypass &&
    pathname === '/district-admin-dev'
  ) {
    return whenLoaded(<DistrictAdminDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    CaseloadDevHarness &&
    isAuthBypass &&
    pathname === '/caseload-dev'
  ) {
    return whenLoaded(<CaseloadDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    GradebookDevHarness &&
    isAuthBypass &&
    pathname === '/gradebook-dev'
  ) {
    return withAuth(whenLoaded(<GradebookDevHarness />));
  }

  if (
    import.meta.env.DEV &&
    TeamsRedesignDevHarness &&
    isAuthBypass &&
    pathname === '/teams-redesign-dev'
  ) {
    return whenLoaded(<TeamsRedesignDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TeamsShellDevHarness &&
    isAuthBypass &&
    pathname === '/teams-shell-dev'
  ) {
    return whenLoaded(<TeamsShellDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TeamsNotesDevHarness &&
    isAuthBypass &&
    pathname === '/teams-notes-dev'
  ) {
    return whenLoaded(<TeamsNotesDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TeamsMentoringDevHarness &&
    isAuthBypass &&
    pathname === '/teams-mentoring-dev'
  ) {
    return whenLoaded(<TeamsMentoringDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TeamsPlcDataDevHarness &&
    isAuthBypass &&
    pathname === '/teams-plc-data-dev'
  ) {
    return whenLoaded(<TeamsPlcDataDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TeamsB4DevHarness &&
    isAuthBypass &&
    pathname === '/teams-b4-dev'
  ) {
    return whenLoaded(<TeamsB4DevHarness />);
  }

  if (
    import.meta.env.DEV &&
    MemberSuggestDevHarness &&
    isAuthBypass &&
    pathname === '/team-email-suggest-dev'
  ) {
    return whenLoaded(<MemberSuggestDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    WidgetAnalyticsDevHarness &&
    isAuthBypass &&
    pathname === '/widget-analytics-dev'
  ) {
    return whenLoaded(<WidgetAnalyticsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TeamsAdminDefaultsDevHarness &&
    isAuthBypass &&
    pathname === '/teams-admin-defaults-dev'
  ) {
    return whenLoaded(<TeamsAdminDefaultsDevHarness />);
  }

  if (WebTourPlaybackDevHarness && pathname === '/web-tour-playback-dev') {
    return whenLoaded(<WebTourPlaybackDevHarness />);
  }

  if (
    WebTourFixtureSite &&
    (pathname === '/web-tour-fixture-dev' ||
      pathname.startsWith('/web-tour-fixture-dev/'))
  ) {
    return whenLoaded(<WebTourFixtureSite />);
  }

  if (PronunciationDevHarness && pathname === '/pronunciation-dev') {
    return whenLoaded(<PronunciationDevHarness />);
  }

  if (SpartyDevGallery && pathname === '/sparty-dev') {
    return whenLoaded(<SpartyDevGallery />);
  }

  if (
    LibraryManagersDevHarness &&
    isAuthBypass &&
    pathname === '/library-managers-dev'
  ) {
    return whenLoaded(<LibraryManagersDevHarness />);
  }

  if (
    DistrictFoldersDevHarness &&
    isAuthBypass &&
    pathname === '/district-folders-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <DialogProvider>
          <DistrictFoldersDevHarness />
          <DialogContainer />
        </DialogProvider>
      </Suspense>
    );
  }

  if (
    SidebarListsDevHarness &&
    isAuthBypass &&
    pathname === '/sidebar-lists-dev'
  ) {
    return whenLoaded(<SidebarListsDevHarness />);
  }

  if (
    BoardsFoldersDevHarness &&
    isAuthBypass &&
    pathname === '/boards-folders-dev'
  ) {
    return whenLoaded(<BoardsFoldersDevHarness />);
  }

  if (
    WidgetGraderHarness &&
    isAuthBypass &&
    pathname === '/widget-grader-dev'
  ) {
    return whenLoaded(<WidgetGraderHarness />);
  }

  if (FamilyLinkDevHarness && isAuthBypass && pathname === '/family-link-dev') {
    return whenLoaded(<FamilyLinkDevHarness />);
  }

  if (
    SupportStaffAdminDevHarness &&
    isAuthBypass &&
    pathname === '/support-staff-admin-dev'
  ) {
    return withDialogs(whenLoaded(<SupportStaffAdminDevHarness />));
  }

  if (
    SupportStaffDevHarness &&
    isAuthBypass &&
    pathname === '/support-staff-dev'
  ) {
    return withDialogs(whenLoaded(<SupportStaffDevHarness />));
  }

  if (
    ClassStudentPageDevHarness &&
    isAuthBypass &&
    pathname === '/class-student-page-dev'
  ) {
    return withDialogs(whenLoaded(<ClassStudentPageDevHarness />));
  }

  if (StudentScreensDevHarness && pathname === '/student-screens-dev') {
    return whenLoaded(<StudentScreensDevHarness />);
  }

  if (
    StudentLandingDevHarness &&
    isAuthBypass &&
    pathname === '/student-landing-dev'
  ) {
    return withDialogs(whenLoaded(<StudentLandingDevHarness />));
  }

  if (
    import.meta.env.DEV &&
    SessionViewsDevHarness &&
    pathname === '/session-views-dev'
  ) {
    return whenLoaded(<SessionViewsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    ImportConversionDevHarness &&
    pathname === '/import-conversion-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <DialogProvider>
          <ImportConversionDevHarness />
          <DialogContainer />
        </DialogProvider>
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    SharedBoardItemDevHarness &&
    pathname === '/shared-board-item-dev'
  ) {
    return whenLoaded(<SharedBoardItemDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    ActivityWallTimelineDevHarness &&
    pathname === '/activity-wall-timeline-dev'
  ) {
    return whenLoaded(<ActivityWallTimelineDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    WhiteboardReplayDevHarness &&
    pathname === '/whiteboard-replay-dev'
  ) {
    return whenLoaded(<WhiteboardReplayDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    PromptFormattingDevHarness &&
    pathname === '/prompt-formatting-dev'
  ) {
    return whenLoaded(<PromptFormattingDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    StudentWindowsDevHarness &&
    pathname === '/student-windows-dev'
  ) {
    return whenLoaded(<StudentWindowsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    StudentKeyboardsDevHarness &&
    pathname === '/student-keyboards-dev'
  ) {
    return whenLoaded(<StudentKeyboardsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    WhiteboardDevHarness &&
    pathname === '/whiteboard-dev'
  ) {
    return whenLoaded(<WhiteboardDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    WhiteboardCaptureDevView &&
    pathname === '/whiteboard-capture-dev'
  ) {
    return whenLoaded(<WhiteboardCaptureDevView />);
  }

  if (
    import.meta.env.DEV &&
    MediaReviewDevHarness &&
    pathname === '/media-review-dev'
  ) {
    return whenLoaded(<MediaReviewDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    NotebookViewsDevHarness &&
    pathname === '/notebook-views-dev'
  ) {
    return whenLoaded(<NotebookViewsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    LiveTourViewsDevHarness &&
    pathname === '/live-tour-views-dev'
  ) {
    return whenLoaded(<LiveTourViewsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    LiveTourFreshserviceDevHarness &&
    pathname === '/live-tour-freshservice-dev'
  ) {
    return whenLoaded(<LiveTourFreshserviceDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    TourStepsDevHarness &&
    pathname === '/tour-steps-dev'
  ) {
    return whenLoaded(<TourStepsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    SharedPiecesDevHarness &&
    isAuthBypass &&
    pathname === '/shared-pieces-dev'
  ) {
    return whenLoaded(<SharedPiecesDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    SectionLabelDevHarness &&
    isAuthBypass &&
    pathname === '/section-labels-dev'
  ) {
    return whenLoaded(<SectionLabelDevHarness />);
  }

  if (
    PlaygroundEditorDevHarness &&
    isAuthBypass &&
    pathname === '/playground-editor-dev'
  ) {
    return whenLoaded(<PlaygroundEditorDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    PlaygroundWidgetsDevHarness &&
    isAuthBypass &&
    pathname === '/playground-widgets-dev'
  ) {
    return whenLoaded(<PlaygroundWidgetsDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    WebToursDevHarness &&
    isAuthBypass &&
    pathname === '/web-tours-dev'
  ) {
    return whenLoaded(<WebToursDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    WebTourEditorDevHarness &&
    isAuthBypass &&
    pathname === '/web-tour-editor-dev'
  ) {
    return whenLoaded(<WebTourEditorDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    QuizVersionImportDevHarness &&
    isAuthBypass &&
    pathname === '/quiz-import-versions-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <DialogProvider>
          <QuizVersionImportDevHarness />
          <DialogContainer />
        </DialogProvider>
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    CheckboxSwitchSitesDevHarness &&
    pathname === '/checkbox-switch-sites-dev'
  ) {
    return whenLoaded(<CheckboxSwitchSitesDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    AssignStepperDevHarness &&
    pathname === '/assign-stepper-dev'
  ) {
    return whenLoaded(<AssignStepperDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    PaperTestDevHarness &&
    pathname === '/paper-test-dev'
  ) {
    return whenLoaded(<PaperTestDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    PaperMarkupDevHarness &&
    pathname === '/paper-markup-dev'
  ) {
    return whenLoaded(<PaperMarkupDevHarness />);
  }
  if (
    import.meta.env.DEV &&
    PaperScanGraderDevHarness &&
    pathname === '/paper-scan-grader-dev'
  ) {
    return whenLoaded(<PaperScanGraderDevHarness />);
  }
  if (
    import.meta.env.DEV &&
    ScanSheetPrintDevHarness &&
    pathname === '/scan-sheet-print-dev'
  ) {
    return whenLoaded(<ScanSheetPrintDevHarness />);
  }

  if (LearningModuleDevHarness && pathname === '/learning-module-dev') {
    return whenLoaded(<LearningModuleDevHarness />);
  }

  if (SpeakPlayerDevHarness && pathname === '/speak-player-dev') {
    return whenLoaded(<SpeakPlayerDevHarness />);
  }

  if (
    FlashcardsSpeakFlowDevHarness &&
    (import.meta.env.DEV || isAuthBypass) &&
    pathname === '/flashcards-speak-dev'
  ) {
    return whenLoaded(<FlashcardsSpeakFlowDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    FlashcardsTestNavDevHarness &&
    pathname === '/flashcards-test-nav-dev'
  ) {
    return whenLoaded(<FlashcardsTestNavDevHarness />);
  }

  if (
    import.meta.env.DEV &&
    GlViewsDevHarness &&
    pathname === '/gl-views-dev'
  ) {
    return whenLoaded(<GlViewsDevHarness />);
  }

  if (isMiniAppRoute) {
    return studentPage(<MiniAppStudentApp />, { offlineBanner: true });
  }

  if (isClassroomAddonRoute) {
    const isTeacherDiscovery = pathname.startsWith('/classroom-addon/teacher');
    if (isTeacherDiscovery) {
      const isAttachFlow =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).has('addOnToken');
      return (
        <DialogProvider>
          <AuthProvider>
            <Suspense fallback={<FullPageLoader />}>
              {isAttachFlow ? (
                <ClassroomAddonTeacherSpike />
              ) : (
                <ClassroomAddonTeacherReview />
              )}
            </Suspense>
          </AuthProvider>
          <DialogContainer />
        </DialogProvider>
      );
    }
    return withDialogs(whenLoaded(<ClassroomAddonStudentSpike />));
  }

  if (isLtiRoute) {
    const isLtiTeacher = pathname.startsWith('/lti/teacher');
    const isLtiDeepLink =
      isLtiTeacher &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('mode') === 'deeplink';
    return (
      <DialogProvider>
        {isLtiTeacher ? (
          <AuthProvider>
            <Suspense fallback={<FullPageLoader />}>
              {isLtiDeepLink ? <LtiDeepLinkPicker /> : <LtiLaunchPage />}
            </Suspense>
          </AuthProvider>
        ) : (
          <Suspense fallback={<FullPageLoader />}>
            <LtiLaunchPage />
          </Suspense>
        )}
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isVideoActivityRoute) {
    return studentPage(<VideoActivityStudentApp />, { tours: true });
  }

  if (isActivityWallRoute) {
    return studentPage(<ActivityWallStudentApp />, {
      offlineBanner: true,
      tours: true,
    });
  }

  if (isPollVoteRoute) {
    return studentPage(<PollVoteApp />, { offlineBanner: true });
  }

  const isGuidedLearningRoute = pathname.startsWith('/guided-learning/');

  if (isGuidedLearningRoute) {
    return studentPage(<GuidedLearningStudentApp />, {
      offlineBanner: true,
      tours: true,
    });
  }

  if (isStudentLoginRoute) {
    return withDialogs(whenLoaded(<StudentLoginPage />));
  }

  if (isMyAssignmentsRoute) {
    return (
      <DialogProvider>
        <StudentAuthProvider>
          <RequireStudentAuth>
            <Suspense fallback={<FullPageLoader />}>
              <MyAssignmentsPage />
            </Suspense>
            <StudentTours />
            <ForceReloadWatcher />
          </RequireStudentAuth>
        </StudentAuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isProjectRoute) {
    return (
      <DialogProvider>
        <StudentAuthProvider>
          <RequireStudentAuth>
            <StudentOfflineBanner />
            <Suspense fallback={<FullPageLoader />}>
              <ProjectStudentPage />
            </Suspense>
          </RequireStudentAuth>
        </StudentAuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isStudentRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard stampOnly />
        <StudentProvider>
          <Suspense fallback={<FullPageLoader />}>
            <StudentApp />
          </Suspense>
        </StudentProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isSubsRoute) {
    return withDialogs(withAuth(whenLoaded(<SubsApp />)));
  }

  if (isQuizRoute) {
    return studentPage(<QuizStudentApp />, { tours: true });
  }

  if (isNextUpRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard stampOnly />
        <Suspense fallback={<FullPageLoader />}>
          <NextUpStudentApp />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (!isConfigured && !isAuthBypass) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-lg p-8 text-center">
          <h1 className="text-2xl font-bold text-slate-800 mb-4">
            Configuration Required
          </h1>
          <p className="text-slate-600 mb-6">
            The application is missing Firebase configuration credentials.
            Please check your environment variables or <code>.env</code> file.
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
  }

  if (pathname === '/connect') {
    return withAuth(whenLoaded(<ClaudeConnectPage />));
  }

  if (isInviteRoute) {
    return withDialogs(withAuth(whenLoaded(<InviteAcceptance />)));
  }

  if (isPlcInviteRoute) {
    return withDialogs(withAuth(whenLoaded(<PlcInviteAcceptance />)));
  }

  if (isRemoteRoute) {
    return (
      <DialogProvider>
        <AuthProvider>
          <AuthenticatedApp isRemote={true} />
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  return (
    <DialogProvider>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
      <DialogContainer />
    </DialogProvider>
  );
};

export default App;
