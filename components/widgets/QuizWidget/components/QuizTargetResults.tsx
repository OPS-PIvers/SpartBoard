import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MathText } from '@/components/common/MathText';
import {
  AlertTriangle,
  ArrowDownAZ,
  ChevronDown,
  ChevronRight,
  Download,
} from 'lucide-react';
import type { QuizResponse } from '@/types';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { TargetChips } from '@/components/quiz/targets/TargetChips';
import {
  buildTargetGridCsv,
  type MasteryBand,
  type QuizTargetStats,
  type TargetStat,
} from '@/utils/quizTargetStats';
import { SectionLabel } from '@/components/common/SectionLabel';

interface QuizTargetResultsProps {
  quizTitle: string;
  responses: QuizResponse[];
  stats: QuizTargetStats;
  resolveName: (response: QuizResponse) => string;
  /** Name written to the CSV; defaults to `resolveName`. */
  resolveExportName?: (response: QuizResponse) => string;
  /** What the rows group by; DOK relabels the headings. */
  groupBy?: 'target' | 'dok';
  /** Shows the Group by switch; absent when there is nothing to switch between. */
  onGroupByChange?: (groupBy: 'target' | 'dok') => void;
}

type SortState = { key: string; descending: boolean };

const BAND_BAR: Record<MasteryBand, string> = {
  proficient: 'bg-emerald-500',
  approaching: 'bg-amber-400',
  beginning: 'bg-brand-red-light',
};

const BAND_CELL: Record<MasteryBand, string> = {
  proficient: 'bg-emerald-50 text-emerald-800',
  approaching: 'bg-amber-50 text-amber-800',
  beginning: 'bg-red-50 text-red-700',
};

const displayTarget = (row: TargetStat): string =>
  row.target.code
    ? `${row.target.code} — ${row.target.label}`
    : row.target.label;

const LowSampleBadge: React.FC = () => (
  <span
    className="inline-flex shrink-0 items-center rounded-full bg-amber-50 font-bold text-amber-800"
    style={{
      gap: 'min(4px, 1cqmin)',
      padding: 'min(2px, 0.5cqmin) min(6px, 1.5cqmin)',
      fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
    }}
    title="Fewer than 5 scored student-question pairs"
  >
    <AlertTriangle
      aria-hidden="true"
      style={{ width: 'min(11px, 3.5cqmin)', height: 'min(11px, 3.5cqmin)' }}
    />
    Low sample
  </span>
);

const MasteryRow: React.FC<{ row: TargetStat }> = ({ row }) => {
  const [expanded, setExpanded] = useState(false);
  const percent = row.correctPercent;
  const chevronStyle = {
    width: 'min(14px, 4.5cqmin)',
    height: 'min(14px, 4.5cqmin)',
  };
  return (
    <div className="overflow-hidden rounded-lg border border-brand-gray-lighter bg-white">
      <button
        type="button"
        className="flex w-full items-center text-left transition-colors hover:bg-slate-50"
        style={{
          gap: 'min(8px, 2cqmin)',
          padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
        }}
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${displayTarget(row)}`}
        {...tourFieldAttr(
          'quiz-results.target-row-toggle',
          'quiz',
          row.target.id
        )}
      >
        {expanded ? (
          <ChevronDown
            className="shrink-0 text-slate-400"
            style={chevronStyle}
          />
        ) : (
          <ChevronRight
            className="shrink-0 text-slate-400"
            style={chevronStyle}
          />
        )}
        <span className="min-w-0 flex-1">
          <TargetChips targets={[row.target]} compact />
          <span
            className="block truncate text-slate-500"
            style={{
              marginTop: 'min(4px, 1cqmin)',
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {row.servedCount} served · {row.attempted} scored ·{' '}
            {row.questionIds.length} question
            {row.questionIds.length === 1 ? '' : 's'}
          </span>
        </span>
        {row.lowSample && <LowSampleBadge />}
        <span
          className="shrink-0 text-right font-bold tabular-nums text-slate-700"
          style={{
            width: 'min(40px, 12cqmin)',
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {percent === null ? '—' : `${percent}%`}
        </span>
        <span
          className="shrink-0 overflow-hidden rounded-full bg-slate-100"
          style={{ height: 'min(8px, 2cqmin)', width: 'min(80px, 22cqmin)' }}
          role="img"
          aria-label={
            percent === null ? 'Not scored yet' : `${percent}% mastery`
          }
        >
          <span
            className={`block h-full rounded-full ${row.band ? BAND_BAR[row.band] : 'bg-slate-300'}`}
            style={{ width: `${percent ?? 0}%` }}
          />
        </span>
      </button>
      {expanded && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/70">
          {row.questions.map((question) => (
            <li
              key={question.id}
              className="flex items-center text-slate-600"
              style={{
                gap: 'min(8px, 2cqmin)',
                padding:
                  'min(8px, 2cqmin) min(12px, 3cqmin) min(8px, 2cqmin) min(36px, 9cqmin)',
                fontSize:
                  'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <span className="shrink-0 font-mono font-bold text-brand-blue-primary">
                Q{question.index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <MathText text={question.text} format />
              </span>
              {question.lowSample && <LowSampleBadge />}
              <span className="shrink-0 tabular-nums text-slate-500">
                {question.servedCount} served
              </span>
              <span
                className="shrink-0 text-right font-bold tabular-nums text-slate-700"
                style={{ width: 'min(40px, 12cqmin)' }}
              >
                {question.correctPercent === null
                  ? '—'
                  : `${question.correctPercent}%`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const QuizTargetResults: React.FC<QuizTargetResultsProps> = ({
  quizTitle,
  responses,
  stats,
  resolveName,
  resolveExportName = resolveName,
  groupBy = 'target',
  onGroupByChange,
}) => {
  const { t } = useTranslation();
  const dokView = groupBy === 'dok';
  const columns = stats.targets.filter((row) => row.servedCount > 0);
  const standards = stats.standards.filter((row) => row.servedCount > 0);
  const [sort, setSort] = useState<SortState>({
    key: 'student',
    descending: false,
  });

  const rows = useMemo(() => {
    const next = responses
      .filter((response) => response.status !== 'joined')
      .map((response) => ({
        key: response._responseKey ?? response.studentUid,
        name: resolveName(response),
        exportName: resolveExportName(response),
        stats:
          stats.byStudent.get(response._responseKey ?? response.studentUid) ??
          new Map<string, never>(),
      }));
    next.sort((a, b) => {
      if (sort.key === 'student') {
        const compared = a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
        return sort.descending ? -compared : compared;
      }
      const aValue = a.stats.get(sort.key)?.correctPercent ?? null;
      const bValue = b.stats.get(sort.key)?.correctPercent ?? null;
      if (aValue === null && bValue === null)
        return a.name.localeCompare(b.name);
      if (aValue === null) return 1;
      if (bValue === null) return -1;
      const compared = aValue - bValue;
      return sort.descending ? -compared : compared;
    });
    return next;
  }, [responses, resolveName, resolveExportName, sort, stats.byStudent]);

  const changeSort = (key: SortState['key']): void => {
    setSort((current) => ({
      key,
      descending: current.key === key ? !current.descending : key !== 'student',
    }));
  };

  const exportCsv = (): void => {
    // A name-sorted export follows the exported "Last, First" names.
    const exportRows =
      sort.key === 'student'
        ? [...rows].sort((a, b) => {
            const compared = a.exportName.localeCompare(
              b.exportName,
              undefined,
              { numeric: true, sensitivity: 'base' }
            );
            return sort.descending ? -compared : compared;
          })
        : rows;
    const csv = buildTargetGridCsv(
      columns,
      exportRows.map((row) => ({
        name: row.exportName,
        values: new Map(
          columns.map((column) => [
            column.target.id,
            row.stats.get(column.target.id)?.correctPercent ?? null,
          ])
        ),
      }))
    );
    const blob = new Blob([`\uFEFF${csv}`], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${quizTitle.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'quiz'}_${dokView ? 'dok' : 'target'}_mastery.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const sectionHeadingStyle = {
    marginBottom: 'min(6px, 1.5cqmin)',
    fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
  };
  const listStyle = { gap: 'min(6px, 1.5cqmin)' };
  const cellPadding = 'min(8px, 2cqmin)';

  return (
    <div className="flex flex-col" style={{ gap: 'min(16px, 4cqmin)' }}>
      {onGroupByChange && (
        <div
          role="group"
          aria-label={t('quizDok.groupBy', 'Group by')}
          className="inline-flex self-start overflow-hidden rounded-md border border-brand-gray-lighter bg-white"
          {...tourTypeAttr('quiz-results.group-by', 'quiz')}
        >
          {(['target', 'dok'] as const).map((option) => (
            // no-tour-anchor: the Group by switch around these buttons carries the anchor
            <button
              key={option}
              type="button"
              aria-pressed={groupBy === option}
              onClick={() => onGroupByChange(option)}
              className={`font-bold transition-colors ${
                groupBy === option
                  ? 'bg-brand-blue-primary text-white'
                  : 'text-brand-blue-primary hover:bg-slate-50'
              }`}
              style={{
                padding: 'min(4px, 1cqmin) min(10px, 2.5cqmin)',
                fontSize:
                  'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {option === 'target'
                ? t('quizDok.target', 'Target')
                : t('quizDok.dok', 'DOK')}
            </button>
          ))}
        </div>
      )}
      {standards.length > 0 && (
        <section aria-labelledby="quiz-standard-rollups-heading">
          <SectionLabel
            as="h2"
            size="inherit"
            tracking="wider"
            tone="brand"
            space="none"
            id="quiz-standard-rollups-heading"
            style={sectionHeadingStyle}
          >
            Standards
          </SectionLabel>
          <div className="flex flex-col" style={listStyle}>
            {standards.map((row) => (
              <MasteryRow key={row.target.id} row={row} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="quiz-target-mastery-heading">
        <SectionLabel
          as="h2"
          size="inherit"
          tracking="wider"
          tone="brand"
          space="none"
          id="quiz-target-mastery-heading"
          style={sectionHeadingStyle}
        >
          {dokView ? 'Class mastery by DOK' : 'Class mastery by target'}
        </SectionLabel>
        <div className="flex flex-col" style={listStyle}>
          {columns.map((row) => (
            <MasteryRow key={row.target.id} row={row} />
          ))}
        </div>
      </section>

      <section aria-labelledby="quiz-student-target-grid-heading">
        <div
          className="flex items-center justify-between"
          style={{
            gap: 'min(8px, 2cqmin)',
            marginBottom: 'min(6px, 1.5cqmin)',
          }}
        >
          <SectionLabel
            as="h2"
            size="inherit"
            tracking="wider"
            tone="brand"
            space="none"
            id="quiz-student-target-grid-heading"
            style={{
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {dokView ? 'Student × DOK' : 'Student × target'}
          </SectionLabel>
          <button
            type="button"
            onClick={exportCsv}
            {...tourTypeAttr('quiz-results.targets-export-csv', 'quiz')}
            disabled={rows.length === 0 || columns.length === 0}
            className="inline-flex items-center rounded-md border border-brand-gray-lighter bg-white font-bold text-brand-blue-primary transition-colors hover:border-brand-blue-light disabled:opacity-40"
            style={{
              gap: 'min(4px, 1cqmin)',
              padding: 'min(4px, 1cqmin) min(8px, 2cqmin)',
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <Download
              aria-hidden="true"
              style={{
                width: 'min(12px, 4cqmin)',
                height: 'min(12px, 4cqmin)',
              }}
            />
            Export CSV
          </button>
        </div>
        <div className="overflow-x-auto rounded-lg border border-brand-gray-lighter bg-white">
          <table
            className="min-w-full border-collapse"
            style={{
              fontSize:
                'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <thead>
              <tr className="bg-slate-50 text-left text-slate-600">
                <th
                  className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-50"
                  style={{
                    minWidth: 'min(144px, 36cqmin)',
                    padding: cellPadding,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => changeSort('student')}
                    {...tourTypeAttr(
                      'quiz-results.targets-sort-student',
                      'quiz'
                    )}
                    className="inline-flex items-center font-bold"
                    style={{ gap: 'min(4px, 1cqmin)' }}
                  >
                    Student
                    <ArrowDownAZ
                      aria-hidden="true"
                      style={{
                        width: 'min(12px, 4cqmin)',
                        height: 'min(12px, 4cqmin)',
                      }}
                    />
                  </button>
                </th>
                {columns.map((column) => (
                  <th
                    key={column.target.id}
                    className="border-b border-slate-200 text-center"
                    style={{
                      minWidth: 'min(112px, 28cqmin)',
                      padding: cellPadding,
                    }}
                    title={displayTarget(column)}
                  >
                    <button
                      type="button"
                      onClick={() => changeSort(column.target.id)}
                      {...tourFieldAttr(
                        'quiz-results.targets-sort-target',
                        'quiz',
                        column.target.id
                      )}
                      className="mx-auto block truncate font-bold"
                      style={{ maxWidth: 'min(128px, 32cqmin)' }}
                    >
                      {column.target.code ?? column.target.label}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-slate-100 last:border-0"
                >
                  <th
                    className="sticky left-0 z-10 border-r border-slate-100 bg-white text-left font-semibold text-slate-700"
                    style={{ padding: cellPadding }}
                  >
                    {row.name}
                  </th>
                  {columns.map((column) => {
                    const value = row.stats.get(column.target.id);
                    return (
                      <td
                        key={column.target.id}
                        className={`text-center font-bold tabular-nums ${
                          value?.band
                            ? BAND_CELL[value.band]
                            : 'bg-slate-50 text-slate-400'
                        }`}
                        style={{ padding: cellPadding }}
                        aria-label={`${row.name}, ${displayTarget(column)}: ${value?.correctPercent ?? 'not scored'}`}
                      >
                        {value?.correctPercent === null || !value
                          ? '—'
                          : `${value.correctPercent}%`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
