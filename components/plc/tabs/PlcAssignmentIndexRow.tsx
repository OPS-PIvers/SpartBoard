import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  ClipboardList,
  Copy,
  ExternalLink,
  LineChart,
} from 'lucide-react';
import { PlcAssignmentIndexEntry, QuizAssignmentStatus } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import {
  ROW_OPEN_INNER_CONTROLS,
  ROW_OPEN_STRETCH,
} from '@/components/common/rowOpen';
import { StatusBadge } from '@/components/common/StatusBadge';
import { formatMonthDayYear } from '@/utils/formatDates';

interface PlcAssignmentIndexRowProps {
  entry: PlcAssignmentIndexEntry;
  showStatusPill?: boolean;
  onMonitor?: () => void;
  onResults?: () => void;
  onAssignToMyClasses?: () => void;
  isBusy?: boolean;
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const ownerLabelOf = (entry: PlcAssignmentIndexEntry): string =>
  entry.ownerName?.trim() || entry.ownerEmail || '—';

export const PlcAssignmentIndexRow: React.FC<PlcAssignmentIndexRowProps> = ({
  entry,
  showStatusPill,
  onMonitor,
  onResults,
  onAssignToMyClasses,
  isBusy,
}) => {
  const { t } = useTranslation();
  const ownerLabel = ownerLabelOf(entry);
  const safeSheetUrl = isSafeHttpUrl(entry.sheetUrl) ? entry.sheetUrl : null;

  const hasActions = onMonitor ?? onResults ?? onAssignToMyClasses;

  const onOpen = onMonitor ?? onResults;

  return (
    <div
      className={`${onOpen ? 'relative cursor-pointer ' : ''}flex items-center gap-3 p-3 bg-white border border-slate-200 hover:border-brand-blue-light rounded-xl transition-colors`}
    >
      <div className="shrink-0 w-10 h-10 rounded-lg bg-brand-blue-lighter flex items-center justify-center">
        <ClipboardList className="w-4 h-4 text-brand-blue-primary" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <RowTitle title={entry.title} onOpen={onOpen} />
          {showStatusPill && <StatusPill status={entry.status} />}
        </div>
        <div className="text-xxs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
          <span className="truncate">
            {t('plcDashboard.completedAssignments.byOwner', {
              name: ownerLabel,
              defaultValue: 'by {{name}}',
            })}
          </span>
          <span className="text-slate-300">•</span>
          <span>{formatMonthDayYear(entry.createdAt)}</span>
        </div>
      </div>

      {/* Action buttons — vary based on ownership and available callbacks */}
      <div
        className={`shrink-0 flex items-center gap-1.5 ${onOpen ? ROW_OPEN_INNER_CONTROLS : ''}`}
      >
        {onMonitor && (
          <button
            {...tourAttr('plc-assign.row-monitor')}
            type="button"
            onClick={onMonitor}
            data-testid="row-action-monitor"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xxs font-bold uppercase tracking-wider transition-colors"
            title={t('plcDashboard.assignmentsInProgress.monitorTitle', {
              defaultValue: 'Open live monitor',
            })}
          >
            <Activity className="w-3 h-3" aria-hidden="true" />
            {t('plcDashboard.assignmentsInProgress.monitorLabel', {
              defaultValue: 'Monitor',
            })}
          </button>
        )}
        {onResults && (
          <button
            {...tourAttr('plc-assign.row-results')}
            type="button"
            onClick={onResults}
            data-testid="row-action-results"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue-lighter hover:bg-brand-blue-light/30 text-brand-blue-primary rounded-lg text-xxs font-bold uppercase tracking-wider transition-colors"
            title={t('plcDashboard.assignmentsInProgress.resultsTitle', {
              defaultValue: 'View results',
            })}
          >
            <LineChart className="w-3 h-3" aria-hidden="true" />
            {t('plcDashboard.assignmentsInProgress.resultsLabel', {
              defaultValue: 'Results',
            })}
          </button>
        )}
        {onAssignToMyClasses && (
          <button
            {...tourAttr('plc-assign.row-assign')}
            type="button"
            onClick={isBusy ? undefined : onAssignToMyClasses}
            disabled={isBusy}
            data-testid="row-action-assign-to-my-classes"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-50 hover:bg-violet-100 text-violet-700 rounded-lg text-xxs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title={t(
              'plcDashboard.assignmentsInProgress.assignToMyClassesTitle',
              {
                defaultValue: 'Copy this assignment to your own board',
              }
            )}
          >
            <Copy className="w-3 h-3" aria-hidden="true" />
            {t('plcDashboard.assignmentsInProgress.assignToMyClassesLabel', {
              defaultValue: 'Assign to my classes',
            })}
          </button>
        )}
        {/* Always show Open Sheet as a secondary fallback action */}
        {!hasActions && safeSheetUrl && (
          <a
            {...tourAttr('plc-assign.row-sheet')}
            href={safeSheetUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue-lighter hover:bg-brand-blue-light/30 text-brand-blue-primary rounded-lg text-xxs font-bold uppercase tracking-wider transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            {t('plcDashboard.completedAssignments.openSheet', {
              defaultValue: 'Open Sheet',
            })}
          </a>
        )}
        {/* When actions are present and a sheet URL exists, show it as a small icon link */}
        {hasActions && safeSheetUrl && (
          <a
            {...tourAttr('plc-assign.row-sheet')}
            href={safeSheetUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-brand-blue-primary hover:bg-brand-blue-lighter transition-colors"
            title={t('plcDashboard.completedAssignments.openSheet', {
              defaultValue: 'Open Sheet',
            })}
            aria-label={t('plcDashboard.completedAssignments.openSheet', {
              defaultValue: 'Open Sheet',
            })}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
        {!hasActions && !safeSheetUrl && (
          <span
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-xxs font-bold uppercase tracking-wider"
            title={t('plcDashboard.completedAssignments.unsafeSheet', {
              defaultValue: 'Sheet link unavailable',
            })}
          >
            {t('plcDashboard.completedAssignments.unsafeSheet', {
              defaultValue: 'No link',
            })}
          </span>
        )}
      </div>
    </div>
  );
};

const RowTitle: React.FC<{ title: string; onOpen?: () => void }> = ({
  title,
  onOpen,
}) =>
  onOpen ? (
    // no-tour-anchor: same action as the row's Monitor or Results button, which keeps its anchor
    <button
      type="button"
      onClick={onOpen}
      className={`min-w-0 max-w-full rounded-sm text-left text-sm font-bold text-slate-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${ROW_OPEN_STRETCH}`}
    >
      <span className="block truncate">{title}</span>
    </button>
  ) : (
    <div className="text-sm font-bold text-slate-800 truncate">{title}</div>
  );

const StatusPill: React.FC<{ status: QuizAssignmentStatus }> = ({ status }) => {
  const { t } = useTranslation();
  if (status === 'active') {
    return (
      <span className="text-xs font-medium text-slate-500">
        {t('plcDashboard.assignmentsInProgress.statusActive', {
          defaultValue: 'Active',
        })}
      </span>
    );
  }
  if (status === 'paused') {
    return (
      <StatusBadge tone="warn">
        {t('plcDashboard.assignmentsInProgress.statusPaused', {
          defaultValue: 'Paused',
        })}
      </StatusBadge>
    );
  }
  return null;
};
