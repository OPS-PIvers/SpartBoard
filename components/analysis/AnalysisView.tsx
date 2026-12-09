import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Toggle } from '@/components/common/Toggle';
import { Button } from '@/components/common/Button';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { CellPopover } from '@/components/admin/Organization/components/primitives';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { Private } from '@/components/gradebook/Private';
import { useAuth } from '@/context/useAuth';
import { useAnalysisCardLayout } from '@/hooks/analysis/useAnalysisCardLayout';
import {
  BarList,
  LevelBars,
  LevelProgress,
  ReteachList,
  ScoreHistogram,
  StandardsTable,
} from '@/components/analysis/charts';
import {
  topCutoff,
  type GradebookKind,
  type GradingPeriod,
  type ProficiencyMethod,
  type ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';
import {
  EMPTY_ANALYSIS_FILTER,
  activeFilterCount,
  columnAverage,
  explore,
  filterColumns,
  filterStudents,
  formatPct,
  mean,
  median,
  missingColumns,
  proficiencyTable,
  studentOverall,
  targetName,
  type AnalysisData,
  type AnalysisFilter,
  type AnalysisTarget,
  type ExploreBy,
  type ExploreMetric,
  type RosterFacts,
} from '@/utils/analysis/analysisData';
import { levelProgress } from '@/utils/analysis/progress';
import {
  moveCard,
  toggleCard,
  type AnalysisCardId,
} from '@/utils/analysis/analysisCards';
import {
  buildInsights,
  type GradebookInsight,
} from '@/utils/analysis/insights';
import { InsightList } from './InsightList';
import { AnalysisCard, AnalysisSelect, Kpi } from './AnalysisCard';
import { StatusBadge } from '@/components/common/StatusBadge';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
export interface AnalysisCompare {
  /** The other class's short name ("Period 4"). */
  label: string;
  on: boolean;
  setOn: (on: boolean) => void;
  /** Other rosters to pick from when there is more than one. */
  options?: { id: string; label: string }[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** Assignment average in the other class, by session id; null while loading. */
  averages: Map<string, number | null> | null;
}

/** The Class picker on the Analysis page; the Gradebook tab has its class already. */
export interface AnalysisScope {
  value: string;
  options: { id: string; label: string }[];
  onChange: (id: string) => void;
}

export interface AnalysisViewProps {
  data: AnalysisData;
  roster: RosterFacts;
  /** Gradebook categories; null hides the Category filter (ANALYSIS.md D18). */
  categories: { id: string; name: string }[] | null;
  flags: { id: string; name: string }[];
  kinds: { id: GradebookKind; label: string }[];
  method: ProficiencyMethod;
  scale: ProficiencyScale;
  targets: AnalysisTarget[];
  /** Admin grading periods; the Gradebook tab passes none, as its sub-bar picks the period. */
  periods: GradingPeriod[];
  scope: AnalysisScope | null;
  /** Accommodations are hidden while privacy is on (D32). */
  privacy: boolean;
  compare: AnalysisCompare | null;
  /** Without these, a click filters the page to that student or assignment (ANALYSIS.md D18). */
  onOpenStudent?: (uid: string) => void;
  onAnalyze?: (sessionId: string) => void;
  onGrade?: (sessionId: string) => void;
  /** Page buttons beside Customize cards, such as Proficiency. */
  actions?: React.ReactNode;
  /** Saves a Reteach group as a Student team; only with one Class selected (ANALYSIS.md D15). */
  onSaveTeam?: (name: string, uids: string[]) => Promise<void>;
}

const selectCls = 'h-9 w-full text-sm';
const barSelect = 'h-9 text-[13px]';

export const AnalysisView: React.FC<AnalysisViewProps> = ({
  data,
  roster,
  categories,
  flags,
  kinds,
  method,
  scale,
  targets,
  periods,
  scope,
  privacy,
  compare,
  onOpenStudent,
  onAnalyze,
  onGrade,
  actions,
  onSaveTeam,
}) => {
  const uid = useAuth().user?.uid ?? null;
  const [layout, saveLayout] = useAnalysisCardLayout(uid);
  const [customize, setCustomize] = useState(false);
  const [picked, setFilter] = useState<AnalysisFilter>(EMPTY_ANALYSIS_FILTER);
  const filter: AnalysisFilter = useMemo(
    () => (privacy ? { ...picked, accommodation: 'all' } : picked),
    [privacy, picked]
  );
  const [metric, setMetric] = useState<ExploreMetric>('avg');
  const [by, setBy] = useState<ExploreBy>('assignment');
  const [menuOpen, setMenuOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const top = scale.levels[0].name;

  const students = useMemo(
    () => filterStudents(data, filter, roster),
    [data, filter, roster]
  );
  const columns = useMemo(
    () => filterColumns(data, filter, periods),
    [data, filter, periods]
  );
  const proficiency = useMemo(
    () => proficiencyTable(data, columns, method),
    [data, columns, method]
  );
  const shownTargets = useMemo(
    () =>
      filter.target === 'all'
        ? targets
        : targets.filter((t) => t.id === filter.target),
    [filter.target, targets]
  );

  const overalls = useMemo(
    () => students.map((s) => studentOverall(data, columns, s.uid)),
    [students, data, columns]
  );
  const missingBy = useMemo(
    () =>
      students
        .map((s) => ({ s, cols: missingColumns(data, columns, s.uid) }))
        .filter((x) => x.cols.length > 0)
        .sort((a, b) => b.cols.length - a.cols.length),
    [students, data, columns]
  );
  const missingTotal = missingBy.reduce((n, x) => n + x.cols.length, 0);
  const allTop = useMemo(
    () =>
      students.filter((s) =>
        targets.every((t) => {
          const p = proficiency.get(s.uid)?.get(t.id);
          return p === undefined || p >= topCutoff(scale);
        })
      ).length,
    [students, targets, proficiency, scale]
  );

  const insights = useMemo(
    () =>
      buildInsights({
        data,
        students,
        columns,
        assessmentCategoryId: categories?.[0]?.id ?? null,
        targets,
        proficiency,
        scale,
      }),
    [data, students, columns, categories, targets, proficiency, scale]
  );

  const moreCount =
    (filter.category !== 'all' ? 1 : 0) +
    (filter.flag !== 'all' ? 1 : 0) +
    (filter.accommodation !== 'all' ? 1 : 0);
  const activeCount = activeFilterCount(filter);
  const hasMore = !!categories || flags.length > 0 || !privacy;

  const set = (patch: Partial<AnalysisFilter>) =>
    setFilter((f) => ({ ...f, ...patch }));
  const openStudent =
    onOpenStudent ?? ((uid: string) => set({ students: [uid], groups: [] }));
  const openAssignment =
    onAnalyze ?? ((sessionId: string) => set({ sessions: [sessionId] }));
  const grade = onGrade ?? openAssignment;
  const toggleIn = (list: string[], id: string, on: boolean): string[] =>
    on ? [...new Set([...list, id])] : list.filter((x) => x !== id);

  const onInsight = (i: GradebookInsight) => {
    if (i.studentUid) openStudent(i.studentUid);
    else if (i.targetId) set({ target: i.targetId });
    else if (i.sessionId) grade(i.sessionId);
  };

  // ANALYSIS.md D6: progress needs one Class; mixed subjects don't add up.
  const oneClass = !scope || scope.value !== 'all';
  const progressShown = oneClass && !layout.hidden.includes('progress');
  const progress = useMemo(
    () =>
      progressShown
        ? levelProgress(
            data,
            columns,
            students.map((s) => s.uid),
            shownTargets.map((t) => t.id),
            method,
            scale
          )
        : new Map(),
    [progressShown, data, columns, students, shownTargets, method, scale]
  );

  const exploreShown = !layout.hidden.includes('explore');
  const exploreRows = useMemo(
    () =>
      exploreShown
        ? explore({
            data,
            students,
            columns,
            metric,
            by,
            scale,
            proficiency,
            targets,
            categories: categories ?? [],
            groups: roster.groups,
            kindLabel: (k) => kinds.find((x) => x.id === k)?.label ?? k,
          })
        : [],
    [
      exploreShown,
      data,
      students,
      columns,
      metric,
      by,
      scale,
      proficiency,
      targets,
      categories,
      roster.groups,
      kinds,
    ]
  );

  const assignmentOptions = useMemo(
    () =>
      data.columns
        .filter((c) => !c.completionOnly)
        .map((c) => ({
          id: c.sessionId,
          label: c.title,
          anchor: tourFieldAttr(
            'analysis.filter-assignment',
            'analysis',
            c.sessionId
          ),
        })),
    [data.columns]
  );
  // Privacy keeps student names out of the picker; Student teams stay (D23).
  const peopleOptions = useMemo(
    () => [
      ...roster.groups.map((g) => ({
        id: `g:${g.id}`,
        label: g.name,
        anchor: tourFieldAttr(
          'analysis.filter-student',
          'analysis',
          `g:${g.id}`
        ),
      })),
      ...(privacy ? [] : data.students).map((s) => ({
        id: `s:${s.uid}`,
        label: s.name,
        anchor: tourFieldAttr(
          'analysis.filter-student',
          'analysis',
          `s:${s.uid}`
        ),
      })),
    ],
    [roster.groups, data.students, privacy]
  );
  const peoplePicked = [
    ...filter.groups.map((id) => `g:${id}`),
    ...filter.students.map((id) => `s:${id}`),
  ];
  const countText = (n: number, one: string, many: string) =>
    n === 1 ? one : `${n} ${many}`;
  const pickedTitle = (ids: string[], opts: { id: string; label: string }[]) =>
    opts.find((o) => o.id === ids[0])?.label ?? '';

  const visible = layout.order.filter(
    (id) => customize || !layout.hidden.includes(id)
  );
  const controls = (id: AnalysisCardId, n: number): React.ReactNode =>
    customize ? (
      <>
        <CardCtl
          label="Move up"
          anchor={tourFieldAttr('analysis.card-move', 'analysis', `${id}:up`)}
          disabled={n === 0}
          onClick={() => saveLayout(moveCard(layout, visible, id, -1))}
        >
          ↑
        </CardCtl>
        <CardCtl
          label="Move down"
          anchor={tourFieldAttr('analysis.card-move', 'analysis', `${id}:down`)}
          disabled={n === visible.length - 1}
          onClick={() => saveLayout(moveCard(layout, visible, id, 1))}
        >
          ↓
        </CardCtl>
        <CardCtl
          anchor={tourFieldAttr('analysis.card-hide', 'analysis', id)}
          onClick={() => saveLayout(toggleCard(layout, id))}
        >
          {layout.hidden.includes(id) ? 'Show' : 'Hide'}
        </CardCtl>
      </>
    ) : null;

  const standardsProps = {
    scale,
    targets: shownTargets,
    students,
    value: (u: string, t: string) => proficiency.get(u)?.get(t) ?? null,
    onSelectTarget: (target: string) => set({ target }),
    onSelectStudent: openStudent,
  };

  const card = (id: AnalysisCardId, n: number): React.ReactNode => {
    const shared = {
      controls: controls(id, n),
      dimmed: layout.hidden.includes(id),
    };
    switch (id) {
      case 'headline':
        return (
          <AnalysisCard {...shared} title="Headline numbers" wide>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
              <Kpi
                value={<Private>{formatPct(mean(overalls))}</Private>}
                label={data.overallPct ? 'Class average' : 'Average'}
              />
              <Kpi
                value={<Private>{formatPct(median(overalls))}</Private>}
                label="Median"
              />
              <Kpi
                value={<Private>{missingTotal}</Private>}
                label="Missing items"
              />
              <Kpi
                value={
                  <Private>
                    {students.length
                      ? `${Math.round((allTop / students.length) * 100)}%`
                      : '0%'}
                  </Private>
                }
                label={`${top} on every target`}
              />
            </div>
          </AnalysisCard>
        );
      case 'distribution':
        return (
          <AnalysisCard
            {...shared}
            title={
              data.overallPct
                ? 'Overall grade distribution'
                : 'Score distribution'
            }
          >
            <ScoreHistogram
              values={overalls.filter((v): v is number => v !== null)}
              scale={scale}
              ariaLabel={
                data.overallPct
                  ? 'Distribution of overall grades'
                  : 'Distribution of average scores'
              }
              height={280}
            />
          </AnalysisCard>
        );
      case 'reteach':
        return (
          <AnalysisCard {...shared} title="Reteach" wide>
            <ReteachList {...standardsProps} onSaveTeam={onSaveTeam} />
          </AnalysisCard>
        );
      case 'attention':
        return (
          <AnalysisCard {...shared} title="Needs attention">
            <InsightList insights={insights} onSelect={onInsight} />
          </AnalysisCard>
        );
      case 'heatmap':
        return (
          <AnalysisCard {...shared} title="Standards by student" wide>
            <StandardsTable {...standardsProps} />
          </AnalysisCard>
        );
      case 'levels':
        return (
          <AnalysisCard {...shared} title="Benchmarks by standard" wide>
            <LevelBars {...standardsProps} />
          </AnalysisCard>
        );
      case 'progress':
        return (
          <AnalysisCard {...shared} title="Progress over time" wide>
            {oneClass ? (
              <LevelProgress
                scale={scale}
                targets={shownTargets}
                progress={progress}
                onSelectTarget={standardsProps.onSelectTarget}
              />
            ) : (
              <div className="text-xs text-slate-500">
                Select a class to see progress over time.
              </div>
            )}
          </AnalysisCard>
        );
      case 'averages':
        return (
          <AnalysisCard
            {...shared}
            title="Assignment averages"
            aside={
              compare?.on ? (
                <span className="text-xs font-normal text-slate-500">
                  · light bar: {compare.label}
                </span>
              ) : null
            }
          >
            <BarList
              rows={columns.map((c) => ({
                id: c.sessionId,
                label: c.title,
                title: c.title,
                value: columnAverage(data, c, students),
                text: (
                  <Private>
                    {formatPct(columnAverage(data, c, students))}
                  </Private>
                ),
                compare: compare?.on
                  ? (compare.averages?.get(c.sessionId) ?? null)
                  : undefined,
              }))}
              compareLabel={compare?.label}
              onSelect={openAssignment}
              empty="No scored assignments."
            />
          </AnalysisCard>
        );
      case 'missing':
        return (
          <AnalysisCard {...shared} title="Missing work">
            <BarList
              rows={missingBy.map(({ s, cols }) => ({
                id: s.uid,
                label: <Private>{s.name}</Private>,
                value: null,
                detail: cols.map((c) => c.title).join(', '),
                text: (
                  <StatusBadge tone="danger" size="xs" uppercase={false}>
                    <Private>{cols.length}</Private>
                  </StatusBadge>
                ),
              }))}
              onSelect={openStudent}
              empty="No missing work."
            />
          </AnalysisCard>
        );
      case 'explore':
        return (
          <AnalysisCard
            {...shared}
            title="Explore"
            wide
            aside={
              <>
                <span className="flex-1" />
                <AnalysisSelect
                  aria-label="Metric"
                  {...tourAttr('gradebook.analysis.explore-metric')}
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as ExploreMetric)}
                  className="h-[30px] text-xs font-semibold"
                >
                  <option value="avg">Average score</option>
                  <option value="missing">Missing count</option>
                  <option value="top">% at {top}</option>
                </AnalysisSelect>
                <AnalysisSelect
                  aria-label="Group by"
                  {...tourAttr('gradebook.analysis.explore-group-by')}
                  value={by}
                  onChange={(e) => setBy(e.target.value as ExploreBy)}
                  className="h-[30px] text-xs font-semibold"
                >
                  <option value="assignment">by assignment</option>
                  <option value="kind">by activity type</option>
                  {categories && <option value="category">by category</option>}
                  <option value="target">by target</option>
                  <option value="group">by Student team</option>
                </AnalysisSelect>
              </>
            }
          >
            <BarList
              rows={exploreRows.map((r) => ({
                id: r.id,
                label: r.label,
                title: r.label,
                value: r.width,
                text: <Private>{r.text}</Private>,
              }))}
              empty="No data for this view."
            />
          </AnalysisCard>
        );
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {scope && (
          <AnalysisSelect
            aria-label="Class"
            {...tourAttr('analysis.filter-class')}
            value={scope.value}
            onChange={(e) => scope.onChange(e.target.value)}
            className={`${barSelect} font-semibold`}
          >
            {scope.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </AnalysisSelect>
        )}
        <ChecklistSelect
          label="Assignments"
          options={assignmentOptions}
          selected={filter.sessions}
          onToggle={(id, on) =>
            set({ sessions: toggleIn(filter.sessions, id, on) })
          }
          emptyText="All assignments"
          noMatchesText="No assignments match"
          summary={
            filter.sessions.length === 0
              ? undefined
              : countText(
                  filter.sessions.length,
                  pickedTitle(filter.sessions, assignmentOptions),
                  'assignments'
                )
          }
          className="h-9 max-w-[220px] text-[13px]"
          anchor={tourAttr('analysis.filter-assignments')}
          searchAnchor={tourAttr('analysis.filter-assignments-search')}
        />
        <ChecklistSelect
          label="Students"
          options={peopleOptions}
          selected={peoplePicked}
          onToggle={(id, on) => {
            const raw = id.slice(2);
            if (id.startsWith('g:'))
              set({ groups: toggleIn(filter.groups, raw, on) });
            else set({ students: toggleIn(filter.students, raw, on) });
          }}
          emptyText="All students"
          noMatchesText="No students match"
          summary={
            peoplePicked.length === 0
              ? undefined
              : countText(
                  peoplePicked.length,
                  pickedTitle(peoplePicked, peopleOptions) || '1 selected',
                  'selected'
                )
          }
          className="h-9 max-w-[220px] text-[13px]"
          anchor={tourAttr('gradebook.analysis.filter-group')}
          searchAnchor={tourAttr('analysis.filter-students-search')}
        />
        <AnalysisSelect
          aria-label="Learning target"
          {...tourAttr('gradebook.analysis.filter-target')}
          value={filter.target}
          onChange={(e) => set({ target: e.target.value })}
          className={`${barSelect} max-w-[220px]`}
        >
          <option value="all">All learning targets</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {targetName(t)}
            </option>
          ))}
        </AnalysisSelect>
        <AnalysisSelect
          aria-label="Activity type"
          {...tourAttr('gradebook.analysis.filter-activity-type')}
          value={filter.kind}
          onChange={(e) => set({ kind: e.target.value })}
          className={barSelect}
        >
          <option value="all">All activity types</option>
          {kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </AnalysisSelect>
        {periods.length > 0 && (
          <AnalysisSelect
            aria-label="Grading period"
            {...tourAttr('analysis.filter-period')}
            value={filter.period}
            onChange={(e) => set({ period: e.target.value })}
            className={barSelect}
          >
            <option value="all">All periods</option>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </AnalysisSelect>
        )}
        <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-600">
          <input
            type="date"
            aria-label="From"
            {...tourAttr('analysis.filter-from')}
            value={filter.from}
            max={filter.to || undefined}
            onChange={(e) => set({ from: e.target.value })}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px] text-slate-800"
          />
          <span aria-hidden>to</span>
          <input
            type="date"
            aria-label="To"
            {...tourAttr('analysis.filter-to')}
            value={filter.to}
            min={filter.from || undefined}
            onChange={(e) => set({ to: e.target.value })}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-[13px] text-slate-800"
          />
        </span>
        {hasMore && (
          <button
            ref={moreRef}
            type="button"
            aria-haspopup="true"
            aria-expanded={menuOpen}
            {...tourAttr('gradebook.analysis.filters')}
            onClick={() => setMenuOpen((o) => !o)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold shadow-xs ${menuOpen ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
          >
            More filters
            {moreCount > 0 && (
              <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand-blue-primary px-1 text-[11px] font-bold text-white">
                {moreCount}
              </span>
            )}
            <ChevronDown className="h-4 w-4" aria-hidden />
          </button>
        )}
        {activeCount > 0 && (
          <TextLinkButton
            onClick={() => setFilter(EMPTY_ANALYSIS_FILTER)}
            anchor={tourAttr('gradebook.analysis.clear-filters')}
            tone="brand"
            underline
          >
            Clear
          </TextLinkButton>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {scope && (
          <b className="hidden text-sm text-slate-900 print:inline">
            {scope.options.find((o) => o.id === scope.value)?.label}
          </b>
        )}
        {compare && (
          <span className="inline-flex items-center gap-2 text-[13px] text-slate-700 print:hidden">
            <Toggle
              size="xs"
              showLabels={false}
              checked={compare.on}
              onChange={compare.setOn}
              label={`Compare with ${compare.label}`}
              anchor={tourAttr('gradebook.analysis.compare')}
            />
            {compare.options && compare.options.length > 1 ? (
              <>
                <span>Compare with</span>
                <AnalysisSelect
                  aria-label="Class to compare"
                  {...tourAttr('gradebook.analysis.compare-class')}
                  value={compare.selectedId}
                  onChange={(e) => compare.onSelect?.(e.target.value)}
                  className="h-8 text-[13px]"
                >
                  {compare.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </AnalysisSelect>
              </>
            ) : (
              <button
                type="button"
                {...tourAttr('gradebook.analysis.compare-link')}
                onClick={() => compare.setOn(!compare.on)}
              >
                Compare with {compare.label}
              </button>
            )}
          </span>
        )}
        <span className="flex-1" />
        <span className="text-xs text-slate-500">
          {students.length} students · {columns.length} assignments
        </span>
        <span className="contents print:hidden">{actions}</span>
        <Button
          className="print:hidden"
          variant={customize ? 'secondary' : 'quiet'}
          size="sm"
          textCase="sentence"
          aria-pressed={customize}
          {...tourAttr('analysis.customize')}
          onClick={() => setCustomize((v) => !v)}
        >
          {customize ? 'Done' : 'Customize cards'}
        </Button>
      </div>

      <CellPopover
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchorRef={moreRef}
        className="w-[300px] p-4!"
      >
        <div className="flex flex-col gap-3.5">
          {categories && (
            <label className="flex flex-col gap-2">
              <FieldLabel>Category</FieldLabel>
              <AnalysisSelect
                wrapClassName="w-full"
                className={selectCls}
                value={filter.category}
                {...tourAttr('gradebook.analysis.filter-category')}
                onChange={(e) => set({ category: e.target.value })}
              >
                <option value="all">All</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </AnalysisSelect>
            </label>
          )}
          {flags.length > 0 && (
            <label className="flex flex-col gap-2">
              <FieldLabel>Flag</FieldLabel>
              <AnalysisSelect
                wrapClassName="w-full"
                className={selectCls}
                value={filter.flag}
                {...tourAttr('gradebook.analysis.filter-flag')}
                onChange={(e) => set({ flag: e.target.value })}
              >
                <option value="all">Any</option>
                {flags.map((f) => (
                  <option key={f.id} value={f.id}>
                    Has {f.name}
                  </option>
                ))}
              </AnalysisSelect>
            </label>
          )}
          {!privacy && (
            <label className="flex flex-col gap-2">
              <FieldLabel>Accommodations</FieldLabel>
              <AnalysisSelect
                wrapClassName="w-full"
                className={selectCls}
                title="Screen only. Never exported."
                {...tourAttr('gradebook.analysis.filter-accommodations')}
                value={filter.accommodation}
                onChange={(e) =>
                  set({
                    accommodation: e.target
                      .value as AnalysisFilter['accommodation'],
                  })
                }
              >
                <option value="all">Any</option>
                <option value="yes">With</option>
                <option value="no">Without</option>
              </AnalysisSelect>
            </label>
          )}
        </div>
      </CellPopover>

      <div className="grid grid-cols-12 gap-4">
        {visible.map((id, n) => (
          <React.Fragment key={id}>{card(id, n)}</React.Fragment>
        ))}
      </div>
    </div>
  );
};

const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SectionLabel
    as="span"
    size="xs"
    weight="semibold"
    tracking="wide"
    tone="strong"
    block={false}
  >
    {children}
  </SectionLabel>
);

const CardCtl: React.FC<{
  label?: string;
  disabled?: boolean;
  anchor: ReturnType<typeof tourFieldAttr>;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, disabled, anchor, onClick, children }) => (
  <Button
    {...anchor}
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    variant="outline"
    textCase="sentence"
    size="xs"
  >
    {children}
  </Button>
);
