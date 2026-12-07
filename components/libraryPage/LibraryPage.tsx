// The sidebar Library page (docs/plans/LIBRARY_PAGE.md); every item opened here opens as a page.
import React, { Suspense, lazy, useCallback, useState } from 'react';
import {
  AppWindow,
  ArrowLeft,
  ClipboardCheck,
  ClipboardList,
  FolderKanban,
  Library,
  ListChecks,
  Loader2,
  NotebookPen,
  PlayCircle,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { RubricsSection } from './RubricsSection';
import { AssignedSection } from './AssignedSection';
import type { UnifiedAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';
import { WritingSection } from './WritingSection';
import { ProjectsSection } from './ProjectsSection';
import type { WritingLibrarySources } from '@/components/widgets/Writing/components/WritingManager';
import type { ProjectsLibrarySources } from '@/components/widgets/Projects/components/ProjectsManager';
import { VideoActivitiesSection } from './VideoActivitiesSection';
import { MiniAppsSection, type MiniAppsFixture } from './MiniAppsSection';
import type { QuizLibraryTab } from './QuizzesSection';

const QuizzesSection = lazy(() =>
  import('./QuizzesSection').then((m) => ({ default: m.QuizzesSection }))
);

export type LibrarySection =
  | 'rubrics'
  | 'assigned'
  | 'quizzes'
  | 'banks'
  | 'video-activities'
  | 'mini-apps'
  | 'writing'
  | 'projects';

const SECTIONS: { id: LibrarySection; label: string; icon: typeof Library }[] =
  [
    { id: 'rubrics', label: 'Rubrics', icon: ClipboardCheck },
    { id: 'assigned', label: 'Assigned', icon: ListChecks },
    { id: 'quizzes', label: 'Quizzes', icon: ClipboardList },
    { id: 'banks', label: 'Question banks', icon: Library },
    { id: 'video-activities', label: 'Video Activities', icon: PlayCircle },
    { id: 'mini-apps', label: 'Mini Apps', icon: AppWindow },
    { id: 'writing', label: 'Writing', icon: NotebookPen },
    { id: 'projects', label: 'Projects', icon: FolderKanban },
  ];

/** `/library?section=assigned` opens that section. */
const sectionFromUrl = (): LibrarySection => {
  const asked = new URLSearchParams(window.location.search).get('section');
  return SECTIONS.find((s) => s.id === asked)?.id ?? 'rubrics';
};

const QUIZ_TAB: Partial<Record<LibrarySection, QuizLibraryTab>> = {
  quizzes: 'library',
  banks: 'banks',
};

const sectionLoading = (
  <div className="grid flex-1 place-items-center">
    <Loader2
      className="h-8 w-8 animate-spin text-brand-blue-primary"
      aria-label="Loading"
    />
  </div>
);

export const LibraryPage: React.FC<{
  onClose: () => void;
  /** Fixture rubrics for the dev page. */
  rubricsSource?: UseRubricsResult;
  /** Fixture video activities for the dev page. */
  videoActivitiesSource?: UseVideoActivityResult;
  /** Fixture mini apps for the dev page. */
  miniAppsSource?: MiniAppsFixture;
  /** Fixture Quiz library for the dev page, in place of the live one. */
  renderQuizzes?: (
    tab: QuizLibraryTab,
    onTabChange: (tab: QuizLibraryTab) => void
  ) => React.ReactNode;
  /** Fixture Writing library for the dev page. */
  writingSources?: WritingLibrarySources;
  /** Fixture Projects library for the dev page. */
  projectsSources?: ProjectsLibrarySources;
  /** The section it opens on; the dev page uses it. */
  initialSection?: LibrarySection;
  /** Fixture assignment pages for the dev page. */
  assignmentPageFixture?: (row: UnifiedAssignmentRow) => React.ReactNode;
}> = ({
  onClose,
  rubricsSource,
  videoActivitiesSource,
  miniAppsSource,
  renderQuizzes,
  writingSources,
  projectsSources,
  initialSection,
  assignmentPageFixture,
}) => {
  const [section, setSection] = useState<LibrarySection>(
    () => initialSection ?? sectionFromUrl()
  );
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
        <nav
          aria-label="Library sections"
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-2 md:w-56 md:flex-col md:gap-0.5 md:overflow-y-auto md:border-b-0 md:border-r md:pb-6 md:pt-3"
        >
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const selected = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                aria-current={selected ? 'page' : undefined}
                {...tourFieldAttr('library-page.nav', 'library-page', id)}
                className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-semibold ${
                  selected
                    ? 'bg-brand-blue-primary text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                {label}
              </button>
            );
          })}
        </nav>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {section === 'rubrics' && <RubricsSection source={rubricsSource} />}
          {section === 'assigned' && (
            <AssignedSection pageFixture={assignmentPageFixture} />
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
          {section === 'mini-apps' && (
            <MiniAppsSection source={miniAppsSource} />
          )}
          {section === 'writing' && <WritingSection sources={writingSources} />}
          {section === 'projects' && (
            <ProjectsSection sources={projectsSources} />
          )}
        </main>
      </div>
    </div>
  );
};
