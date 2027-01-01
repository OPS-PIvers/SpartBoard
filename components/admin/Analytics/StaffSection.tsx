import React, { useMemo, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';
import { useSubjects } from '@/hooks/useSubjects';
import { ALL_GRADES } from '@/utils/gradeMatch';
import { EmptyNote, GrowBar, Section } from './AnalyticsParts';
import { ANALYTICS_NUMBER, INK } from './analyticsTheme';
import type { AnalyticsData, KpiUser, ReturnRate } from './analyticsData';
import {
  CohortPanel,
  DailyHeatmapPanel,
  LastActivePanel,
  NewUsersPanel,
} from './OverviewCharts';

const MIN_COMPARE = 5;

const percent = (r: { returned: number; teachers: number }) =>
  r.teachers > 0 ? Math.round((r.returned / r.teachers) * 100) : 0;

const ReturnRow: React.FC<{
  label: string;
  rate: ReturnRate;
  color: string;
  index: number;
}> = ({ label, rate, color, index }) => (
  <div>
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-slate-700">{label}</span>
      {rate.teachers >= MIN_COMPARE ? (
        <span className="whitespace-nowrap text-slate-500">
          <b className="text-slate-900 tabular-nums">{percent(rate)}%</b> of{' '}
          {ANALYTICS_NUMBER.format(rate.teachers)}
        </span>
      ) : (
        <span className="text-slate-500">Too few to compare</span>
      )}
    </div>
    <GrowBar
      share={rate.teachers >= MIN_COMPARE ? percent(rate) / 100 : 0}
      color={color}
      index={index}
      className="mt-1 h-4 bg-slate-100"
    />
  </div>
);

const FirstWeek: React.FC<{ data: AnalyticsData }> = ({ data }) => {
  const o = data.onboarding;
  if (!o || o.newTeachers === 0)
    return (
      <Section title="First week">
        <EmptyNote>
          This fills in after new staff sign in for the first time.
        </EmptyNote>
      </Section>
    );
  return (
    <Section
      title="First week"
      note="Do staff who finish Getting Started keep using Spartboard?"
    >
      <p className="mb-4 text-sm text-slate-700">
        <b className="text-2xl font-bold text-slate-900 tabular-nums">
          {ANALYTICS_NUMBER.format(o.finishedFirstWeek)}
        </b>{' '}
        of {ANALYTICS_NUMBER.format(o.newTeachers)} new staff finished it in
        their first week.
      </p>
      <p className="mb-2 text-sm font-semibold text-slate-900">
        Still active 2 to 6 weeks later
      </p>
      <div className="space-y-3">
        <ReturnRow
          label="Finished it"
          rate={o.finishers}
          color={INK.navy}
          index={0}
        />
        <ReturnRow
          label="Did not finish it"
          rate={o.others}
          color={INK.muted}
          index={1}
        />
      </div>
    </Section>
  );
};

export const StaffSection: React.FC<{
  data: AnalyticsData;
  users: KpiUser[];
  onPeople: (title: string, users: KpiUser[]) => void;
}> = ({ data, users, onPeople }) => {
  const { byId } = useSubjects();
  const [grade, setGrade] = useState('all');
  const [subject, setSubject] = useState('all');
  const { history } = data;

  const { grades, subjects } = useMemo(() => {
    const g = new Set(users.flatMap((u) => u.grades ?? []));
    const s = new Set(users.flatMap((u) => u.subjects ?? []));
    return {
      grades: ALL_GRADES.filter((id) => g.has(id)),
      subjects: [...s].sort((a, b) =>
        (byId.get(a)?.label ?? a).localeCompare(byId.get(b)?.label ?? b)
      ),
    };
  }, [users, byId]);

  const activeGrade = grades.includes(grade) ? grade : 'all';
  const activeSubject = subjects.includes(subject) ? subject : 'all';
  const shown = useMemo(
    () =>
      users.filter(
        (u) =>
          (activeGrade === 'all' || u.grades?.includes(activeGrade)) &&
          (activeSubject === 'all' || u.subjects?.includes(activeSubject))
      ),
    [users, activeGrade, activeSubject]
  );

  const filters = (grades.length > 0 || subjects.length > 0) && (
    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
      {grades.length > 0 && (
        <Select
          anchor={tourAttr('admin.analytics.grade-filter')}
          aria-label="Filter by grade"
          size="sm"
          className="w-full sm:w-auto"
          value={activeGrade}
          onChange={setGrade}
        >
          <option value="all">All grades</option>
          {grades.map((g) => (
            <option key={g} value={g}>
              {g === 'K' ? 'Kindergarten' : `Grade ${g}`}
            </option>
          ))}
        </Select>
      )}
      {subjects.length > 0 && (
        <Select
          anchor={tourAttr('admin.analytics.subject-filter')}
          aria-label="Filter by subject"
          size="sm"
          className="w-full sm:w-auto"
          value={activeSubject}
          onChange={setSubject}
        >
          <option value="all">All subjects</option>
          {subjects.map((s) => (
            <option key={s} value={s}>
              {byId.get(s)?.label ?? s}
            </option>
          ))}
        </Select>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <LastActivePanel
          users={shown}
          asOfMs={data.meta?.computedAt ?? 0}
          actions={filters}
          onOpen={onPeople}
        />
        <FirstWeek data={data} />
      </div>
      {history && history.days.length > 0 && (
        <DailyHeatmapPanel
          days={history.days}
          studentDays={history.studentDays}
        />
      )}
      {history && (
        <div
          className={`grid items-start gap-4 ${history.cohorts.length > 0 || history.retention ? 'xl:grid-cols-2' : ''}`}
        >
          {(history.cohorts.length > 0 || history.retention) && (
            <CohortPanel
              cohorts={history.cohorts}
              retention={history.retention}
            />
          )}
          {history.newUsersByMonth.length > 0 && (
            <NewUsersPanel months={history.newUsersByMonth} />
          )}
        </div>
      )}
    </div>
  );
};
