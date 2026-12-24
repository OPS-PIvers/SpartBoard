import React, { use } from 'react';
import {
  AssignmentPageIntentContext,
  useAssignmentPageIntent,
} from '@/components/libraryPage/assignmentPageIntent';
import type { WidgetData, WritingConfig } from '@/types';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useWritingAssignmentSessions } from '@/hooks/useWritingAssignmentSessions';
import { WritingManager } from './components/WritingManager';
import { WritingMonitor } from './components/monitor/WritingMonitor';
import { WritingResults } from './components/results/WritingResults';
import { useResultsClass } from '@/components/common/library/assigned/resultsClass';
import { AssignmentPageViews } from '@/components/common/library/assigned/AssignmentPageViews';

const usePageViews = (
  widget: WidgetData,
  sessionId: string,
  current: 'students' | 'results'
): React.ReactNode => {
  const { canAccessFeature } = useAuth();
  const { updateWidget } = useDashboard();
  if (!canAccessFeature('assignment-page')) return undefined;
  const {
    monitorSessionId: _m,
    resultsSessionId: _r,
    ...rest
  } = widget.config as WritingConfig;
  return (
    <AssignmentPageViews
      view={current}
      onView={(next) => {
        if (next === current) return;
        updateWidget(widget.id, {
          config:
            next === 'students'
              ? { ...rest, view: 'monitor', monitorSessionId: sessionId }
              : { ...rest, view: 'results', resultsSessionId: sessionId },
        });
      }}
      tourWidgetType="writing"
    />
  );
};

const WritingMonitorView: React.FC<{
  widget: WidgetData;
  sessionId: string;
  initialClass: string | null;
}> = ({ widget, sessionId, initialClass }) => {
  const { user } = useAuth();
  const { updateWidget } = useDashboard();
  const { records } = useWritingAssignmentSessions(user?.uid);
  const { monitorSessionId: _closed, ...config } =
    widget.config as WritingConfig;
  const pageViews = usePageViews(widget, sessionId, 'students');
  return (
    <WritingMonitor
      sessionId={sessionId}
      record={records.find((r) => r.id === sessionId)}
      showWordCounts={config.monitorShowWordCounts ?? false}
      onShowWordCounts={(on) =>
        updateWidget(widget.id, {
          config: { ...widget.config, monitorShowWordCounts: on },
        })
      }
      onBack={() =>
        updateWidget(widget.id, {
          config: { ...config, view: 'manager' },
        })
      }
      pageViews={pageViews}
      initialClass={initialClass}
    />
  );
};

const WritingResultsFace: React.FC<{
  widget: WidgetData;
  sessionId: string;
  initialClass: string | null;
  onClassChange: (classKey: string | null) => void;
}> = ({ widget, sessionId, initialClass, onClassChange }) => {
  const { updateWidget } = useDashboard();
  const config = widget.config as WritingConfig;
  const pageViews = usePageViews(widget, sessionId, 'results');
  return (
    <WritingResults
      pageViews={pageViews}
      sessionId={sessionId}
      initialClass={initialClass}
      onClassChange={onClassChange}
      onBack={() => {
        const { resultsSessionId: _closed, ...rest } = config;
        updateWidget(widget.id, { config: { ...rest, view: 'manager' } });
      }}
    />
  );
};

export const WritingWidget: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const config = widget.config as WritingConfig;
  const monitorId =
    config.view === 'monitor' ? config.monitorSessionId : undefined;
  const resultsId =
    config.view === 'results' ? config.resultsSessionId : undefined;
  const { user } = useAuth();
  const { updateWidget } = useDashboard();
  const { classOf, setClass } = useResultsClass();
  const fromLibraryPage = use(AssignmentPageIntentContext) != null;
  const sessions = useWritingAssignmentSessions(
    fromLibraryPage ? user?.uid : undefined
  );
  useAssignmentPageIntent({
    assignments: sessions.records,
    loading: sessions.loading,
    open: (r, results) =>
      updateWidget(widget.id, {
        config: results
          ? { ...config, view: 'results', resultsSessionId: r.id }
          : { ...config, view: 'monitor', monitorSessionId: r.id },
      }),
    onPage: !!monitorId || !!resultsId,
  });
  return (
    <WidgetLayout
      padding="p-0"
      contentClassName="flex-1 min-h-0"
      content={
        monitorId ? (
          <WritingMonitorView
            key={monitorId}
            widget={widget}
            sessionId={monitorId}
            initialClass={classOf(monitorId)}
          />
        ) : resultsId ? (
          <WritingResultsFace
            widget={widget}
            sessionId={resultsId}
            initialClass={classOf(resultsId)}
            onClassChange={(classKey) => setClass(resultsId, classKey)}
          />
        ) : (
          <WritingManager widget={widget} onResultsClass={setClass} />
        )
      }
    />
  );
};
