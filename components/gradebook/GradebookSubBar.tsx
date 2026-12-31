import { Button } from '@/components/common/Button';
import React, { useRef, useState } from 'react';
import { ToggleRow } from '@/components/common/ToggleRow';
import { ChevronDown, CircleHelp, Download, Eye } from 'lucide-react';
import { CellPopover } from '@/components/admin/Organization/components/primitives';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { tourAttr } from '@/config/tourAnchors';
import { usePageFrame } from '@/hooks/usePageFrame';
import { useAuth } from '@/context/useAuth';
import { spaNavigate } from '@/utils/plcPath';
import { buildGradebookPath } from '@/utils/gradebookPath';
import {
  GRADEBOOK_KINDS,
  type GradebookSort,
} from '@/functions/src/shared/gradebookCore';
import { flagChipClasses } from '@/utils/gradebook/gradebookModel';
import { useGradebook } from './GradebookContext';
import { GRADEBOOK_KIND_META } from './kindMeta';
import { GradebookSettingsButton } from './settings/GradebookSettingsModal';
import { GradebookExportMenu } from './export/GradebookExportMenu';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

type Menu = 'view' | 'filter' | 'help' | null;

const iconBtn = (pressed: boolean) =>
  `grid h-[34px] w-[34px] place-items-center rounded-lg ${
    pressed
      ? 'bg-brand-blue-lighter text-brand-blue-primary'
      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
  }`;
const menuBtn = (open: boolean) =>
  `inline-flex h-[34px] items-center gap-1.5 rounded-lg border px-3.5 text-[13px] font-semibold ${
    open
      ? 'border-brand-blue-primary/40 bg-brand-blue-lighter text-brand-blue-primary'
      : 'border-transparent text-slate-600 hover:bg-slate-100'
  }`;

const Label: React.FC<{ children: React.ReactNode; htmlFor?: string }> = ({
  children,
  htmlFor,
}) => (
  <SectionLabel
    size="xs"
    weight="semibold"
    tracking="wide"
    tone="strong"
    htmlFor={htmlFor}
  >
    {children}
  </SectionLabel>
);

const sortValue = (s: GradebookSort): string =>
  s.ref ? `${s.key}:${s.ref}` : s.key;

export const GradebookSubBar: React.FC<{
  onGrid: boolean;
  tabs?: React.ReactNode;
}> = ({ onGrid, tabs = null }) => {
  const framed = usePageFrame();
  const gb = useGradebook();
  const writingEnabled = useAuth().canAccessWidget('writing');
  const {
    rosters,
    rosterId,
    periods,
    periodId,
    setPeriodId,
    view,
    setView,
    filters,
    setFilters,
    settings,
    privacy,
    setPrivacy,
    allColumns,
    roster,
  } = gb;
  const [menu, setMenu] = useState<Menu>(null);
  const viewRef = useRef<HTMLButtonElement>(null);
  const filterRef = useRef<HTMLButtonElement>(null);
  const helpRef = useRef<HTMLButtonElement>(null);
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  const toggle = (m: Menu) => setMenu((cur) => (cur === m ? null : m));
  const close = () => setMenu(null);

  const hiddenColumns = allColumns.filter((c) => c.hidden);
  const activeFilters =
    (filters.categoryId ? 1 : 0) +
    (filters.kind ? 1 : 0) +
    (filters.needsGrading ? 1 : 0) +
    (hiddenColumns.length ? 1 : 0);
  const liveFlags = settings.flags.filter((f) => f.visibility !== 'off');
  const groups = roster.groups ?? [];

  const onSortChange = (v: string) => {
    if (v === 'last' || v === 'first') {
      setView({ sort: { key: v, dir: 'asc', ref: null } });
      return;
    }
    const [key, ref] = v.split(':');
    setView({
      sort: {
        key: key as GradebookSort['key'],
        dir: key === 'group' ? 'asc' : 'desc',
        ref: ref ?? null,
      },
    });
  };

  return (
    <div
      className={`flex shrink-0 flex-wrap items-center gap-2 px-4 ${framed ? 'pb-4 pt-5 md:px-8' : 'min-h-[52px] border-b border-slate-200 bg-white py-2 md:px-6'}`}
    >
      <Select
        aria-label="Class"
        anchor={tourAttr('gradebook.class-select')}
        value={rosterId}
        onChange={(value) => spaNavigate(buildGradebookPath(value))}
        className="w-auto"
      >
        {rosters.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </Select>
      <Select
        aria-label="Grading period"
        anchor={tourAttr('gradebook.period-select')}
        value={periodId ?? 'all'}
        onChange={(value) => setPeriodId(value === 'all' ? null : value)}
        className="w-auto"
      >
        {periods.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
        <option value="all">All periods</option>
      </Select>
      {tabs}
      <span className="flex-1" />
      {onGrid && (
        <>
          <button
            ref={viewRef}
            type="button"
            {...tourAttr('gradebook.view-menu')}
            className={menuBtn(menu === 'view')}
            aria-haspopup="true"
            aria-expanded={menu === 'view'}
            onClick={() => toggle('view')}
          >
            View
            <ChevronDown className="h-4 w-4" aria-hidden />
          </button>
          <button
            ref={filterRef}
            type="button"
            {...tourAttr('gradebook.filter-menu')}
            className={menuBtn(menu === 'filter')}
            aria-haspopup="true"
            aria-expanded={menu === 'filter'}
            onClick={() => toggle('filter')}
          >
            Filter
            {activeFilters > 0 && (
              <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand-blue-primary px-1.5 text-[11px] font-bold text-white">
                {activeFilters}
              </span>
            )}
            <ChevronDown className="h-4 w-4" aria-hidden />
          </button>
          <span
            className={`mx-1 h-5 w-px bg-slate-200 ${framed ? 'hidden md:block' : ''}`}
            aria-hidden
          />
        </>
      )}
      <button
        type="button"
        className={iconBtn(privacy)}
        aria-pressed={privacy}
        aria-label="Privacy blur"
        {...tourAttr('gradebook.privacy')}
        title="Privacy blur (P)"
        onClick={() => setPrivacy(!privacy)}
      >
        <Eye className="h-[18px] w-[18px]" aria-hidden />
      </button>
      <button
        type="button"
        className={iconBtn(exportAnchor !== null)}
        aria-label="Export"
        {...tourAttr('gradebook.export')}
        title="Export"
        onClick={(e) => {
          const el = e.currentTarget;
          setExportAnchor((cur) => (cur ? null : el));
        }}
      >
        <Download className="h-[18px] w-[18px]" aria-hidden />
      </button>
      <GradebookSettingsButton
        classes={rosters.map((r) => ({ id: r.id, name: r.name }))}
        currentClassId={rosterId}
        className={iconBtn(false)}
      />
      <button
        ref={helpRef}
        type="button"
        className={iconBtn(menu === 'help')}
        aria-label="Help and shortcuts"
        {...tourAttr('gradebook.help')}
        title="Help and shortcuts"
        aria-expanded={menu === 'help'}
        onClick={() => toggle('help')}
      >
        <CircleHelp className="h-[18px] w-[18px]" aria-hidden />
      </button>

      <CellPopover
        open={menu === 'view'}
        onClose={close}
        anchorRef={viewRef}
        className="w-[300px] p-4!"
      >
        <div className="flex flex-col gap-4">
          <div>
            <Label>Scores</Label>
            <div className="flex flex-col gap-2.5">
              <SegmentedControl
                role="radiogroup"
                ariaLabel="Scores"
                anchor={tourAttr('gradebook.view.scores-format')}
                value={view.cellFormat}
                onChange={(v) => setView({ cellFormat: v })}
                options={[
                  { value: 'percent', label: 'Percent' },
                  { value: 'points', label: 'Points' },
                ]}
              />
              <ToggleRow
                layout="inline"
                flush
                labelAfter
                size="xs"
                showLabels={false}
                labelClassName="text-[13px] text-slate-600"
                checked={view.tint}
                onChange={(on) => setView({ tint: on })}
                label="Proficiency colors"
                anchor={tourAttr('gradebook.view.proficiency-colors')}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="gb-names">Names</Label>
            <Select
              id="gb-names"
              anchor={tourAttr('gradebook.view.names')}
              value={view.nameFormat}
              onChange={(value) => setView({ nameFormat: value })}
            >
              <option value="last-first">Last, First</option>
              <option value="first-last">First Last</option>
              <option value="last-only">Last only</option>
              <option value="first-only">First only</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="gb-sort">Sort rows</Label>
            <Select
              id="gb-sort"
              anchor={tourAttr('gradebook.view.sort')}
              value={sortValue(view.sort)}
              onChange={(value) => onSortChange(value)}
            >
              <option value="last">Last name</option>
              <option value="first">First name</option>
              <option value="overall">Overall</option>
              <option value="missing">Missing count</option>
              {view.sort.key === 'column' && view.sort.ref && (
                <option value={`column:${view.sort.ref}`}>
                  {allColumns.find((c) => c.sessionId === view.sort.ref)
                    ?.title ?? 'Assignment'}
                </option>
              )}
              {liveFlags.length > 0 && (
                <optgroup label="Flag">
                  {liveFlags.map((f) => (
                    <option key={f.id} value={`flag:${f.id}`}>
                      {f.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {groups.length > 0 && (
                <optgroup label="Group">
                  {groups.map((g) => (
                    <option key={g.id} value={`group:${g.id}`}>
                      {g.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </div>
        </div>
      </CellPopover>

      <CellPopover
        open={menu === 'filter'}
        onClose={close}
        anchorRef={filterRef}
        className="w-[300px] p-4!"
      >
        <div className="flex flex-col gap-4">
          <div>
            <Label htmlFor="gb-fcat">Category</Label>
            <Select
              id="gb-fcat"
              anchor={tourAttr('gradebook.filter.category')}
              value={filters.categoryId ?? 'all'}
              onChange={(value) =>
                setFilters({
                  categoryId: value === 'all' ? null : value,
                })
              }
            >
              <option value="all">All</option>
              {settings.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="gb-fkind">Activity type</Label>
            <Select
              id="gb-fkind"
              anchor={tourAttr('gradebook.filter.activity-type')}
              value={filters.kind ?? 'all'}
              onChange={(value) =>
                setFilters({
                  kind: value === 'all' ? null : value,
                })
              }
            >
              <option value="all">All</option>
              {GRADEBOOK_KINDS.filter(
                (k) => k !== 'writing' || writingEnabled
              ).map((k) => (
                <option key={k} value={k}>
                  {GRADEBOOK_KIND_META[k].label}
                </option>
              ))}
            </Select>
          </div>
          <ToggleRow
            layout="inline"
            flush
            labelAfter
            size="xs"
            showLabels={false}
            labelClassName="text-[13px] text-slate-600"
            checked={filters.needsGrading}
            onChange={(on) => setFilters({ needsGrading: on })}
            label="Only columns with ungraded work"
            anchor={tourAttr('gradebook.filter.needs-grading')}
          />
          {hiddenColumns.length > 0 && (
            <div>
              <Label>Hidden columns</Label>
              <ul className="mb-2 text-xs text-slate-700">
                {hiddenColumns.map((c) => (
                  <li key={c.sessionId}>{c.title}</li>
                ))}
              </ul>
              <Button
                type="button"
                {...tourAttr('gradebook.filter.show-hidden')}
                variant="quiet"
                textCase="sentence"
                size="sm"
                className="h-8"
                onClick={() => {
                  for (const c of hiddenColumns) {
                    void gb.updateColumn(c.sessionId, {
                      hiddenInRosterIds: (
                        c.config?.hiddenInRosterIds ?? []
                      ).filter((id) => id !== rosterId),
                    });
                  }
                }}
              >
                Show all
              </Button>
            </div>
          )}
        </div>
      </CellPopover>

      <CellPopover
        open={menu === 'help'}
        onClose={close}
        anchorRef={helpRef}
        className="w-[320px] p-4!"
      >
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-[13px] text-slate-700">
          {[
            ['Arrows', 'Move between cells'],
            ['0–9', 'Start typing a score'],
            ['Enter', 'Open the cell'],
            [liveFlags.map((f) => f.key).join(' '), 'Toggle a flag'],
            ['Ctrl+Z', 'Undo'],
            ['P', 'Privacy blur'],
          ].map(([k, v]) => (
            <React.Fragment key={v}>
              <dt>
                <kbd className="rounded-sm border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-xs font-semibold text-slate-700">
                  {k}
                </kbd>
              </dt>
              <dd>{v}</dd>
            </React.Fragment>
          ))}
        </dl>
        <dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 border-t border-slate-100 pt-3 text-[13px] text-slate-700">
          <dt className="italic underline decoration-dotted decoration-amber-600 underline-offset-[3px]">
            85%
          </dt>
          <dd>Not published yet</dd>
          <dt className="grid place-items-center">
            <span className="h-[7px] w-[7px] rounded-full bg-amber-600" />
          </dt>
          <dd>Column has unpublished scores</dd>
          <dt>
            <span
              className={`grid h-4 min-w-4 place-items-center rounded-sm px-[3px] text-[9.5px] font-bold ${flagChipClasses('rose', true)}`}
            >
              M
            </span>
          </dt>
          <dd>Flag applied automatically</dd>
          <dt>
            <span
              className={`grid h-4 min-w-4 place-items-center rounded-sm px-[3px] text-[9.5px] font-bold ${flagChipClasses('rose', false)}`}
            >
              M+
            </span>
          </dt>
          <dd>More than one flag</dd>
        </dl>
      </CellPopover>

      {exportAnchor && (
        <GradebookExportMenu
          anchor={exportAnchor}
          onClose={() => setExportAnchor(null)}
        />
      )}
    </div>
  );
};
