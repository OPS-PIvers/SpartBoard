// Library page > Assigned: one assignment's page, from its own widget (LIBRARY_PAGE.md L2).
import React, { Suspense, useMemo, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import type { AssignmentKind, WidgetData, WidgetType } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { WIDGET_COMPONENTS } from '@/components/widgets/WidgetRegistry';
import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';
import { LocalWidgetConfigScope } from '@/components/sharedBoard/LocalWidgetConfigScope';
import { useWindowSize } from '@/hooks/useWindowSize';
import { AssignmentDetailPane } from '@/components/assignmentsHub/AssignmentDetailPane';
import type {
  QuizPlcActions,
  UnifiedAssignmentRow,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import {
  AssignmentPageIntentContext,
  type AssignmentPageIntent,
} from './assignmentPageIntent';

/** The widget each assignment kind lives in. */
const KIND_WIDGET: Record<AssignmentKind, WidgetType> = {
  quiz: 'quiz',
  'video-activity': 'video-activity',
  'guided-learning': 'guided-learning',
  'mini-app': 'miniApp',
  flashcards: 'flashcards',
  writing: 'writing',
  'activity-wall': 'activity-wall',
};

const Spinner: React.FC = () => (
  <div className="absolute inset-0 z-10 flex items-center justify-center bg-white">
    <Loader2
      className="h-7 w-7 animate-spin text-brand-blue-primary"
      aria-label="Loading"
    />
  </div>
);

/** The kind's widget, on config kept here, opened on this assignment's page. */
const WidgetPage: React.FC<{
  row: UnifiedAssignmentRow;
  intent: AssignmentPageIntent;
  shown: boolean;
}> = ({ row, intent, shown }) => {
  const type = KIND_WIDGET[row.kind];
  const { width, height } = useWindowSize();
  const [base] = useState((): WidgetData => ({
    id: `library-page-${row.kind}-${row.id}`,
    type,
    x: 0,
    y: 0,
    w: 1024,
    h: 768,
    z: 1,
    flipped: false,
    minimized: false,
    maximized: true,
    config: WIDGET_DEFAULTS[type]?.config ?? {},
  }));
  const Widget = WIDGET_COMPONENTS[type];
  if (!Widget) return null;
  return (
    <LocalWidgetConfigScope widget={base}>
      {(localWidget) => (
        <AssignmentPageIntentContext.Provider value={intent}>
          <div
            className="relative h-full w-full"
            style={{ containerType: 'size' }}
          >
            <LazyChunkErrorBoundary>
              <Suspense fallback={<Spinner />}>
                <Widget widget={{ ...localWidget, w: width, h: height }} />
              </Suspense>
            </LazyChunkErrorBoundary>
            {!shown && <Spinner />}
          </div>
        </AssignmentPageIntentContext.Provider>
      )}
    </LocalWidgetConfigScope>
  );
};

export const AssignmentPageHost: React.FC<{
  row: UnifiedAssignmentRow;
  quizPlcActions: QuizPlcActions;
  onBack: () => void;
  /** Dev page only: fixture content in place of the widget. */
  fixture?: React.ReactNode;
}> = ({ row, quizPlcActions, onBack, fixture }) => {
  const [state, setState] = useState<'opening' | 'shown' | 'roster'>('opening');
  const intent = useMemo(
    (): AssignmentPageIntent => ({
      assignmentId: row.id,
      results: row.status === 'inactive',
      onShown: () => setState((s) => (s === 'opening' ? 'shown' : s)),
      onLeft: onBack,
      // A kind with no page of its own here shows the class roster.
      onMissing: () => setState('roster'),
    }),
    [row.id, row.status, onBack]
  );
  // The widget's own page header has the back arrow and title, so this one steps aside.
  const ownHeader = !fixture && state !== 'shown';
  return (
    <div
      className="fixed inset-0 z-modal flex flex-col bg-white"
      role="dialog"
      aria-modal="true"
      aria-label={row.title}
    >
      {ownHeader && (
        <header className="flex shrink-0 items-center gap-3 bg-brand-blue-primary px-4 py-3 text-white md:px-6">
          <button
            type="button"
            onClick={onBack}
            {...tourAttr('library-page.assignment-back')}
            className="relative touch-target-expand -ml-1.5 shrink-0 rounded-lg p-1.5 hover:bg-white/20"
            aria-label="Back to Assignments"
            title="Back to Assignments"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h2 className="min-w-0 truncate text-base font-bold md:text-lg">
            {row.title}
          </h2>
        </header>
      )}
      <div className="relative flex min-h-0 flex-1">
        {fixture ??
          (state === 'roster' ? (
            <AssignmentDetailPane row={row} quizPlcActions={quizPlcActions} />
          ) : (
            <WidgetPage
              key={row.id}
              row={row}
              intent={intent}
              shown={state === 'shown'}
            />
          ))}
      </div>
    </div>
  );
};
