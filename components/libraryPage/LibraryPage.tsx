// The sidebar Library page (docs/plans/LIBRARY_PAGE.md); every item opened here opens as a page.
import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  LibraryPageChromeContext,
  type LibraryPageChrome,
} from '@/components/common/library/LibraryPageChromeContext';
import {
  AppWindow,
  ArrowLeft,
  ClipboardCheck,
  ClipboardList,
  FolderKanban,
  Layers,
  Library,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  NotebookPen,
  PlayCircle,
  GraduationCap,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  PageNavButton,
  PageNavRail,
  PageNavSeparator,
} from '@/components/common/PageNavRail';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { useIsMobile } from '@/hooks/useIsMobile';
import { RubricsSection } from './RubricsSection';
import { CommentBankSection } from './CommentBankSection';
import type { CommentBankApi } from '@/hooks/useCommentBank';
import { useAuth } from '@/context/useAuth';
import { PhoneFolderSheet } from './PhoneFolderSheet';
import { AssignedSection } from './AssignedSection';
import type { UnifiedAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';
import {
  FlashcardsSection,
  type FlashcardsSectionSource,
} from './FlashcardsSection';
import { WritingSection } from './WritingSection';
import { ProjectsSection } from './ProjectsSection';
import type { WritingLibrarySources } from '@/components/widgets/Writing/components/WritingManager';
import type { ProjectsLibrarySources } from '@/components/widgets/Projects/components/ProjectsManager';
import { VideoActivitiesSection } from './VideoActivitiesSection';
import { MiniAppsSection, type MiniAppsFixture } from './MiniAppsSection';
import {
  GuidedLearningSection,
  type GuidedLearningSectionSource,
} from './GuidedLearningSection';
import type { QuizLibraryTab } from './QuizzesSection';
import {
  ActivityWallsSection,
  type ActivityWallsSource,
} from './ActivityWallsSection';
import { Spinner } from '@/components/common/Spinner';

const QuizzesSection = lazy(() =>
  import('./QuizzesSection').then((m) => ({ default: m.QuizzesSection }))
);

export type LibrarySection =
  | 'rubrics'
  | 'comment-bank'
  | 'assigned'
  | 'quizzes'
  | 'banks'
  | 'video-activities'
  | 'guided-learning'
  | 'flashcards'
  | 'mini-apps'
  | 'activity-walls'
  | 'writing'
  | 'projects';

type SectionEntry = { id: LibrarySection; label: string; icon: typeof Library };

const LIBRARY_TYPES: SectionEntry[] = [
  { id: 'rubrics', label: 'Rubrics', icon: ClipboardCheck },
  { id: 'comment-bank', label: 'Comment bank', icon: MessageSquare },
  { id: 'quizzes', label: 'Quizzes', icon: ClipboardList },
  { id: 'banks', label: 'Question banks', icon: Library },
  { id: 'video-activities', label: 'Video Activities', icon: PlayCircle },
  { id: 'guided-learning', label: 'Guided Learning', icon: GraduationCap },
  { id: 'flashcards', label: 'Flashcards', icon: Layers },
  { id: 'mini-apps', label: 'Mini Apps', icon: AppWindow },
  { id: 'activity-walls', label: 'Activity Walls', icon: MessagesSquare },
  { id: 'writing', label: 'Writing', icon: NotebookPen },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
];

/** Assignments sits apart, above the library types in alphabetical order. */
const SECTIONS: SectionEntry[] = [
  { id: 'assigned', label: 'Assignments', icon: ListChecks },
  ...[...LIBRARY_TYPES].sort((a, b) => a.label.localeCompare(b.label)),
];

const QUIZ_TAB: Partial<Record<LibrarySection, QuizLibraryTab>> = {
  quizzes: 'library',
  banks: 'banks',
};

const sectionLoading = (
  <div className="grid flex-1 place-items-center">
    <Spinner size="lg" tone="brand" label="Loading" />
  </div>
);

/** `/library?section=assigned` opens that section. */
const sectionFromUrl = (): LibrarySection => {
  const asked = new URLSearchParams(window.location.search).get('section');
  return SECTIONS.find((s) => s.id === asked)?.id ?? 'rubrics';
};

export const LibraryPage: React.FC<{
  onClose: () => void;
  /** Fixture rubrics for the dev page. */
  rubricsSource?: UseRubricsResult;
  /** Fixture video activities for the dev page. */
  videoActivitiesSource?: UseVideoActivityResult;
  /** Fixture mini apps for the dev page. */
  miniAppsSource?: MiniAppsFixture;
  /** Fixture Guided Learning sets for the dev page. */
  guidedLearningSource?: GuidedLearningSectionSource;
  /** Fixture Quiz library for the dev page, in place of the live one. */
  renderQuizzes?: (
    tab: QuizLibraryTab,
    onTabChange: (tab: QuizLibraryTab) => void
  ) => React.ReactNode;
  /** Fixture walls and folders for the dev page. */
  activityWallsSource?: ActivityWallsSource;
  /** Fixture Writing library for the dev page. */
  writingSources?: WritingLibrarySources;
  /** Fixture Projects library for the dev page. */
  projectsSources?: ProjectsLibrarySources;
  /** Fixture flashcard sets for the dev page. */
  flashcardsSource?: FlashcardsSectionSource;
  /** Fixture Comment bank for the dev page; also shows the section without the flag. */
  commentBankSource?: CommentBankApi;
  /** The section it opens on; the dev page uses it. */
  initialSection?: LibrarySection;
  /** Fixture assignment pages for the dev page. */
  assignmentPageFixture?: (row: UnifiedAssignmentRow) => React.ReactNode;
}> = ({
  onClose,
  rubricsSource,
  videoActivitiesSource,
  miniAppsSource,
  guidedLearningSource,
  renderQuizzes,
  activityWallsSource,
  writingSources,
  projectsSources,
  flashcardsSource,
  commentBankSource,
  initialSection,
  assignmentPageFixture,
}) => {
  const { canAccessFeature } = useAuth();
  const bankOn = !!commentBankSource || canAccessFeature('comment-bank');
  const sections = useMemo(
    () => SECTIONS.filter((s) => s.id !== 'comment-bank' || bankOn),
    [bankOn]
  );
  const [section, setSection] = useState<LibrarySection>(
    () => initialSection ?? sectionFromUrl()
  );
  const [navFolderSlot, setFolderSlot] = useState<HTMLElement | null>(null);
  const [phoneFolderSlot, setPhoneFolderSlot] = useState<HTMLElement | null>(
    null
  );
  const folderSlot = useIsMobile() ? phoneFolderSlot : navFolderSlot;
  const rootHandler = useRef<(() => void) | null>(null);
  const setRootHandler = useCallback((handler: (() => void) | null) => {
    rootHandler.current = handler;
  }, []);
  const sectionLabel =
    sections.find((entry) => entry.id === section)?.label ?? 'Library';
  const [assignmentToOpen, setAssignmentToOpen] = useState<string | null>(null);
  const openAssignment = useCallback((assignmentId: string) => {
    setAssignmentToOpen(assignmentId);
    setSection('assigned');
  }, []);
  const chrome = useMemo<LibraryPageChrome>(
    () => ({ title: sectionLabel, folderSlot, setRootHandler, openAssignment }),
    [sectionLabel, folderSlot, setRootHandler, openAssignment]
  );
  const selectSection = (id: LibrarySection) => {
    if (id === section) rootHandler.current?.();
    else setSection(id);
  };
  // Phones show the sections as one scrolling row: keep the open one in view.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [section]);
  const quizTab = QUIZ_TAB[section];
  const showQuizTab = useCallback(
    (tab: QuizLibraryTab) => setSection(tab === 'banks' ? 'banks' : 'quizzes'),
    []
  );
  return (
    <div
      className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-page-title"
    >
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
        <button
          type="button"
          onClick={onClose}
          {...tourAttr('library-page.close')}
          className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
          aria-label="Back to board"
          title="Back to board"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <Library
          className="hidden h-5 w-5 text-white/70 md:block"
          aria-hidden
        />
        <h1 id="library-page-title" className="text-base font-bold md:text-lg">
          Library
        </h1>
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <PageNavRail label="Library sections" navRef={navRef}>
          {sections.map(({ id, label, icon }) => {
            const selected = section === id;
            return (
              <React.Fragment key={id}>
                <PageNavButton
                  label={label}
                  icon={icon}
                  selected={selected}
                  onClick={() => selectSection(id)}
                  anchor={tourFieldAttr('library-page.nav', 'library-page', id)}
                />
                {id === 'assigned' && <PageNavSeparator />}
                {selected && (
                  <div
                    ref={setFolderSlot}
                    data-folder-slot
                    className="hidden empty:hidden md:mb-2 md:ml-4 md:block"
                  />
                )}
              </React.Fragment>
            );
          })}
        </PageNavRail>
        <PhoneFolderSheet setSlot={setPhoneFolderSlot} />
        <LibraryPageChromeContext.Provider value={chrome}>
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            {section === 'rubrics' && <RubricsSection source={rubricsSource} />}
            {section === 'comment-bank' && bankOn && (
              <CommentBankSection source={commentBankSource} />
            )}
            {section === 'assigned' && (
              <AssignedSection
                pageFixture={assignmentPageFixture}
                initialOpenId={assignmentToOpen}
                onInitialOpened={() => setAssignmentToOpen(null)}
              />
            )}
            {quizTab &&
              (renderQuizzes ? (
                renderQuizzes(quizTab, showQuizTab)
              ) : (
                <Suspense fallback={sectionLoading}>
                  <QuizzesSection tab={quizTab} onTabChange={showQuizTab} />
                </Suspense>
              ))}
            {section === 'video-activities' && (
              <VideoActivitiesSection source={videoActivitiesSource} />
            )}
            {section === 'flashcards' && (
              <FlashcardsSection source={flashcardsSource} />
            )}
            {section === 'guided-learning' && (
              <GuidedLearningSection
                source={guidedLearningSource}
                onCloseLibrary={onClose}
              />
            )}
            {section === 'mini-apps' && (
              <MiniAppsSection source={miniAppsSource} />
            )}
            {section === 'activity-walls' && (
              <ActivityWallsSection
                onLeave={onClose}
                source={activityWallsSource}
              />
            )}
            {section === 'writing' && (
              <WritingSection sources={writingSources} />
            )}
            {section === 'projects' && (
              <ProjectsSection sources={projectsSources} />
            )}
          </main>
        </LibraryPageChromeContext.Provider>
      </div>
    </div>
  );
};
