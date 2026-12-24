import React from 'react';
import {
  proficiencyLevel,
  topCutoff,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Private } from '@/components/gradebook/Private';
import { LevelGlyph, LevelLegend } from './LevelLegend';
import {
  levelColors,
  shownScore,
  type StandardsStudent,
  type StandardsTarget,
} from './levels';

interface StandardsTableProps {
  scale: ProficiencyScale;
  targets: StandardsTarget[];
  students: StandardsStudent[];
  value: (uid: string, targetId: string) => number | null;
  onSelectTarget?: (id: string) => void;
  onSelectStudent?: (uid: string) => void;
  empty?: string;
}

export const StandardsTable: React.FC<StandardsTableProps> = ({
  scale,
  targets,
  students,
  value,
  onSelectTarget,
  onSelectStudent,
  empty = 'No tagged evidence yet.',
}) => {
  if (targets.length === 0 || students.length === 0) {
    return <div className="text-xs text-slate-500">{empty}</div>;
  }
  const n = scale.levels.length;
  const colors = levelColors(scale);
  const cut = topCutoff(scale);
  const top = scale.levels[0].name;
  return (
    <div className="flex flex-col gap-3">
      <LevelLegend scale={scale} glyph />
      <div className="max-h-[560px] overflow-auto rounded-lg border border-slate-200 print:max-h-none print:overflow-visible">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50 print:static">
            <tr>
              <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-600">
                Student
              </th>
              {targets.map((t) => (
                <th
                  key={t.id}
                  title={t.label}
                  className="whitespace-nowrap px-3 py-2 text-right text-xs font-semibold text-slate-600"
                >
                  {onSelectTarget ? (
                    <>
                      <button
                        type="button"
                        {...tourFieldAttr(
                          'gradebook.analysis.heatmap-column',
                          'analysis',
                          t.id
                        )}
                        onClick={() => onSelectTarget(t.id)}
                        className="hover:text-brand-blue-primary hover:underline print:hidden"
                      >
                        {t.code}
                      </button>
                      <span className="hidden print:inline">{t.code}</span>
                    </>
                  ) : (
                    t.code
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {students.map((s) => (
              <tr
                key={s.uid}
                className="group break-inside-avoid border-t border-slate-100 hover:bg-slate-50"
              >
                <th
                  scope="row"
                  className="sticky left-0 max-w-[220px] bg-white px-3 py-1.5 text-left font-normal text-slate-800 group-hover:bg-slate-50"
                >
                  {onSelectStudent ? (
                    <button
                      type="button"
                      {...tourFieldAttr(
                        'gradebook.analysis.heatmap-row',
                        'analysis',
                        s.uid
                      )}
                      onClick={() => onSelectStudent(s.uid)}
                      className="block max-w-full truncate text-left hover:text-brand-blue-primary hover:underline"
                    >
                      <Private>{s.name}</Private>
                    </button>
                  ) : (
                    <span className="block truncate">
                      <Private>{s.name}</Private>
                    </span>
                  )}
                </th>
                {targets.map((t) => {
                  const v = value(s.uid, t.id);
                  const level = proficiencyLevel(v, scale);
                  return (
                    <td
                      key={t.id}
                      title={
                        v === null || level === null
                          ? 'No evidence'
                          : `${t.code} ${scale.levels[level].name}`
                      }
                      className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums"
                    >
                      {v === null || level === null ? (
                        <span className="text-slate-400">–</span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1.5 ${v >= cut ? 'text-slate-500' : 'font-semibold text-slate-900'}`}
                        >
                          <Private>{shownScore(v, scale)}</Private>
                          <LevelGlyph
                            level={level}
                            count={n}
                            color={colors[level]}
                          />
                          <span className="sr-only">
                            {scale.levels[level].name}
                          </span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 bg-slate-50 print:static print:table-row-group">
            <tr className="border-t border-slate-200">
              <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-600">
                % {top}
              </th>
              {targets.map((t) => {
                const vals = students
                  .map((s) => value(s.uid, t.id))
                  .filter((x): x is number => x !== null);
                return (
                  <td
                    key={t.id}
                    className="px-3 py-2 text-right text-xs font-semibold tabular-nums text-slate-700"
                  >
                    {vals.length ? (
                      <Private>
                        {`${Math.round((vals.filter((x) => x >= cut).length / vals.length) * 100)}%`}
                      </Private>
                    ) : (
                      '–'
                    )}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
