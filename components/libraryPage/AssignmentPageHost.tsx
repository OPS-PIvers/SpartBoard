import React, { Suspense, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { FullPageDialog } from '@/components/common/FullPageDialog';

const KIND_WIDGET: Record<AssignmentKind, WidgetType> = {
  quiz: 'quiz',
  'video-activity': 'video-activity',
  'guided-learning': 'guided-learning',
  'mini-app': 'miniApp',
  flashcards: 'flashcards',
  writing: 'writing',
  'activity-wall': 'activity-wall',
};

const PageLoading: React.FC = () => (
  <div className="absolute inset-0 z-10 flex bg-white">
    <PageSkeleton layout="list" />
  </div>
);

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
              <Suspense fallback={<PageLoading />}>
                <Widget widget={{ ...localWidget, w: width, h: height }} />
              </Suspense>
            </LazyChunkErrorBoundary>
            {!shown && <PageLoading />}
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
  fixture?: React.ReactNode;
}> = ({ row, quizPlcActions, onBack, fixture }) => {
  const [state, setState] = useState<'opening' | 'shown' | 'roster'>('opening');
  const intent = useMemo(
    (): AssignmentPageIntent => ({
      assignmentId: row.id,
      results: row.status === 'inactive',
      onShown: () => setState((s) => (s === 'opening' ? 'shown' : s)),
      onLeft: onBack,
      onMissing: () => setState('roster'),
    }),
    [row.id, row.status, onBack]
  );
  const ownHeader = !fixture && state !== 'shown';
  return (
    <FullPageDialog
      className="fixed inset-0 z-modal flex flex-col bg-white"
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
    </FullPageDialog>
  );
};
