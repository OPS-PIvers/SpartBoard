import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  districtReportSheet,
  schoolYearLabel,
  schoolYearOf,
  schoolYears,
  type DistrictReport as Report,
  type HoursRow,
  type RequiredGroup,
  type RequiredRow,
} from '@/config/professionalLearningReports';
import { loadDistrictReport } from '../data/learningDelivery';
import { ReportCard, ReportFrame, Stat } from './ReportParts';
import { share, useReport } from './useReport';

const loadYear = (year: string) => loadDistrictReport(Number(year));

const HoursTable: React.FC<{ label: string; rows: HoursRow[] }> = ({
  label,
  rows,
}) => (
  <table className="w-full text-sm">
    <thead>
      <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
        <th className="py-2 pr-3 font-semibold">{label}</th>
        <th className="w-24 py-2 pr-3 text-right font-semibold">Hours</th>
        <th className="w-24 py-2 text-right font-semibold">People</th>
      </tr>
    </thead>
    <tbody className="divide-y divide-slate-100">
      {rows.map((r) => (
        <tr key={r.id}>
          <td className="py-2 pr-3 text-slate-900">{r.name}</td>
          <td className="py-2 pr-3 text-right font-semibold text-slate-900 tabular-nums">
            {r.hours}
          </td>
          <td className="py-2 text-right text-slate-700 tabular-nums">
            {r.people}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);

const Progress: React.FC<{ finished: number; assigned: number }> = ({
  finished,
  assigned,
}) => (
  <span className="flex items-center gap-3">
    <span
      className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-slate-200"
      aria-hidden
    >
      <span
        className="block h-full rounded-full bg-emerald-500"
        style={{ width: share(finished, assigned) }}
      />
    </span>
    <span className="w-28 shrink-0 text-right text-sm font-semibold text-slate-900 tabular-nums">
      {finished} of {assigned}
    </span>
  </span>
);

const GroupList: React.FC<{ label: string; groups: RequiredGroup[] }> = ({
  label,
  groups,
}) => (
  <div className="flex min-w-0 flex-col gap-1">
    <span className="text-xs font-semibold text-slate-600">{label}</span>
    <ul className="flex flex-col gap-1">
      {groups.map((g) => (
        <li key={g.id} className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm text-slate-800">
            {g.name}
          </span>
          <Progress finished={g.finished} assigned={g.assigned} />
        </li>
      ))}
    </ul>
  </div>
);

const RequiredItem: React.FC<{ row: RequiredRow }> = ({ row }) => {
  const [open, setOpen] = useState(false);
  const title =
    row.title || (row.kind === 'path' ? 'Untitled path' : 'Untitled module');
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-3 py-2.5 text-left [-webkit-tap-highlight-color:transparent]"
        {...tourFieldAttr('learning.report-required', 'learning', row.id)}
      >
        <Chevron className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
          {title}
          {row.kind === 'path' && (
            <span className="ml-2 text-xs font-medium text-slate-500">
              Path
            </span>
          )}
        </span>
        <Progress finished={row.finished} assigned={row.assigned} />
      </button>
      {open && (
        <div className="grid gap-4 pb-3 pl-7 sm:grid-cols-2">
          <GroupList label="By building" groups={row.byBuilding} />
          <GroupList label="By position" groups={row.byPosition} />
        </div>
      )}
    </li>
  );
};

/** The district report for Managers (L28, L36): one school year's hours and required training, as counts only. */
export const DistrictReport: React.FC<{
  /** Must be stable; a dev harness passes sample data. */
  load?: (year: string) => Promise<Report>;
}> = ({ load = loadYear }) => {
  const [years] = useState(() => schoolYears(Date.now()));
  const [year, setYear] = useState(() => schoolYearOf(Date.now()));
  const { report, error } = useReport(
    load,
    String(year),
    'ProfessionalLearning district report'
  );

  return (
    <ReportFrame
      key={year}
      title="District report"
      sheetName={`District report ${schoolYearLabel(year)}`}
      actions={
        <select
          aria-label="School year"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          {...tourAttr('learning.report-year')}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {schoolYearLabel(y)}
            </option>
          ))}
        </select>
      }
      loaded={report !== null}
      loadError={error}
      sheet={() => (report ? districtReportSheet(report) : null)}
      logId={{ schoolYear: String(year) }}
    >
      {report && (
        <>
          <ReportCard label="Hours">
            {report.hours.completions === 0 ? (
              <p className="text-sm text-slate-600">
                No completions this school year.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-8">
                  <Stat label="Hours" value={report.hours.total} />
                  <Stat label="Completions" value={report.hours.completions} />
                  <Stat label="People" value={report.hours.people} />
                </div>
                <div className="grid items-start gap-6 lg:grid-cols-2">
                  <HoursTable label="Building" rows={report.byBuilding} />
                  <HoursTable label="Position" rows={report.byPosition} />
                </div>
              </>
            )}
          </ReportCard>
          <ReportCard label="Required training">
            {report.required.length === 0 ? (
              <p className="text-sm text-slate-600">Nothing assigned yet.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100">
                {report.required.map((r) => (
                  <RequiredItem key={r.id} row={r} />
                ))}
              </ul>
            )}
          </ReportCard>
        </>
      )}
    </ReportFrame>
  );
};
