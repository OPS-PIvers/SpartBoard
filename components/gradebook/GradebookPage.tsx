import { SegmentedControl } from '@/components/common/SegmentedControl';
import React from 'react';
import { ArrowLeft, ClipboardList } from 'lucide-react';
import { spaNavigate } from '@/utils/plcPath';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  buildGradebookPath,
  type ParsedGradebookPath,
} from '@/utils/gradebookPath';
import { useGradebookMarkWrites } from '@/hooks/gradebook/useGradebookMarkWrites';
import { useLastUndo } from '@/hooks/gradebook/gradebookUndoStore';
import { useGradebook } from './GradebookContext';
import { GradebookSubBar } from './GradebookSubBar';
import { GradebookGrid } from './GradebookGrid';
import { GradebookAnalysis } from './analysis/GradebookAnalysis';
import { GradebookAnalyzeModal } from './analysis/GradebookAnalyzeModal';
import { GradebookStudentView } from './student/GradebookStudentView';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { PageFrame } from '@/components/common/PageFrame';
import { usePageFrame } from '@/hooks/usePageFrame';
import { FullPageDialog } from '@/components/common/FullPageDialog';

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

type GradebookTab = 'grid' | 'analysis';

const GradebookTabs: React.FC<{
  tab: GradebookTab;
  rosterId: string;
  tone?: 'light' | 'onDark';
}> = ({ tab, rosterId, tone = 'light' }) => (
  <SegmentedControl
    tone={tone}
    ariaLabel="Gradebook views"
    anchor={tourAttr('gradebook.tabs')}
    value={tab}
    onChange={(id) => spaNavigate(buildGradebookPath(rosterId, id))}
    options={(
      [
        ['grid', 'Grades'],
        ['analysis', 'Analysis'],
      ] as const
    ).map(([id, label]) => ({
      value: id,
      label,
      anchor: tourFieldAttr('gradebook.tab', 'gradebook', id),
    }))}
  />
);

export const GradebookShell: React.FC<{
  tab: GradebookTab;
  rosterId: string | null;
  onClose: () => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  children: React.ReactNode;
}> = ({ tab, rosterId, onClose, onKeyDown, children }) => {
  const framed = usePageFrame();
  if (framed)
    return (
      <PageFrame
        title="Gradebook"
        icon={ClipboardList}
        onBack={onClose}
        backAnchor={tourAttr('gradebook.close')}
        backLabel="Back to board"
        onKeyDown={onKeyDown}
        fill
      >
        {children}
      </PageFrame>
    );
  return (
    <FullPageDialog
      className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
      aria-labelledby="gradebook-title"
      onKeyDown={onKeyDown}
    >
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
        <button
          type="button"
          onClick={onClose}
          {...tourAttr('gradebook.close')}
          className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
          aria-label="Back to board"
          title="Back to board"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <ClipboardList
          className="hidden h-5 w-5 text-white/70 md:block"
          aria-hidden
        />
        <h1
          id="gradebook-title"
          className="mr-2 hidden text-base font-bold sm:block md:text-lg"
        >
          Gradebook
        </h1>
        {rosterId && (
          <GradebookTabs tab={tab} rosterId={rosterId} tone="onDark" />
        )}
        <span className="flex-1" />
      </header>
      {children}
    </FullPageDialog>
  );
};

export const GradebookEmpty: React.FC<{ title: string; body?: string }> = ({
  title,
  body,
}) => (
  <div className="m-auto max-w-sm p-8 text-center">
    <p className="text-base font-bold text-slate-800">{title}</p>
    {body && <p className="mt-1 text-sm text-slate-500">{body}</p>}
  </div>
);

export const GradebookPage: React.FC<{
  parsed: ParsedGradebookPath;
  onClose: () => void;
  classFailed?: boolean;
}> = ({ parsed, onClose, classFailed = false }) => {
  const gb = useGradebook();
  const framed = usePageFrame();
  const scrollArea = `min-h-0 flex-1 overflow-y-auto px-4 ${framed ? 'pb-24 md:px-8' : 'pb-10 pt-4 md:px-6 md:pt-6'}`;
  const popoverWrites = useGradebookMarkWrites(gb.rosterId, gb.settings.flags);
  const popoverUndo = useLastUndo(popoverWrites.undoScope);
  const tab = parsed.view === 'analysis' ? 'analysis' : 'grid';
  const onGrid = parsed.view === 'grid' || parsed.view === 'assignment';

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || isTyping(e.target) || e.altKey) return;
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'z' &&
      !e.shiftKey
    ) {
      if (popoverUndo && popoverUndo.at > gb.marks.lastUndoAt) {
        e.preventDefault();
        popoverWrites
          .undoBatch(popoverUndo.batchId)
          .then((label) => label && gb.toast('Undone'))
          .catch(() => gb.toast('Could not undo that change'));
        return;
      }
      if (!gb.marks.canUndo) return;
      e.preventDefault();
      void gb.marks.undo();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      gb.setPrivacy(!gb.privacy);
    }
  };

  let body: React.ReactNode;
  if (gb.status === 'loading') {
    body = <PageSkeleton toolbar={!framed} />;
  } else if (gb.status === 'error') {
    body = (
      <GradebookEmpty
        title={
          classFailed ? 'Could not load this class' : 'Could not load grades'
        }
        body="Reload the page to try again."
      />
    );
  } else if (parsed.view === 'analysis') {
    body = (
      <div className={scrollArea}>
        <GradebookAnalysis />
      </div>
    );
  } else if (parsed.view === 'student' && parsed.studentUid) {
    body = (
      <div className={scrollArea}>
        <GradebookStudentView studentUid={parsed.studentUid} />
      </div>
    );
  } else if (gb.columns.length === 0) {
    body = (
      <GradebookEmpty
        title="No assignments in this view"
        body="Change the grading period or filters."
      />
    );
  } else {
    body = (
      <div
        className={`flex min-h-0 flex-1 flex-col ${framed ? 'px-4 pb-4 md:px-8 md:pb-6' : 'p-4 md:p-6'}`}
      >
        <GradebookGrid />
      </div>
    );
  }

  return (
    <GradebookShell
      tab={tab}
      rosterId={gb.rosterId}
      onClose={onClose}
      onKeyDown={onKeyDown}
    >
      <GradebookSubBar
        onGrid={onGrid && gb.status === 'ready'}
        tabs={
          framed && gb.rosterId ? (
            <GradebookTabs tab={tab} rosterId={gb.rosterId} />
          ) : null
        }
      />
      {body}
      {parsed.view === 'assignment' && parsed.sessionId && (
        <GradebookAnalyzeModal
          sessionId={parsed.sessionId}
          onClose={() => spaNavigate(buildGradebookPath(gb.rosterId))}
        />
      )}
    </GradebookShell>
  );
};
