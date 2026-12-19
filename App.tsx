import React, { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { SPA_NAVIGATE_EVENT, parsePlcPath } from './utils/plcPath';
import { parseGradebookPath } from './utils/gradebookPath';
import { isGettingStartedRoute } from './config/gettingStarted';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import { useReconcileExpiredSubShares } from './hooks/useReconcileExpiredSubShares';
import { usePendingTeammateQuizCopies } from './hooks/usePendingTeammateQuizCopies';
import { CustomWidgetsProvider } from './context/CustomWidgetsContext';
import { SavedWidgetsProvider } from './context/SavedWidgetsContext';
import { DashboardProvider } from './context/DashboardContext';
import { useDashboard } from './context/useDashboard';
import { DialogProvider } from './context/DialogContext';
import { DialogContainer } from './components/common/DialogContainer';
import { PageLoader } from './components/common/PageLoader';
import { UpdateNotification } from './components/layout/UpdateNotification';
import { ForceReloadWatcher } from './components/layout/ForceReloadWatcher';
import { DriveDisconnectBanner } from './components/common/DriveDisconnectBanner';
import { DriveOfflineGrantCard } from './components/common/DriveOfflineGrantCard';
import { SchoologyLinkNudge } from './components/classes/SchoologyLinkNudge';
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

watchFrameReady();

const GettingStartedWelcome = lazy(() =>
  import('./components/gettingStarted/GettingStartedWelcome').then(
    (module) => ({ default: module.GettingStartedWelcome })
  )
);
const FirstRunSetup = lazy(() =>
  import('./components/gettingStarted/FirstRunSetup').then((module) => ({
    default: module.FirstRunSetup,
  }))
);
const MobileRemoteApp = lazy(() =>
  import('./components/remote/MobileRemoteView').then((module) => ({
    default: module.MobileRemoteView,
  }))
);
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
const QuizStudentApp = lazy(() =>
  import('./components/quiz/QuizStudentApp').then((module) => ({
    default: module.QuizStudentApp,
  }))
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
  import('./components/classroomAddon/TeacherReviewRoute').then((module) => ({
    default: module.ClassroomAddonTeacherReview,
  }))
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
const StudentLoginPage = lazy(() =>
  import('./components/student/StudentLoginPage').then((module) => ({
    default: module.StudentLoginPage,
  }))
);
const MyAssignmentsPage = lazy(() =>
  import('./components/student/MyAssignmentsPage').then((module) => ({
    default: module.MyAssignmentsPage,
  }))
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
const DashboardView = lazy(() =>
  import('./components/layout/DashboardView').then((module) => ({
    default: module.DashboardView,
  }))
);
const PlcRouteHost = lazy(() =>
  import('./components/plc/PlcRouteHost').then((module) => ({
    default: module.PlcRouteHost,
  }))
);
const GradebookRouteHost = lazy(() =>
  import('./components/gradebook/GradebookRouteHost').then((module) => ({
    default: module.GradebookRouteHost,
  }))
);
const LibraryRouteHost = lazy(() =>
  import('./components/libraryPage/LibraryRouteHost').then((module) => ({
    default: module.LibraryRouteHost,
  }))
);
const CaseloadRouteHost = lazy(() =>
  import('./components/supportStaff/caseload/CaseloadRouteHost').then(
    (module) => ({ default: module.CaseloadRouteHost })
  )
);
const GettingStartedPage = lazy(() =>
  import('./components/gettingStarted/GettingStartedPage').then((module) => ({
    default: module.GettingStartedPage,
  }))
);
const AdminWeatherFetcher = lazy(() =>
  import('./components/admin/AdminWeatherFetcher').then((module) => ({
    default: module.AdminWeatherFetcher,
  }))
);
const AdminCalendarFetcher = lazy(() =>
  import('./components/admin/AdminCalendarFetcher').then((module) => ({
    default: module.AdminCalendarFetcher,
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
const AnalysisRouteHost = lazy(() =>
  import('./components/analysis/AnalysisRouteHost').then((module) => ({
    default: module.AnalysisRouteHost,
  }))
);
const StudentSupportsRouteHost = lazy(() =>
  import('./components/supportStaff/studentSupports/StudentSupportsRouteHost').then(
    (module) => ({ default: module.StudentSupportsRouteHost })
  )
);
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
const WritingAssignmentPage = lazy(() =>
  import('./components/student/writing/WritingAssignmentPage').then(
    (module) => ({ default: module.WritingAssignmentPage })
  )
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

const FullPageLoader = () => <PageLoader />;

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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <DeactivatedScreen />
      </Suspense>
    );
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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <UnlicensedScreen />
      </Suspense>
    );
  }

  if (roleUnconfirmed && isAdmin !== true) {
    if (isAdmin === null) return <FullPageLoader />;
    return (
      <Suspense fallback={<FullPageLoader />}>
        <RoleUnconfirmedScreen />
      </Suspense>
    );
  }

  if (isRemote) {
    return (
      <CustomWidgetsProvider>
        <SavedWidgetsProvider>
          <DashboardProvider>
            <Suspense fallback={<FullPageLoader />}>
              <MobileRemoteApp />
            </Suspense>
          </DashboardProvider>
        </SavedWidgetsProvider>
      </CustomWidgetsProvider>
    );
  }

  return (
    <CustomWidgetsProvider>
      <SavedWidgetsProvider>
        <DashboardProvider>
          <AppContent />
        </DashboardProvider>
      </SavedWidgetsProvider>
    </CustomWidgetsProvider>
  );
};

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
  } = useAuth();
  const {
    loading: dashLoading,
    activeDashboard,
    driveService,
    addToast,
  } = useDashboard();

  useReconcileExpiredSubShares({
    uid: user?.uid ?? null,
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
    if (!globalPermissionsLoaded || isAdmin === null) return <FullPageLoader />;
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
          <GettingStartedWelcome />
        </Suspense>
      )}
      {isPlcRoute && plcParsed && (
        <Suspense fallback={<FullPageLoader />}>
          <PlcRouteHost parsed={plcParsed} />
        </Suspense>
      )}
      {gradebookParsed && (
        <Suspense fallback={<FullPageLoader />}>
          <GradebookRouteHost parsed={gradebookParsed} />
        </Suspense>
      )}
      {pathname === '/library' && canAccessFeature('library-page') && (
        <Suspense fallback={<FullPageLoader />}>
          <LibraryRouteHost />
        </Suspense>
      )}
      {pathname === '/analysis' && canAccessFeature('analysis') && (
        <Suspense fallback={<FullPageLoader />}>
          <AnalysisRouteHost />
        </Suspense>
      )}
      {pathname === '/caseload' && canAccessFeature('support-staff') && (
        <Suspense fallback={<FullPageLoader />}>
          <CaseloadRouteHost />
        </Suspense>
      )}
      {pathname === '/student-supports' &&
        canAccessFeature('support-staff') && (
          <Suspense fallback={<FullPageLoader />}>
            <StudentSupportsRouteHost />
          </Suspense>
        )}
      {isGettingStartedRoute(pathname) && (
        <Suspense fallback={<FullPageLoader />}>
          <GettingStartedPage />
        </Suspense>
      )}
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
  const isQuizRoute = pathname === '/quiz' || pathname.startsWith('/quiz/');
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
  const isWritingAssignmentRoute = pathname.startsWith('/writing/');
  const isFlashcardsRoute =
    !isFlashcardAssignmentRoute && pathname.startsWith('/flashcards/');
  const isInviteRoute = pathname.startsWith('/invite/');
  const isPlcInviteRoute = pathname.startsWith('/plc-invite/');
  const isStudentLoginRoute =
    pathname === '/student/login' || pathname.startsWith('/student/login/');
  const isMyAssignmentsRoute =
    pathname === '/my-assignments' || pathname.startsWith('/my-assignments/');
  const isProjectRoute = pathname.startsWith('/project/');
  const isSubsRoute = pathname === '/subs' || pathname.startsWith('/subs/');
  const isClassroomAddonRoute = pathname.startsWith('/classroom-addon/');

  const isLtiRoute = pathname.startsWith('/lti/');

  if (isShortLinkRoute) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ShortLinkRedirect />
      </Suspense>
    );
  }

  if (isActivityWallGalleryRoute) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ActivityWallGalleryView />
      </Suspense>
    );
  }

  if (
    isFlashcardAssignmentRoute &&
    new URLSearchParams(window.location.search).get('staff') === '1'
  ) {
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <FlashcardStaffRoute />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WritingDevHarness />
      </Suspense>
    );
  }

  if (WritingPeerDevHarness && pathname === '/writing-peer-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WritingPeerDevHarness />
      </Suspense>
    );
  }

  if (WritingGraderDevHarness && pathname === '/writing-grader-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WritingGraderDevHarness />
      </Suspense>
    );
  }

  if (isFlashcardsRoute) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicFlashcardsPage />
      </Suspense>
    );
  }

  if (pathname === '/spotify-callback') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SpotifyCallback />
      </Suspense>
    );
  }

  if (pathname === '/convert' || pathname.startsWith('/convert/')) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ConverterPage />
      </Suspense>
    );
  }

  const legalPath = pathname.replace(/\/+$/, '');

  if (legalPath === '/about') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <AboutPage />
      </Suspense>
    );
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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LegalPage />
      </Suspense>
    );
  }

  if (pathname === '/web-tour-intake') {
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <WebTourIntakePage />
        </Suspense>
      </AuthProvider>
    );
  }

  if (pathname === '/playground-widget') {
    return (
      <Suspense fallback={null}>
        <PlaygroundWidgetPage />
      </Suspense>
    );
  }

  if (pathname === '/web-tours') {
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <WebToursGate />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (
    pathname === CERTIFICATE_CHECK_PATH ||
    pathname.startsWith(`${CERTIFICATE_CHECK_PATH}/`)
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <CertificateCheckPage />
      </Suspense>
    );
  }

  if (pathname === PROFESSIONAL_LEARNING_PATH) {
    if (inLearningFrame()) return <EmbeddedContinue />;
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <ProfessionalLearningGate />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (pathname.startsWith('/playground/')) {
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <PlaygroundGate />
        </Suspense>
      </AuthProvider>
    );
  }

  if (pathname.startsWith('/family/')) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FamilyPage />
      </Suspense>
    );
  }

  if (pathname === '/claude-pictures') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ClaudePictureUploadPage />
      </Suspense>
    );
  }

  if (pathname.startsWith('/tour-steps/')) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicTourPage />
      </Suspense>
    );
  }

  if (pathname.startsWith('/tour/')) {
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <WebTourHubPage />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (legalPath === '/request') {
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <RequestRolloutPage />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (
    import.meta.env.DEV &&
    NotebookEditorDevHarness &&
    pathname === '/notebook-editor-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <NotebookEditorDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    ClassEditorPageDevHarness &&
    pathname === '/class-editor-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ClassEditorPageDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    SupportAccommodationsDevHarness &&
    pathname === '/support-accommodations-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SupportAccommodationsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    LibraryPageDevHarness &&
    pathname === '/library-page-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LibraryPageDevHarness />
      </Suspense>
    );
  }

  if (import.meta.env.DEV && LibraryDevHarness && pathname === '/library-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LibraryDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    PlaygroundUnpackDevHarness &&
    isAuthBypass &&
    pathname === '/playground-unpack-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PlaygroundUnpackDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    AnalysisDevHarness &&
    isAuthBypass &&
    pathname === '/analysis-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <AnalysisDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    DistrictAdminDevHarness &&
    isAuthBypass &&
    pathname === '/district-admin-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <DistrictAdminDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    CaseloadDevHarness &&
    isAuthBypass &&
    pathname === '/caseload-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <CaseloadDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    GradebookDevHarness &&
    isAuthBypass &&
    pathname === '/gradebook-dev'
  ) {
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <GradebookDevHarness />
        </Suspense>
      </AuthProvider>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsRedesignDevHarness &&
    isAuthBypass &&
    pathname === '/teams-redesign-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsRedesignDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsShellDevHarness &&
    isAuthBypass &&
    pathname === '/teams-shell-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsShellDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsNotesDevHarness &&
    isAuthBypass &&
    pathname === '/teams-notes-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsNotesDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsMentoringDevHarness &&
    isAuthBypass &&
    pathname === '/teams-mentoring-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsMentoringDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsPlcDataDevHarness &&
    isAuthBypass &&
    pathname === '/teams-plc-data-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsPlcDataDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsB4DevHarness &&
    isAuthBypass &&
    pathname === '/teams-b4-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsB4DevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    MemberSuggestDevHarness &&
    isAuthBypass &&
    pathname === '/team-email-suggest-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <MemberSuggestDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    WidgetAnalyticsDevHarness &&
    isAuthBypass &&
    pathname === '/widget-analytics-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WidgetAnalyticsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TeamsAdminDefaultsDevHarness &&
    isAuthBypass &&
    pathname === '/teams-admin-defaults-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TeamsAdminDefaultsDevHarness />
      </Suspense>
    );
  }

  if (WebTourPlaybackDevHarness && pathname === '/web-tour-playback-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WebTourPlaybackDevHarness />
      </Suspense>
    );
  }

  if (
    WebTourFixtureSite &&
    (pathname === '/web-tour-fixture-dev' ||
      pathname.startsWith('/web-tour-fixture-dev/'))
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WebTourFixtureSite />
      </Suspense>
    );
  }

  if (PronunciationDevHarness && pathname === '/pronunciation-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PronunciationDevHarness />
      </Suspense>
    );
  }

  if (SpartyDevGallery && pathname === '/sparty-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SpartyDevGallery />
      </Suspense>
    );
  }

  if (
    LibraryManagersDevHarness &&
    isAuthBypass &&
    pathname === '/library-managers-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LibraryManagersDevHarness />
      </Suspense>
    );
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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SidebarListsDevHarness />
      </Suspense>
    );
  }

  if (
    BoardsFoldersDevHarness &&
    isAuthBypass &&
    pathname === '/boards-folders-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <BoardsFoldersDevHarness />
      </Suspense>
    );
  }

  if (
    WidgetGraderHarness &&
    isAuthBypass &&
    pathname === '/widget-grader-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WidgetGraderHarness />
      </Suspense>
    );
  }

  if (FamilyLinkDevHarness && isAuthBypass && pathname === '/family-link-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FamilyLinkDevHarness />
      </Suspense>
    );
  }

  if (
    SupportStaffAdminDevHarness &&
    isAuthBypass &&
    pathname === '/support-staff-admin-dev'
  ) {
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <SupportStaffAdminDevHarness />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (
    SupportStaffDevHarness &&
    isAuthBypass &&
    pathname === '/support-staff-dev'
  ) {
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <SupportStaffDevHarness />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (
    ClassStudentPageDevHarness &&
    isAuthBypass &&
    pathname === '/class-student-page-dev'
  ) {
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <ClassStudentPageDevHarness />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (StudentScreensDevHarness && pathname === '/student-screens-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <StudentScreensDevHarness />
      </Suspense>
    );
  }

  if (
    StudentLandingDevHarness &&
    isAuthBypass &&
    pathname === '/student-landing-dev'
  ) {
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <StudentLandingDevHarness />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (
    import.meta.env.DEV &&
    SessionViewsDevHarness &&
    pathname === '/session-views-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SessionViewsDevHarness />
      </Suspense>
    );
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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SharedBoardItemDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    ActivityWallTimelineDevHarness &&
    pathname === '/activity-wall-timeline-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ActivityWallTimelineDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    WhiteboardReplayDevHarness &&
    pathname === '/whiteboard-replay-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WhiteboardReplayDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    PromptFormattingDevHarness &&
    pathname === '/prompt-formatting-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PromptFormattingDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    StudentWindowsDevHarness &&
    pathname === '/student-windows-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <StudentWindowsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    StudentKeyboardsDevHarness &&
    pathname === '/student-keyboards-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <StudentKeyboardsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    WhiteboardDevHarness &&
    pathname === '/whiteboard-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WhiteboardDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    WhiteboardCaptureDevView &&
    pathname === '/whiteboard-capture-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WhiteboardCaptureDevView />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    MediaReviewDevHarness &&
    pathname === '/media-review-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <MediaReviewDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    NotebookViewsDevHarness &&
    pathname === '/notebook-views-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <NotebookViewsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    LiveTourViewsDevHarness &&
    pathname === '/live-tour-views-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LiveTourViewsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    LiveTourFreshserviceDevHarness &&
    pathname === '/live-tour-freshservice-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LiveTourFreshserviceDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    TourStepsDevHarness &&
    pathname === '/tour-steps-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <TourStepsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    SharedPiecesDevHarness &&
    isAuthBypass &&
    pathname === '/shared-pieces-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SharedPiecesDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    SectionLabelDevHarness &&
    isAuthBypass &&
    pathname === '/section-labels-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SectionLabelDevHarness />
      </Suspense>
    );
  }

  if (
    PlaygroundEditorDevHarness &&
    isAuthBypass &&
    pathname === '/playground-editor-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PlaygroundEditorDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    PlaygroundWidgetsDevHarness &&
    isAuthBypass &&
    pathname === '/playground-widgets-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PlaygroundWidgetsDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    WebToursDevHarness &&
    isAuthBypass &&
    pathname === '/web-tours-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WebToursDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    WebTourEditorDevHarness &&
    isAuthBypass &&
    pathname === '/web-tour-editor-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WebTourEditorDevHarness />
      </Suspense>
    );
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
    return (
      <Suspense fallback={<FullPageLoader />}>
        <CheckboxSwitchSitesDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    AssignStepperDevHarness &&
    pathname === '/assign-stepper-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <AssignStepperDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    PaperTestDevHarness &&
    pathname === '/paper-test-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PaperTestDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    PaperMarkupDevHarness &&
    pathname === '/paper-markup-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PaperMarkupDevHarness />
      </Suspense>
    );
  }
  if (
    import.meta.env.DEV &&
    PaperScanGraderDevHarness &&
    pathname === '/paper-scan-grader-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PaperScanGraderDevHarness />
      </Suspense>
    );
  }
  if (
    import.meta.env.DEV &&
    ScanSheetPrintDevHarness &&
    pathname === '/scan-sheet-print-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ScanSheetPrintDevHarness />
      </Suspense>
    );
  }

  if (LearningModuleDevHarness && pathname === '/learning-module-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LearningModuleDevHarness />
      </Suspense>
    );
  }

  if (SpeakPlayerDevHarness && pathname === '/speak-player-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SpeakPlayerDevHarness />
      </Suspense>
    );
  }

  if (
    FlashcardsSpeakFlowDevHarness &&
    (import.meta.env.DEV || isAuthBypass) &&
    pathname === '/flashcards-speak-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FlashcardsSpeakFlowDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    FlashcardsTestNavDevHarness &&
    pathname === '/flashcards-test-nav-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FlashcardsTestNavDevHarness />
      </Suspense>
    );
  }

  if (
    import.meta.env.DEV &&
    GlViewsDevHarness &&
    pathname === '/gl-views-dev'
  ) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <GlViewsDevHarness />
      </Suspense>
    );
  }

  if (isMiniAppRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard />
        <StudentOfflineBanner />
        <Suspense fallback={<FullPageLoader />}>
          <MiniAppStudentApp />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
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
                <DashboardProvider>
                  <ClassroomAddonTeacherReview />
                </DashboardProvider>
              )}
            </Suspense>
          </AuthProvider>
          <DialogContainer />
        </DialogProvider>
      );
    }
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <ClassroomAddonStudentSpike />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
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
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard />
        <Suspense fallback={<FullPageLoader />}>
          <VideoActivityStudentApp />
        </Suspense>
        <StudentTours />
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isActivityWallRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard />
        <StudentOfflineBanner />
        <Suspense fallback={<FullPageLoader />}>
          <ActivityWallStudentApp />
        </Suspense>
        <StudentTours />
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isPollVoteRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard />
        <StudentOfflineBanner />
        <Suspense fallback={<FullPageLoader />}>
          <PollVoteApp />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  const isGuidedLearningRoute = pathname.startsWith('/guided-learning/');

  if (isGuidedLearningRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard />
        <StudentOfflineBanner />
        <Suspense fallback={<FullPageLoader />}>
          <GuidedLearningStudentApp />
        </Suspense>
        <StudentTours />
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isStudentLoginRoute) {
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <StudentLoginPage />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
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
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <SubsApp />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isQuizRoute) {
    return (
      <DialogProvider>
        <StudentIdleTimeoutGuard />
        <Suspense fallback={<FullPageLoader />}>
          <QuizStudentApp />
        </Suspense>
        <StudentTours />
        <DialogContainer />
      </DialogProvider>
    );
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
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <ClaudeConnectPage />
        </Suspense>
      </AuthProvider>
    );
  }

  if (isInviteRoute) {
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <InviteAcceptance />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  if (isPlcInviteRoute) {
    return (
      <DialogProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoader />}>
            <PlcInviteAcceptance />
          </Suspense>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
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
