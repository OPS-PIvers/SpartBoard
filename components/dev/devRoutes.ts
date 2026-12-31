import type { ComponentType } from 'react';
import { isAuthBypass } from '@/config/firebase';
import { lazyNamed } from '@/utils/lazyNamed';

export interface DevRoute {
  Page: ComponentType;
  needsAuthBypass?: boolean;
  within?: 'dialogs' | 'auth';
  subpaths?: boolean;
}

const LOCAL: Record<string, DevRoute> = import.meta.env.DEV
  ? {
      '/writing-dev': {
        Page: lazyNamed(
          () => import('./WritingDevHarness'),
          'WritingDevHarness'
        ),
      },
      '/writing-peer-dev': {
        Page: lazyNamed(
          () => import('./WritingPeerDevHarness'),
          'WritingPeerDevHarness'
        ),
      },
      '/writing-grader-dev': {
        Page: lazyNamed(
          () => import('./WritingGraderDevHarness'),
          'WritingGraderDevHarness'
        ),
      },
      '/notebook-editor-dev': {
        Page: lazyNamed(
          () => import('./NotebookEditorDevHarness'),
          'NotebookEditorDevHarness'
        ),
      },
      '/class-editor-dev': {
        Page: lazyNamed(
          () => import('./ClassEditorPageDevHarness'),
          'ClassEditorPageDevHarness'
        ),
      },
      '/support-accommodations-dev': {
        Page: lazyNamed(
          () => import('./SupportAccommodationsDevHarness'),
          'SupportAccommodationsDevHarness'
        ),
      },
      '/library-page-dev': {
        Page: lazyNamed(
          () => import('./LibraryPageDevHarness'),
          'LibraryPageDevHarness'
        ),
      },
      '/library-dev': {
        Page: lazyNamed(
          () => import('./LibraryDevHarness'),
          'LibraryDevHarness'
        ),
      },
      '/playground-unpack-dev': {
        Page: lazyNamed(
          () => import('./PlaygroundUnpackDevHarness'),
          'PlaygroundUnpackDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/analysis-dev': {
        Page: lazyNamed(
          () => import('./AnalysisDevHarness'),
          'AnalysisDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/district-admin-dev': {
        Page: lazyNamed(
          () => import('./DistrictAdminDevHarness'),
          'DistrictAdminDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/caseload-dev': {
        Page: lazyNamed(
          () => import('./CaseloadDevHarness'),
          'CaseloadDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/gradebook-dev': {
        Page: lazyNamed(
          () => import('./GradebookDevHarness'),
          'GradebookDevHarness'
        ),
        needsAuthBypass: true,
        within: 'auth',
      },
      '/teams-redesign-dev': {
        Page: lazyNamed(
          () => import('../plc/redesignMockup/TeamsRedesignDevHarness'),
          'TeamsRedesignDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/teams-shell-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/dev/TeamsShellDevHarness'),
          'TeamsShellDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/teams-notes-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/notes/TeamsNotesDevHarness'),
          'TeamsNotesDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/teams-mentoring-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/mentoring/dev/TeamsMentoringDevHarness'),
          'TeamsMentoringDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/teams-plc-data-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/data/dev/TeamsPlcDataDevHarness'),
          'TeamsPlcDataDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/teams-b4-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/building/TeamsB4DevHarness'),
          'TeamsB4DevHarness'
        ),
        needsAuthBypass: true,
      },
      '/team-email-suggest-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/dev/MemberSuggestDevHarness'),
          'MemberSuggestDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/teams-admin-defaults-dev': {
        Page: lazyNamed(
          () => import('../plc/teams/admin/TeamsAdminDefaultsDevHarness'),
          'TeamsAdminDefaultsDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/sparty-dev': {
        Page: lazyNamed(() => import('./SpartyDevGallery'), 'SpartyDevGallery'),
      },
      '/district-folders-dev': {
        Page: lazyNamed(
          () => import('./DistrictFoldersDevHarness'),
          'DistrictFoldersDevHarness'
        ),
        needsAuthBypass: true,
        within: 'dialogs',
      },
      '/family-link-dev': {
        Page: lazyNamed(
          () => import('./FamilyLinkDevHarness'),
          'FamilyLinkDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/support-staff-admin-dev': {
        Page: lazyNamed(
          () => import('./SupportStaffAdminDevHarness'),
          'SupportStaffAdminDevHarness'
        ),
        needsAuthBypass: true,
        within: 'dialogs',
      },
      '/support-staff-dev': {
        Page: lazyNamed(
          () => import('./SupportStaffDevHarness'),
          'SupportStaffDevHarness'
        ),
        needsAuthBypass: true,
        within: 'dialogs',
      },
      '/class-student-page-dev': {
        Page: lazyNamed(
          () => import('./ClassStudentPageDevHarness'),
          'ClassStudentPageDevHarness'
        ),
        needsAuthBypass: true,
        within: 'dialogs',
      },
      '/student-screens-dev': {
        Page: lazyNamed(
          () => import('./StudentScreensDevHarness'),
          'StudentScreensDevHarness'
        ),
      },
      '/session-views-dev': {
        Page: lazyNamed(
          () => import('./SessionViewsDevHarness'),
          'SessionViewsDevHarness'
        ),
      },
      '/import-conversion-dev': {
        Page: lazyNamed(
          () => import('./ImportConversionDevHarness'),
          'ImportConversionDevHarness'
        ),
        within: 'dialogs',
      },
      '/shared-board-item-dev': {
        Page: lazyNamed(
          () => import('./SharedBoardItemDevHarness'),
          'SharedBoardItemDevHarness'
        ),
      },
      '/activity-wall-timeline-dev': {
        Page: lazyNamed(
          () => import('./ActivityWallTimelineDevHarness'),
          'ActivityWallTimelineDevHarness'
        ),
      },
      '/whiteboard-replay-dev': {
        Page: lazyNamed(
          () => import('./WhiteboardReplayDevHarness'),
          'WhiteboardReplayDevHarness'
        ),
      },
      '/prompt-formatting-dev': {
        Page: lazyNamed(
          () => import('./PromptFormattingDevHarness'),
          'PromptFormattingDevHarness'
        ),
      },
      '/student-windows-dev': {
        Page: lazyNamed(
          () => import('./StudentWindowsDevHarness'),
          'StudentWindowsDevHarness'
        ),
      },
      '/student-keyboards-dev': {
        Page: lazyNamed(
          () => import('./StudentKeyboardsDevHarness'),
          'StudentKeyboardsDevHarness'
        ),
      },
      '/whiteboard-dev': {
        Page: lazyNamed(
          () => import('./WhiteboardDevHarness'),
          'WhiteboardDevHarness'
        ),
      },
      '/whiteboard-capture-dev': {
        Page: lazyNamed(
          () => import('./WhiteboardCaptureDevView'),
          'WhiteboardCaptureDevView'
        ),
      },
      '/media-review-dev': {
        Page: lazyNamed(
          () => import('./MediaReviewDevHarness'),
          'MediaReviewDevHarness'
        ),
      },
      '/notebook-views-dev': {
        Page: lazyNamed(
          () => import('./NotebookViewsDevHarness'),
          'NotebookViewsDevHarness'
        ),
      },
      '/live-tour-views-dev': {
        Page: lazyNamed(
          () => import('./LiveTourViewsDevHarness'),
          'LiveTourViewsDevHarness'
        ),
      },
      '/live-tour-freshservice-dev': {
        Page: lazyNamed(
          () => import('./LiveTourFreshserviceDevHarness'),
          'LiveTourFreshserviceDevHarness'
        ),
      },
      '/tour-steps-dev': {
        Page: lazyNamed(
          () => import('./TourStepsDevHarness'),
          'TourStepsDevHarness'
        ),
      },
      '/shared-pieces-dev': {
        Page: lazyNamed(
          () => import('./SharedPiecesDevHarness'),
          'SharedPiecesDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/section-labels-dev': {
        Page: lazyNamed(
          () => import('./SectionLabelDevHarness'),
          'SectionLabelDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/playground-widgets-dev': {
        Page: lazyNamed(
          () => import('./PlaygroundWidgetsDevHarness'),
          'PlaygroundWidgetsDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/web-tours-dev': {
        Page: lazyNamed(
          () => import('./WebToursDevHarness'),
          'WebToursDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/web-tour-editor-dev': {
        Page: lazyNamed(
          () => import('./WebTourEditorDevHarness'),
          'WebTourEditorDevHarness'
        ),
        needsAuthBypass: true,
      },
      '/quiz-import-versions-dev': {
        Page: lazyNamed(
          () => import('./QuizVersionImportDevHarness'),
          'QuizVersionImportDevHarness'
        ),
        needsAuthBypass: true,
        within: 'dialogs',
      },
      '/checkbox-switch-sites-dev': {
        Page: lazyNamed(
          () => import('./CheckboxSwitchSitesDevHarness'),
          'CheckboxSwitchSitesDevHarness'
        ),
      },
      '/assign-stepper-dev': {
        Page: lazyNamed(
          () => import('./AssignStepperDevHarness'),
          'AssignStepperDevHarness'
        ),
      },
      '/paper-test-dev': {
        Page: lazyNamed(
          () => import('./PaperTestDevHarness'),
          'PaperTestDevHarness'
        ),
      },
      '/paper-markup-dev': {
        Page: lazyNamed(
          () => import('./PaperMarkupDevHarness'),
          'PaperMarkupDevHarness'
        ),
      },
      '/paper-scan-grader-dev': {
        Page: lazyNamed(
          () => import('./PaperScanGraderDevHarness'),
          'PaperScanGraderDevHarness'
        ),
      },
      '/scan-sheet-print-dev': {
        Page: lazyNamed(
          () => import('./ScanSheetPrintDevHarness'),
          'ScanSheetPrintDevHarness'
        ),
      },
      '/learning-module-dev': {
        Page: lazyNamed(
          () => import('./LearningModuleDevHarness'),
          'LearningModuleDevHarness'
        ),
      },
      '/speak-player-dev': {
        Page: lazyNamed(
          () => import('./SpeakPlayerDevHarness'),
          'SpeakPlayerDevHarness'
        ),
      },
      '/flashcards-test-nav-dev': {
        Page: lazyNamed(
          () => import('./FlashcardsTestNavDevHarness'),
          'FlashcardsTestNavDevHarness'
        ),
      },
      '/gl-views-dev': {
        Page: lazyNamed(
          () => import('./GlViewsDevHarness'),
          'GlViewsDevHarness'
        ),
      },
    }
  : {};

const DEV_SITE: Record<string, DevRoute> =
  import.meta.env.DEV ||
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'spartboard-dev'
    ? {
        '/pronunciation-dev': {
          Page: lazyNamed(
            () => import('./PronunciationDevHarness'),
            'PronunciationDevHarness'
          ),
        },
        '/web-tour-fixture-dev': {
          Page: lazyNamed(
            () => import('./WebTourFixtureSite'),
            'WebTourFixtureSite'
          ),
          subpaths: true,
        },
        '/web-tour-playback-dev': {
          Page: lazyNamed(
            () => import('./WebTourPlaybackDevHarness'),
            'WebTourPlaybackDevHarness'
          ),
        },
      }
    : {};

const BYPASS_BUILD: Record<string, DevRoute> =
  import.meta.env.DEV || import.meta.env.VITE_AUTH_BYPASS === 'true'
    ? {
        '/library-managers-dev': {
          Page: lazyNamed(
            () => import('./LibraryManagersDevHarness'),
            'LibraryManagersDevHarness'
          ),
          needsAuthBypass: true,
        },
        '/sidebar-lists-dev': {
          Page: lazyNamed(
            () => import('./SidebarListsDevHarness'),
            'SidebarListsDevHarness'
          ),
          needsAuthBypass: true,
        },
        '/boards-folders-dev': {
          Page: lazyNamed(
            () => import('./BoardsFoldersDevHarness'),
            'BoardsFoldersDevHarness'
          ),
          needsAuthBypass: true,
        },
        '/widget-grader-dev': {
          Page: lazyNamed(
            () => import('./widgetGrader/WidgetGraderHarness'),
            'WidgetGraderHarness'
          ),
          needsAuthBypass: true,
        },
        '/student-landing-dev': {
          Page: lazyNamed(
            () => import('./StudentLandingDevHarness'),
            'StudentLandingDevHarness'
          ),
          needsAuthBypass: true,
          within: 'dialogs',
        },
        '/playground-editor-dev': {
          Page: lazyNamed(
            () => import('./PlaygroundEditorDevHarness'),
            'PlaygroundEditorDevHarness'
          ),
          needsAuthBypass: true,
        },
        '/flashcards-speak-dev': {
          Page: lazyNamed(
            () => import('./FlashcardsSpeakFlowDevHarness'),
            'FlashcardsSpeakFlowDevHarness'
          ),
          needsAuthBypass: !import.meta.env.DEV,
        },
      }
    : {};

export const DEV_ROUTES = { ...LOCAL, ...DEV_SITE, ...BYPASS_BUILD };

export const devRouteFor = (pathname: string): DevRoute | null => {
  const [path, route] =
    Object.entries(DEV_ROUTES).find(
      ([path, { subpaths }]) =>
        pathname === path || (subpaths && pathname.startsWith(`${path}/`))
    ) ?? [];
  if (!path || !route || (route.needsAuthBypass && !isAuthBypass)) return null;
  return route;
};
