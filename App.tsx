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

// Lazy load heavy components for code splitting
// Using named export pattern: import(...).then(module => ({ default: module.ExportName }))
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
// View as student only: records a tour for the admin's own tab to save.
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
// SPIKE — Classroom Add-on student handshake de-risk page (throwaway).
const ClassroomAddonStudentSpike = lazy(() =>
  import('./components/classroomAddon/StudentSpikeRoute').then((module) => ({
    default: module.ClassroomAddonStudentSpike,
  }))
);
// SPIKE — Classroom Add-on teacher discovery de-risk page (throwaway).
const ClassroomAddonTeacherSpike = lazy(() =>
  import('./components/classroomAddon/TeacherDiscoveryRoute').then(
    (module) => ({
      default: module.ClassroomAddonTeacherSpike,
    })
  )
);
// Classroom Add-on teacher VIEW — in-iframe quiz grading (no addOnToken launch).
const ClassroomAddonTeacherReview = lazy(() =>
  import('./components/classroomAddon/TeacherReviewRoute').then((module) => ({
    default: module.ClassroomAddonTeacherReview,
  }))
);
// Schoology LTI 1.3 launch surface (validated-launch view; runner/picker land later).
const LtiLaunchPage = lazy(() =>
  import('@/components/lti/LtiLaunchPage').then((module) => ({
    default: module.LtiLaunchPage,
  }))
);
// Schoology LTI 1.3 deep-linking teacher resource picker (/lti/teacher?mode=deeplink).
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
// Public legal/support pages — anonymous, no providers; must load without
// sign-in (Google OAuth consent + Marketplace require public Privacy/Terms URLs).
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
// DEV-only: gate the dynamic import itself (not just the render) so Rollup
// dead-code-eliminates the harness chunk from production builds.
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
// Also built for the spartboard-dev site so the model can be measured on a real Chromebook (#2350).
const PronunciationDevHarness =
  import.meta.env.DEV ||
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'spartboard-dev'
    ? lazy(() =>
        import('./components/dev/PronunciationDevHarness').then((module) => ({
          default: module.PronunciationDevHarness,
        }))
      )
    : null;
// Web tour playback harness and its fixture site; also on the spartboard-dev site so a real install can play it.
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
// Also built into auth-bypass (E2E) builds for the library end-padding guard.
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
// Also built into auth-bypass (E2E) builds for the widget grader.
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
// DEV-ONLY: the shared student join, class and locked screens on fixtures.
const StudentScreensDevHarness = import.meta.env.DEV
  ? lazy(() =>
      import('./components/dev/StudentScreensDevHarness').then((m) => ({
        default: m.StudentScreensDevHarness,
      }))
    )
  : null;
// Also built into auth-bypass (E2E) builds for the student page end-padding guard.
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

// Also built into auth-bypass (E2E) builds for tests/e2e/flashcards-speak.spec.ts.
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

/**
 * Reactive `window.location.pathname` for the manual SPA router. Subscribes to
 * the native `popstate` (browser back/forward) AND our `SPA_NAVIGATE_EVENT`
 * (programmatic push/replace, which doesn't fire `popstate`) so in-app
 * navigation re-renders the router without a full reload. Used by the PLC
 * routes (Decision 0.3) so `/plc/:id/:section` deep-links and back/forward work.
 */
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

  // M1 full sign-in lockout: the membership snapshot latched `accessDeactivated`
  // because this user's org member doc is `status: 'inactive'`. Sign them out
  // (idempotent — signOut no-ops once `user` is already null) and show the
  // DeactivatedScreen. The screen is rendered on the sticky flag below
  // REGARDLESS of `user`, so signing out doesn't bounce them to the login page
  // and lose the deactivation message. Effect is the right tool here: signOut
  // is an external-system (Firebase Auth) side-effect, not derived state.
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
    // While the persisted session resolves, show a plain loader so returning
    // teachers don't get a flash of the marketing page before the dashboard.
    if (loading) {
      return <FullPageLoader />;
    }
    // Signed-out: one sign-in card for every visitor, so an Orono teacher is
    // never marketed to. What SpartBoard is lives at /about, never here.
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SignInPage minimal={isRemote} />
      </Suspense>
    );
  }

  // The resolver refuses an unlicensed district only while the sign-in list switch is on.
  if (signInUnlicensed) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <UnlicensedScreen />
      </Suspense>
    );
  }

  // A district user whose role couldn't be checked never gets the teacher app; admins keep it.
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

/** Rendered inside DashboardProvider so it can access both auth and dashboard context. */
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

  // Revokes expired sub-share Drive grants the hourly server sweep could not (no stored Drive grant or a Drive error).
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

  // Build the library copies a teammate's delegated print run deferred to this
  // teacher's own sign-in (PLC_DELEGATED_PAPER_PRINTING.md D20) — their Drive
  // is live here, which is the whole reason the server could not do it.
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

  // Two paths to "this is a student":
  //   - `isStudentRole` — token carries `studentRole: true`. Real SSO
  //     students minted by `studentLoginV1`. They have a valid student
  //     session, so we just redirect to /my-assignments without signing
  //     out — `RequireStudentAuth` on that route validates the same
  //     `studentRole` claim and lets them through.
  //   - `roleId === 'student'` — legacy student who signed in via regular
  //     Google Sign-In and was invited into the org with a student role.
  //     Their token has no studentRole claim, so /my-assignments would
  //     bounce them anyway; sign them out so the next sign-in goes through
  //     the proper student flow.
  // The Firestore rule on /users/{uid}/dashboards is the actual security
  // boundary; this just keeps either kind of student from briefly seeing
  // the empty teacher shell before the rule denies their writes.
  //
  // We gate on `roleResolved` so the decision waits for both the
  // `studentRole` claim AND the org-members snapshot to settle. Without
  // that, a legacy student would slip past during the ~hundreds-of-ms
  // window where `roleId` is still null.
  const isStudent = isStudentRole || roleId === 'student';
  useEffect(() => {
    if (!profileLoaded || !roleResolved || !isStudent) return;

    if (isStudentRole) {
      // Real SSO session — token is already valid for /my-assignments.
      // Don't sign out; just navigate.
      window.location.replace('/my-assignments');
      return;
    }

    // Legacy student — invalidate their teacher session before redirect so
    // the next sign-in goes through the proper student flow. Race signOut
    // against an arbitrary 2-second upper bound so a hung sign-out doesn't
    // strand them on the loader; the navigation tears the SPA down either
    // way, and `window.location.replace` is idempotent so we don't gate the
    // call on an effect-cleanup flag (a sign-out-induced effect re-run
    // could otherwise cancel a redirect we still want to fire).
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

  // Hold on the loader while role resolution is in flight so a legacy
  // student doesn't briefly see the dashboard shell before the redirect
  // fires, and once we know they're a student until the redirect lands.
  if (!roleResolved || isStudent) {
    return <FullPageLoader />;
  }

  // Wait for the user's profile and first dashboard load before deciding what to show.
  // Also wait for an active dashboard: DashboardContext can emit loading=false before
  // the default board has been created (async saveDashboard on first sign-in), and the
  // setup wizard's setGlobalStyle() is a no-op when activeDashboard is null.
  if (!profileLoaded || dashLoading || !activeDashboard) {
    return <FullPageLoader />;
  }

  // First-time users go straight to the board (D2).
  if (!setupCompleted) {
    // The starting Dock tools depend on role and permissions, so wait for them to settle.
    if (!globalPermissionsLoaded || isAdmin === null) return <FullPageLoader />;
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FirstRunSetup fallback={<FullPageLoader />} />
      </Suspense>
    );
  }

  // PLC route (Decision 0.3): `/plc/:plcId/:section` mounts the PLC workspace
  // as a full-screen overlay ON TOP of the dashboard, inside the teacher shell
  // so the PLC section bodies that read `useDashboard` keep working and "close"
  // returns to the warm board underneath. The route is pathname-driven (the
  // `usePathname` subscription above re-renders on push/pop), so deep-links and
  // browser back/forward work.
  const plcParsed = pathname.startsWith('/plc') ? parsePlcPath(pathname) : null;
  const isPlcRoute =
    plcParsed !== null && (pathname === '/plc' || plcParsed.plcId !== null);
  // Gradebook (GRADEBOOK.md D4): the same full-screen overlay pattern as PLC.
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

/** The student app a View as student tab previews; the gate renders it only after sign-in. */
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
  // View as student (ADMIN_VIEW_AS.md D15): a student app, read-only, signed in as the student.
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

  // Super admin View as tab: the Substitute Portal on /subs, otherwise the teacher app, signed in as the target.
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

  // Simple routing for Student View
  const pathname = window.location.pathname;
  const isMiniAppRoute = pathname.startsWith('/miniapp/');
  // Catch `/r`, `/r/`, and `/r/:code` so typos hit the resolver's
  // not-found UI instead of mounting the full teacher app + providers.
  const isShortLinkRoute = pathname === '/r' || pathname.startsWith('/r/');
  const isStudentRoute = pathname === '/join' || pathname.startsWith('/join/');
  const isQuizRoute = pathname === '/quiz' || pathname.startsWith('/quiz/');
  const isNextUpRoute =
    pathname === '/nextup' || pathname.startsWith('/nextup/');
  const isRemoteRoute =
    pathname === '/remote' || pathname.startsWith('/remote/');
  const isVideoActivityRoute =
    pathname === '/activity' || pathname.startsWith('/activity/');
  // `/activity-wall/gallery/{shareId}` is a chrome-free, provider-free
  // "art gallery" page — checked before the submission-flow route below
  // so it never mounts DialogProvider/StudentIdleTimeoutGuard.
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
  // Projects widget student page (docs/plans/shipped/PROJECTS_WIDGET.md §6). Same
  // GIS-authenticated audience as /my-assignments, which is what links to it.
  const isProjectRoute = pathname.startsWith('/project/');
  // Phase A — `/subs` is the substitute teacher portal. Mounted outside the
  // teacher AuthProvider/DashboardProvider so dashboard listeners don't fire
  // for subs. Phase 4 will wrap this in a domain-gated AuthProvider.
  const isSubsRoute = pathname === '/subs' || pathname.startsWith('/subs/');
  // SPIKE — Classroom Add-on routes. Anonymous entry; the page drives its own
  // Google OAuth + custom-token sign-in, so no teacher providers are mounted.
  const isClassroomAddonRoute = pathname.startsWith('/classroom-addon/');

  // Schoology LTI 1.3 launch routes (/lti/login + /lti/launch are Cloud Functions
  // via hosting rewrites; /lti/student + /lti/teacher are this SPA surface).
  const isLtiRoute = pathname.startsWith('/lti/');

  // Short-link resolver. Runs outside every provider so anonymous visitors
  // can follow admin-created /r/:code links without triggering Firebase
  // Auth, dashboard listeners, or any other heavy setup. The resolver does
  // a single Firestore lookup + client-side redirect.
  if (isShortLinkRoute) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ShortLinkRedirect />
      </Suspense>
    );
  }

  // Activity Wall gallery — chrome-free, view-only "art gallery" page for
  // a wall's submissions. Mirrors the short-link resolver above: no
  // providers, no auth, no Firestore listeners beyond what the view
  // itself subscribes to, since viewers are anonymous by design.
  if (isActivityWallGalleryRoute) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ActivityWallGalleryView />
      </Suspense>
    );
  }

  // A Staff-audience Flashcards link signs in with a district Google account instead.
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

  // Assigned Flashcards need the SSO student token for progress and submit.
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

  // Assigned Writing reads the session and the student's own response under the SSO token.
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

  // The student Writing page on a fake session; dev builds only.
  if (WritingDevHarness && pathname === '/writing-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WritingDevHarness />
      </Suspense>
    );
  }

  // Writing peer review setup and student views on fixtures; dev builds only.
  if (WritingPeerDevHarness && pathname === '/writing-peer-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WritingPeerDevHarness />
      </Suspense>
    );
  }

  // Writing results, grader and returned feedback on fixtures; dev builds only.
  if (WritingGraderDevHarness && pathname === '/writing-grader-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <WritingGraderDevHarness />
      </Suspense>
    );
  }

  // Public Flashcards snapshots are intentionally provider-free. A single
  // unguessable document id grants read access, including inside LMS iframes.
  if (isFlashcardsRoute) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicFlashcardsPage />
      </Suspense>
    );
  }

  // Spotify OAuth callback — loaded into the popup window opened by
  // `connectSpotify()`. Posts the auth code back to `window.opener` and
  // closes itself; no providers, no auth, no Firestore listeners needed.
  if (pathname === '/spotify-callback') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <SpotifyCallback />
      </Suspense>
    );
  }

  // SMART Notebook -> .spartnb converter. Pure client-side tool; no auth, no
  // Firestore, no providers. Teachers land here from the "file too large"
  // prompt (or directly) to shrink big notebooks before importing.
  if (pathname === '/convert' || pathname.startsWith('/convert/')) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ConverterPage />
      </Suspense>
    );
  }

  // Public legal/support pages. Anonymous, no providers — they must render
  // without sign-in so Google's OAuth consent + Marketplace review can reach
  // the Privacy Policy / Terms URLs. Trailing-slash tolerant because the
  // prerendered static copies (dist/privacy/index.html etc.) make Firebase
  // Hosting redirect /privacy → /privacy/ before the SPA boots.
  const legalPath = pathname.replace(/\/+$/, '');

  // Public product page. Anonymous and provider-free like the legal pages —
  // its sign-in CTAs are plain links to `/`, so it needs no AuthProvider and
  // stays prerenderable.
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

  // The extension's intake tab (WEB_TOURS_UX.md U17): auth and draft writes only, no dashboard.
  if (pathname === '/web-tour-intake') {
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <WebTourIntakePage />
        </Suspense>
      </AuthProvider>
    );
  }

  // A Playground Frame's working widget (UI_PLAYGROUND.md D25): admins only, offline, fixture data.
  if (pathname === '/playground-widget') {
    return (
      <Suspense fallback={null}>
        <PlaygroundWidgetPage />
      </Suspense>
    );
  }

  // Web tours admin page (HELP_CENTER_HOME.md H9): auth and dialogs only, no board.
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

  // A certificate's public check page (PROFESSIONAL_LEARNING.md L24): anonymous, no providers.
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

  // Professional Learning (PROFESSIONAL_LEARNING.md L5): auth and dialogs only, no board.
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

  // Playground Sketch page (UI_PLAYGROUND.md D4): auth and the Sketch only, no board.
  if (pathname.startsWith('/playground/')) {
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <PlaygroundGate />
        </Suspense>
      </AuthProvider>
    );
  }

  // A Course's public family page (COURSE_AND_AGENDA.md D13): anyone, signed out, so no providers at all.
  if (pathname.startsWith('/family/')) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FamilyPage />
      </Suspense>
    );
  }

  // Pictures a teacher drops in for Claude; the link's ticket is the only credential, so no providers.
  if (pathname === '/claude-pictures') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <ClaudePictureUploadPage />
      </Suspense>
    );
  }

  // A tour an admin made public (TOURS_10X.md S6): anyone, signed out, so no providers at all.
  if (pathname.startsWith('/tour-steps/')) {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <PublicTourPage />
      </Suspense>
    );
  }

  // Web tour links (CHROME_EXTENSION.md T9): auth and the published tour only, no dashboard.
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

  // Pilot / district-rollout request form (docs/wide-distro-plan.md Phase 2).
  // Public route; AuthProvider so signed-in users can submit the form, but no
  // dashboard providers (the page must stay light and load for anyone).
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

  // DEV-ONLY: SVG page-editor harness for iterating on the SMART Notebook
  // editor against real pages. The import + component are gated on
  // import.meta.env.DEV, so the harness chunk is excluded from prod builds.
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

  // DEV-ONLY: visual harness for the unified Library primitives (shell,
  // toolbar, cards, assignment rows) at multiple widget sizes. Same
  // import.meta.env.DEV gating as the notebook harness above.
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

  // DEV-ONLY: Playground Unpack and word search on a working widget; auth-bypass only.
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

  // DEV-ONLY: Analysis page against fixtures, for layout checks.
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

  // DEV-ONLY: Admin Settings as another district's admin sees it.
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

  // DEV-ONLY: Caseload page against fixtures, for layout checks.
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

  // DEV-ONLY: gradebook grid against fixtures, for layout checks.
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

  // DEV-ONLY: Teams redesign screens on fixtures; auth-bypass only, so never on a deployed site.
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

  // DEV-ONLY: the built team shell on the mockup's fixtures; auth-bypass only.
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

  // DEV-ONLY: production Notes and Department Hub views on fixtures; auth-bypass only.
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

  // DEV-ONLY: production mentoring views on fixtures; auth-bypass only.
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

  // DEV-ONLY: Teams redesign PLC Data overview build on fixtures; auth-bypass only.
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

  // Real library managers against fixtures; auth-bypass only, so never on a deployed site.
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

  // District library folders design mockup; auth-bypass only.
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

  // My Classes and My Teams panels on fixtures; auth-bypass only, so never on a deployed site.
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

  // Boards window on fixture boards and collections; auth-bypass only, so never on a deployed site.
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

  // One widget on fixtures for the widget grader; auth-bypass only, so never on a deployed site.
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

  // The family link switch and family page on fixtures; auth-bypass only.
  if (FamilyLinkDevHarness && isAuthBypass && pathname === '/family-link-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <FamilyLinkDevHarness />
      </Suspense>
    );
  }

  // Admin Settings > Support staff on fixture data; auth-bypass only.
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

  // Support staff teacher views on a fixture class; auth-bypass only.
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

  // My Classes "View Student Page" on fixtures; auth-bypass only.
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

  // The student landing page on fixtures; auth-bypass only, so never on a deployed site.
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

  // DEV-ONLY: visual harness for the four live teacher session views (Quiz
  // Monitor / Quiz Results / VA Monitor / VA Results) against mock data, so
  // the redesign can be iterated without Firestore. Relies on
  // VITE_AUTH_BYPASS. Same import.meta.env.DEV gating as the harnesses above.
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

  // DEV-ONLY: Import's AI Conversion review steps against fixtures.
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

  // DEV-ONLY: a colleague's item on a shared board, at widget sizes.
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

  // DEV-ONLY: Activity Wall timeline, list and dated axis, against fixtures.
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

  // DEV-ONLY: fixtures for the shared whiteboard answer replay view.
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

  // DEV-ONLY: the student whiteboard canvas with fixture starting pages.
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

  // DEV-ONLY: the whiteboard capture flow (prep, recording, review) with a mocked mic.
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

  // DEV-ONLY: visual harness for the org-admin student media review console
  // (loading / empty / error / truncated / deleting / partial-failure states)
  // against fixtures. Same import.meta.env.DEV gating as the harnesses above.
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

  // DEV-ONLY: visual harness for the SmartNotebook widget's Library / Viewer
  // / PageEditorOverlay UI states against a real converted mock notebook, so
  // Help Center doc screenshots don't need Firestore/Storage. Same
  // import.meta.env.DEV gating as the harnesses above.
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

  // DEV-ONLY: live-tour tip and bar states against fake anchors.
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

  // DEV-ONLY: a live tour's FreshService button, dialog and article, for screenshots.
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

  // DEV-ONLY: the Steps view on seeded Live and web tours, for screenshots.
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

  // The Playground editor on an in-memory Sketch, for screenshots and the Copy image test; auth-bypass only.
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

  // DEV-ONLY: working widget Frames and component Pieces until the Playground canvas mounts them.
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

  // DEV-ONLY: the Web tours page on seeded tours, for screenshots.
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

  // DEV-ONLY: the web tour editor on a seeded tour, for screenshots.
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

  // DEV-ONLY: quiz import version review on fixture reads, for screenshots.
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

  // DEV-ONLY: the checkbox and switch sites on shared components.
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

  // DEV-ONLY: assign stepper pieces on fixtures, for mockups.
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

  // DEV-ONLY: the Quiz grader with handwriting markup on fixture scans, for screenshots.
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
  // DEV-ONLY: the Quiz grader with each paper student's scanned sheet, for screenshots.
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

  // DEV-ONLY: a Professional Learning module page with every activity Part, for screenshots.
  if (LearningModuleDevHarness && pathname === '/learning-module-dev') {
    return (
      <Suspense fallback={<FullPageLoader />}>
        <LearningModuleDevHarness />
      </Suspense>
    );
  }

  // DEV-ONLY: Flashcards Speak player with a scripted recognizer, for screenshots.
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

  // DEV-ONLY: Flashcards Test question nav, for screenshots.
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

  // DEV-ONLY: Guided Learning surfaces with mock data, for screenshots.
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

  // MiniApp student route — anonymous entry, no teacher auth needed.
  // StudentIdleTimeoutGuard is a no-op unless a studentRole (ClassLink-via-
  // Google) session is active; anonymous code+PIN launches and teacher
  // previews pass through untouched.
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

  // Classroom Add-on routes. `/classroom-addon/teacher` is the Attachment Setup
  // (discovery) iframe; everything else under the prefix is the student view.
  if (isClassroomAddonRoute) {
    const isTeacherDiscovery = pathname.startsWith('/classroom-addon/teacher');
    if (isTeacherDiscovery) {
      // The discovery (attach) iframe carries an addOnToken; the teacher VIEW of
      // an already-created attachment (and the per-student work review) does
      // not. Mount the in-iframe grader for the view, the attach flow otherwise.
      const isAttachFlow =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).has('addOnToken');
      // Attach only needs auth (uid + Drive token) — no dashboard listeners. The
      // grader needs DashboardProvider: it reuses the shared FreeResponseGrader
      // whose editor shell reads useDashboard (addToast), so wrap ONLY the review
      // branch — keeping attach lean while the grader has the context it needs.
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
    // Student view: after the custom-token handshake the page renders
    // QuizStudentApp, which self-handles Firebase auth (preserving the SSO
    // student token) and SSO-auto-joins by ?code=. Only DialogProvider needed.
    return (
      <DialogProvider>
        <Suspense fallback={<FullPageLoader />}>
          <ClassroomAddonStudentSpike />
        </Suspense>
        <DialogContainer />
      </DialogProvider>
    );
  }

  // Schoology LTI 1.3 launch surface. Anonymous entry; the page exchanges the
  // one-time launch code for the validated context (and, for a Learner launch, a
  // studentRole custom token it signs in with).
  //
  // Provider scoping by route:
  //   - /lti/teacher?mode=deeplink → the teacher resource PICKER
  //     (LtiDeepLinkPicker), which loads the teacher's SpartBoard quiz library.
  //   - /lti/teacher (instructor resource-link launch) → LtiLaunchPage, which
  //     mounts the in-iframe teacher review for the attached quiz (needs the
  //     teacher's Google session — session ownership gates responses).
  // The deep-link picker needs AuthProvider (the uid + Drive token), mirroring
  // the Classroom teacher-discovery attach flow (AuthProvider, but no
  // DashboardProvider). So ALL /lti/teacher routes get AuthProvider.
  //   - /lti/student → LtiLaunchPage's student runner only; it never calls
  //     useAuth, so it stays on DialogProvider alone (no teacher Firestore
  //     listeners for anonymous students).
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

  // Video Activity student route — anonymous entry, no teacher auth needed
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

  // Public poll voting route — anonymous entry, no teacher auth needed.
  // Mirrors the activity-wall branch: DialogProvider + StudentIdleTimeoutGuard
  // wrap a lazy participant app. The `?code=` join code resolves to the
  // session doc, which carries the questions and the teacher's cursor.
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

  // Guided Learning student route — anonymous entry, no teacher auth needed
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

  // Student login route — PII-free GIS sign-in, NOT behind AuthProvider.
  // The page is itself the auth gate; it signs the student in with a custom
  // token once the Cloud Function verifies the Google id_token.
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

  // My Assignments route — landing page for GIS-authenticated students.
  // StudentAuthProvider owns the auth lifecycle (idle timeout, custom claims).
  // RequireStudentAuth gates rendering on a valid student token and redirects
  // to /student/login when missing.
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

  // Substitute teacher portal — Google sign-in required, @orono.k12.mn.us
  // domain enforced inside SubsApp via a small auth gate. Mounted outside
  // DashboardProvider so teacher dashboard listeners never fire for subs.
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

  // Quiz student route — QuizStudentApp self-handles Firebase auth
  // (signInAnonymously when no current user; preserves the SSO student-
  // custom-token user otherwise). No teacher AuthContext consumers in the
  // quiz tree, so wrapping in <AuthProvider> would only mount admin-only
  // Firestore listeners that fail with permission-denied for students.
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

  // Next Up student route — anonymous entry allowed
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

  // Claude connector OAuth consent (docs/plans/shipped/CLAUDE_CONNECTOR.md); teacher auth only, no dashboard.
  if (pathname === '/connect') {
    return (
      <AuthProvider>
        <Suspense fallback={<FullPageLoader />}>
          <ClaudeConnectPage />
        </Suspense>
      </AuthProvider>
    );
  }

  // Invite-acceptance route — requires Firebase auth so the user can claim
  // their invitation, but does NOT need DashboardProvider/CustomWidgetsProvider
  // (those mount heavy code the invite page doesn't need, and a failed invite
  // should not trigger dashboard loading).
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

  // PLC-invite landing route — separate from the org-invite route because
  // PLC invites live in a different collection (`plc_invitations`) and are
  // sent/accepted through `usePlcInvitations` rather than the callable
  // claim function.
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

  // Mobile Remote Control — same auth requirements as the main teacher view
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
