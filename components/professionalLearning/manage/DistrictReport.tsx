import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';
import { matchesSearch } from '@/config/professionalLearning';
import { ListFilterBar } from '../ListFilterBar';
import {
  districtReportSheet,
  schoolYearLabel,
  schoolYearOf,
  schoolYears,
  topicLabel,
  type DistrictReport as Report,
  type HoursRow,
  type RequiredGroup,
  type RequiredRow,
  type TopicCounts,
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

/** The required training rows with their search and type filter. */
const RequiredTraining: React.FC<{ rows: RequiredRow[] }> = ({ rows }) => {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const shown = rows.filter(
    (r) =>
      (!kind || (kind === 'path') === (r.kind === 'path')) &&
      matchesSearch(search, r.title)
  );
  return (
    <div className="flex flex-col gap-3">
      <ListFilterBar
        search={search}
        onSearch={setSearch}
        placeholder="Search required training"
        anchor={tourAttr('learning.report-required-search')}
        clearAnchor={tourAttr('learning.report-required-search-clear')}
        filters={[
          {
            value: kind,
            onChange: setKind,
            options: [
              { value: '', label: 'Modules and paths' },
              { value: 'module', label: 'Modules' },
              { value: 'path', label: 'Paths' },
            ],
            label: 'Type',
            anchor: tourAttr('learning.report-required-type'),
          },
        ]}
      />
      {shown.length === 0 ? (
        <p className="text-sm text-slate-600">
          Nothing matches. Change the search or filters to see more.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100">
          {shown.map((r) => (
            <RequiredItem key={r.id} row={r} />
          ))}
        </ul>
      )}
    </div>
  );
};

/** How many staff still need each mandatory topic, from private licensure profiles (L19). */
const TopicsCard: React.FC<{ topics: TopicCounts }> = ({ topics }) => {
  const most = Math.max(1, ...topics.needed.map((n) => n.count));
  return (
    <ReportCard label="Mandatory topics">
      {topics.hidden ? (
        <p className="text-sm text-slate-600">
          Counts show once {topics.minGroup} staff add their license details.
        </p>
      ) : (
        <>
          <Stat label="Staff with license details" value={topics.profiles} />
          <ul className="flex flex-col gap-1.5">
            {topics.needed.map((n) => (
              <li
                key={n.id}
                className="grid grid-cols-[minmax(0,18rem)_1fr_2.5rem] items-center gap-3 text-sm"
              >
                <span className="min-w-0 text-slate-800">
                  {topicLabel(n.id)}
                </span>
                <span
                  className="h-2 overflow-hidden rounded-full bg-slate-100"
                  aria-hidden
                >
                  <span
                    className="block h-full rounded-full bg-brand-red-primary"
                    style={{ width: share(n.count, most) }}
                  />
                </span>
                <span className="text-right font-semibold text-slate-900 tabular-nums">
                  {n.count}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-600">
            Staff who still need each topic.
          </p>
        </>
      )}
    </ReportCard>
  );
};

/** The district report for Managers (L28, L36), or a building admin's required training (L17), as counts only. */
export const DistrictReport: React.FC<{
  scope?: Report['scope'];
  /** Must be stable; a dev harness passes sample data. */
  load?: (year: string) => Promise<Report>;
}> = ({ scope = 'district', load = loadYear }) => {
  const title = scope === 'building' ? 'Building report' : 'District report';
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
      title={title}
      sheetName={`${title} ${schoolYearLabel(year)}`}
      actions={
        <Select
          label="School year"
          labelHidden
          value={String(year)}
          onChange={(v) => setYear(Number(v))}
          options={years.map((y) => ({
            value: String(y),
            label: schoolYearLabel(y),
          }))}
          anchor={tourAttr('learning.report-year')}
          className="w-32"
        />
      }
      loaded={report !== null}
      loadError={error}
      sheet={() => (report ? districtReportSheet(report) : null)}
      logId={{ schoolYear: String(year) }}
    >
      {report && (
        <>
          {report.scope === 'district' && (
            <ReportCard label="Hours">
              {report.hours.completions === 0 ? (
                <p className="text-sm text-slate-600">
                  No completions this school year.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-8">
                    <Stat label="Hours" value={report.hours.total} />
                    <Stat
                      label="Completions"
                      value={report.hours.completions}
                    />
                    <Stat label="People" value={report.hours.people} />
                  </div>
                  <div className="grid items-start gap-6 lg:grid-cols-2">
                    <HoursTable label="Building" rows={report.byBuilding} />
                    <HoursTable label="Position" rows={report.byPosition} />
                  </div>
                </>
              )}
            </ReportCard>
          )}
          <ReportCard label="Required training">
            {report.required.length === 0 ? (
              <p className="text-sm text-slate-600">Nothing assigned yet.</p>
            ) : (
              <RequiredTraining rows={report.required} />
            )}
          </ReportCard>
          {report.topics && <TopicsCard topics={report.topics} />}
        </>
      )}
    </ReportFrame>
  );
};
