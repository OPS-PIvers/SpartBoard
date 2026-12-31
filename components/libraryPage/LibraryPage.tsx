import React, {
  Suspense,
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
import { PageFrame } from '@/components/common/PageFrame';
import { usePageFrame } from '@/hooks/usePageFrame';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { FullPageDialog } from '@/components/common/FullPageDialog';
import { lazyNamed } from '@/utils/lazyNamed';

const QuizzesSection = lazyNamed(
  () => import('./QuizzesSection'),
  'QuizzesSection'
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

const SECTIONS: SectionEntry[] = [
  { id: 'assigned', label: 'Assignments', icon: ListChecks },
  ...[...LIBRARY_TYPES].sort((a, b) => a.label.localeCompare(b.label)),
];

const QUIZ_TAB: Partial<Record<LibrarySection, QuizLibraryTab>> = {
  quizzes: 'library',
  banks: 'banks',
};

const sectionLoading = <PageSkeleton layout="list" />;

const sectionFromUrl = (
  sections: readonly { id: LibrarySection }[]
): LibrarySection => {
  const asked = new URLSearchParams(window.location.search).get('section');
  return sections.find((s) => s.id === asked)?.id ?? 'rubrics';
};

const rememberSection = (id: LibrarySection): void => {
  const url = new URL(window.location.href);
  url.searchParams.set('section', id);
  window.history.replaceState(window.history.state, '', url);
};

export const LibraryPage: React.FC<{
  onClose: () => void;
  rubricsSource?: UseRubricsResult;
  videoActivitiesSource?: UseVideoActivityResult;
  miniAppsSource?: MiniAppsFixture;
  guidedLearningSource?: GuidedLearningSectionSource;
  renderQuizzes?: (
    tab: QuizLibraryTab,
    onTabChange: (tab: QuizLibraryTab) => void
  ) => React.ReactNode;
  activityWallsSource?: ActivityWallsSource;
  writingSources?: WritingLibrarySources;
  projectsSources?: ProjectsLibrarySources;
  flashcardsSource?: FlashcardsSectionSource;
  commentBankSource?: CommentBankApi;
  initialSection?: LibrarySection;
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
  const framed = usePageFrame();
  const sections = SECTIONS;
  const [section, showSection] = useState<LibrarySection>(
    () => initialSection ?? sectionFromUrl(sections)
  );
  const setSection = useCallback((id: LibrarySection) => {
    rememberSection(id);
    showSection(id);
  }, []);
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
  const openAssignment = useCallback(
    (assignmentId: string) => {
      setAssignmentToOpen(assignmentId);
      setSection('assigned');
    },
    [setSection]
  );
  const chrome = useMemo<LibraryPageChrome>(
    () => ({
      title: sectionLabel,
      framed,
      folderSlot,
      setRootHandler,
      openAssignment,
    }),
    [framed, sectionLabel, folderSlot, setRootHandler, openAssignment]
  );
  const selectSection = (id: LibrarySection) => {
    if (id === section) rootHandler.current?.();
    else setSection(id);
  };
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [section]);
  const quizTab = QUIZ_TAB[section];
  const showQuizTab = useCallback(
    (tab: QuizLibraryTab) => setSection(tab === 'banks' ? 'banks' : 'quizzes'),
    [setSection]
  );
  const rail = (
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
                className={`hidden empty:hidden md:mb-2 md:ml-4 md:block ${framed ? 'md:max-h-[max(11rem,calc(100dvh-36rem))] md:shrink-0 md:overflow-y-auto' : ''}`}
              />
            )}
          </React.Fragment>
        );
      })}
    </PageNavRail>
  );
  const content = (
    <>
      {section === 'rubrics' && <RubricsSection source={rubricsSource} />}
      {section === 'comment-bank' && (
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
      {section === 'mini-apps' && <MiniAppsSection source={miniAppsSource} />}
      {section === 'activity-walls' && (
        <ActivityWallsSection onLeave={onClose} source={activityWallsSource} />
      )}
      {section === 'writing' && <WritingSection sources={writingSources} />}
      {section === 'projects' && <ProjectsSection sources={projectsSources} />}
    </>
  );
  if (framed)
    return (
      <PageFrame
        title="Library"
        icon={Library}
        onBack={onClose}
        backAnchor={tourAttr('library-page.close')}
        backLabel="Back to board"
        rail={rail}
        fill
      >
        <PhoneFolderSheet setSlot={setPhoneFolderSlot} />
        <LibraryPageChromeContext.Provider value={chrome}>
          {content}
        </LibraryPageChromeContext.Provider>
      </PageFrame>
    );
  return (
    <FullPageDialog
      className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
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
        {rail}
        <PhoneFolderSheet setSlot={setPhoneFolderSlot} />
        <LibraryPageChromeContext.Provider value={chrome}>
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            {content}
          </main>
        </LibraryPageChromeContext.Provider>
      </div>
    </FullPageDialog>
  );
};
