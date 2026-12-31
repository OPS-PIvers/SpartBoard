import React from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, Link2, Scale, X } from 'lucide-react';
import { ItemAnalysisLegend } from '@/components/plc/redesignMockup/charts/ItemAnalysisChart';
import { META, Row } from '@/components/plc/redesignMockup/ui';
import { NoteItemAnalysisChart } from './NoteItemAnalysisChart';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { DataBlockModel } from '@/components/plc/teams/notes/useTeamNotes';

const BLOCK = 'rounded-xl border border-slate-200 p-4';

export const DataBlockView: React.FC<DataBlockModel> = ({
  title,
  teamAveragePercent,
  scoredStudents,
  totalStudents,
  questions,
}) => {
  const { t } = useTranslation();
  return (
    <div className={BLOCK}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <BarChart3
          className="h-4 w-4 text-brand-blue-primary"
          aria-hidden="true"
        />
        {title && (
          <span className="text-sm font-bold text-slate-800">{title}</span>
        )}
        {teamAveragePercent !== null && (
          <span className={META}>
            {t('teams.notes.data.live', {
              defaultValue:
                'Live · team average {{pct}}% · {{scored}} of {{total}}',
              pct: teamAveragePercent,
              scored: scoredStudents ?? '–',
              total: totalStudents,
            })}
          </span>
        )}
        <span className="flex-1" />
      </div>
      {questions.length > 0 ? (
        <>
          <div className="mb-2">
            <ItemAnalysisLegend />
          </div>
          <NoteItemAnalysisChart questions={questions} />
        </>
      ) : (
        <p className={META}>
          {t('teams.notes.data.none', {
            defaultValue: 'No results yet.',
          })}
        </p>
      )}
    </div>
  );
};

export interface DecisionBlockViewProps {
  text: string;
  dateLabel: string;
  linkLabel?: string | null;
  linkDetail?: string | null;
  revisitLabel?: string | null;
}

export const DecisionBlockView: React.FC<DecisionBlockViewProps> = ({
  text,
  dateLabel,
  linkLabel,
  linkDetail,
  revisitLabel,
}) => {
  const { t } = useTranslation();
  return (
    <div className={`flex gap-3 ${BLOCK}`}>
      <Scale
        className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <span className="text-sm font-bold text-slate-800">
            {t('teams.notes.decision.title', { defaultValue: 'Decision' })}
          </span>
          <span className={META}>{dateLabel}</span>
          <span className="flex-1" />
        </p>
        <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-slate-700">
          {text}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {linkLabel && (
            <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              {linkLabel}
            </span>
          )}
          {linkDetail && <span className="text-slate-500">{linkDetail}</span>}
          {revisitLabel && (
            <span className="text-slate-500">{revisitLabel}</span>
          )}
        </div>
      </div>
    </div>
  );
};

export const AgendaRow: React.FC<{
  text: string;
  who: string;
  onRemove?: () => void;
  anchorKey?: string;
}> = ({ text, who, onRemove, anchorKey = '' }) => {
  const { t } = useTranslation();
  return (
    <Row
      title={text}
      trailing={
        <span className="flex shrink-0 items-center gap-1">
          <span className={META}>{who}</span>
          {onRemove && (
            <button
              type="button"
              aria-label={t('teams.notes.agenda.remove', {
                defaultValue: 'Remove agenda item',
              })}
              title={t('teams.notes.agenda.remove', {
                defaultValue: 'Remove agenda item',
              })}
              {...tourFieldAttr(
                'teams.note-block.remove-agenda',
                'teams-notes',
                anchorKey
              )}
              onClick={onRemove}
              className="rounded-sm p-0.5 text-slate-400 transition-colors hover:text-slate-700 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </span>
      }
    />
  );
};
