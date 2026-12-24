import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  LayoutDashboard,
  Users2,
} from 'lucide-react';
import type { Plc } from '@/types';
import {
  PlcSharedBoardEntry,
  usePlcSharedBoards,
} from '@/hooks/usePlcSharedBoards';
import { tourFieldAttr } from '@/config/tourAnchors';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface PlcSharedBoardsBodyProps {
  plc: Plc;
  hideWhenEmpty?: boolean;
}

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

const ModePill: React.FC<{ mode: PlcSharedBoardEntry['intendedMode'] }> = ({
  mode,
}) => {
  const { t } = useTranslation();
  if (mode === 'synced') {
    return (
      <StatusBadge tone="success" icon={Cloud}>
        {t('plcDashboard.sharedBoards.modeSynced', { defaultValue: 'Synced' })}
      </StatusBadge>
    );
  }
  if (mode === 'view-only') {
    return (
      <StatusBadge tone="neutral" icon={Eye}>
        {t('plcDashboard.sharedBoards.modeViewOnly', {
          defaultValue: 'View only',
        })}
      </StatusBadge>
    );
  }
  if (mode === 'copy') {
    return (
      <StatusBadge tone="info" icon={Copy}>
        {t('plcDashboard.sharedBoards.modeCopy', { defaultValue: 'Copy' })}
      </StatusBadge>
    );
  }
  return null;
};

export const PlcSharedBoardsBody: React.FC<PlcSharedBoardsBodyProps> = ({
  plc,
  hideWhenEmpty = false,
}) => {
  const { t } = useTranslation();
  const { boards, loading } = usePlcSharedBoards(plc.id);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[200px] text-slate-400">
        <Spinner size="md" />
      </div>
    );
  }

  if (boards.length === 0) {
    if (hideWhenEmpty) return null;
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[300px] px-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-5">
          <LayoutDashboard
            className="w-7 h-7 text-slate-400"
            aria-hidden="true"
          />
        </div>
        <h3 className="text-lg font-bold text-slate-700 mb-2">
          {t('plcDashboard.sharedBoards.emptyTitle', {
            defaultValue: 'No shared boards yet',
          })}
        </h3>
        <p className="text-sm text-slate-500 max-w-md leading-relaxed">
          {t('plcDashboard.sharedBoards.groupEmptySubtitle', {
            defaultValue: 'Share a board to this team from its Share menu.',
          })}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between mb-1">
        <SectionLabel as="h3" size="xs" tone="faint" space="none">
          {t('plcDashboard.sharedBoards.heading', {
            defaultValue: 'Shared Dashboards',
          })}
        </SectionLabel>
        <span className="text-xxs text-slate-500">
          {t('plcDashboard.sharedBoards.count', {
            count: boards.length,
            defaultValue: '{{count}} board',
            defaultValue_other: '{{count}} boards',
          })}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {boards.map((board) => {
          const ownerLabel =
            board.originalAuthorName?.trim() ||
            t('plcDashboard.sharedBoards.unknownSharer', {
              defaultValue: 'a teammate',
            });
          const displayName =
            board.name?.trim() ||
            t('plcDashboard.sharedBoards.untitled', {
              defaultValue: 'Untitled dashboard',
            });
          return (
            <div
              key={board.id}
              className="flex items-center gap-3 p-3 bg-white border border-slate-200 hover:border-brand-blue-light rounded-xl transition-colors"
            >
              <div className="shrink-0 w-10 h-10 rounded-lg bg-brand-blue-lighter flex items-center justify-center">
                <LayoutDashboard
                  className="w-4 h-4 text-brand-blue-primary"
                  aria-hidden="true"
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="text-sm font-bold text-slate-800 truncate">
                    {displayName}
                  </div>
                  <ModePill mode={board.intendedMode} />
                </div>
                <div className="text-xxs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                  <span className="truncate flex items-center gap-1">
                    <Users2 className="w-3 h-3" aria-hidden="true" />
                    {t('plcDashboard.sharedBoards.bySharer', {
                      name: ownerLabel,
                      defaultValue: 'shared by {{name}}',
                    })}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>
                    {t('plcDashboard.sharedBoards.widgetCount', {
                      count: board.widgetCount,
                      defaultValue: '{{count}} widget',
                      defaultValue_other: '{{count}} widgets',
                    })}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>{formatDate(board.updatedAt)}</span>
                </div>
              </div>
              <a
                {...tourFieldAttr('plc-boards.open-board', 'plc', board.id)}
                href={`/share/${encodeURIComponent(board.id)}`}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue-lighter hover:bg-brand-blue-light/30 text-brand-blue-primary rounded-lg text-xxs font-bold uppercase tracking-wider transition-colors"
                title={t('plcDashboard.sharedBoards.openShareTooltip', {
                  defaultValue: 'Open this share',
                })}
              >
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {t('plcDashboard.sharedBoards.openShare', {
                    defaultValue: 'Open share',
                  })}
                </span>
              </a>
            </div>
          );
        })}
      </div>
    </div>
  );
};
