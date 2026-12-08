import React from 'react';
import type { Rubric } from '@/types';
import {
  rubricMaxPoints,
  rubricTotalPoints,
  scaleRows,
} from '@/utils/rubricPoints';
import { formatScore } from '@/utils/formatScore';
import { StatusBadge } from '@/components/common/StatusBadge';

export interface RubricScaleLabels {
  title: string;
  rubricScore: string;
  percent: string;
  score: string;
}

const DEFAULT_LABELS: RubricScaleLabels = {
  title: 'Scale',
  rubricScore: 'Rubric score',
  percent: 'Percent',
  score: 'Score',
};

/** A scoring guide's Scale: what each Rubric score is worth. Renders nothing without a Scale. */
export const RubricScaleTable: React.FC<{
  rubric: Rubric;
  /** Dark surfaces (the student quiz's dark theme) pass false. */
  light?: boolean;
  labels?: RubricScaleLabels;
  /** Editing: percent boxes, with rows from `reviewFrom` on marked as new. */
  edit?: {
    onPercent: (rubricScore: number, percent: number) => void;
    reviewFrom: number;
    fieldProps: (rubricScore: number) => Record<string, string>;
  };
}> = ({ rubric, light = true, labels = DEFAULT_LABELS, edit }) => {
  const rows = scaleRows(rubric);
  if (!rows) return null;
  const max = rubricMaxPoints(rubric);
  const total = rubricTotalPoints(rubric);
  const head = light ? 'text-slate-500' : 'text-slate-300';
  const body = light ? 'text-slate-800' : 'text-slate-100';
  const line = light ? 'border-slate-200' : 'border-slate-700';
  return (
    <table className={`w-full max-w-sm border-collapse text-sm ${body}`}>
      <caption
        className={`pb-1 text-left text-xs font-bold uppercase tracking-wider ${head}`}
      >
        {labels.title}
      </caption>
      <thead>
        <tr className={`border-b text-left text-xs ${line} ${head}`}>
          <th scope="col" className="py-1 pr-3 font-semibold">
            {labels.rubricScore}
          </th>
          <th scope="col" className="py-1 pr-3 font-semibold">
            {labels.percent}
          </th>
          <th scope="col" className="py-1 text-right font-semibold">
            {labels.score}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((percent, n) => (
          <tr key={n} className={`border-b last:border-b-0 ${line}`}>
            <th scope="row" className="py-1 pr-3 text-left font-semibold">
              {n} / {max}
            </th>
            <td className="py-1 pr-3 tabular-nums">
              {edit ? (
                <span className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    inputMode="decimal"
                    value={Number.isFinite(percent) ? percent : ''}
                    onChange={(e) =>
                      edit.onPercent(
                        n,
                        e.target.value.trim() === ''
                          ? Number.NaN
                          : Number(e.target.value)
                      )
                    }
                    aria-label={`Percent for ${n} of ${max}`}
                    {...edit.fieldProps(n)}
                    className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-900 focus:border-brand-blue-primary focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/30"
                  />
                  %
                  {n >= edit.reviewFrom && (
                    <StatusBadge tone="warn" size="xs" uppercase={false}>
                      New
                    </StatusBadge>
                  )}
                </span>
              ) : (
                `${formatScore(percent)}%`
              )}
            </td>
            <td className="py-1 text-right tabular-nums">
              {Number.isFinite(percent)
                ? `${formatScore((percent / 100) * total)} / ${total}`
                : ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
