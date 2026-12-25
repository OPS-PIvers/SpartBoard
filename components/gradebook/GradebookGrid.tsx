import React, { useLayoutEffect, useRef, useState } from 'react';
import { average, columnHeaderTitles } from '@/utils/gradebook/gradebookModel';
import { spaNavigate } from '@/utils/plcPath';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { buildGradebookPath } from '@/utils/gradebookPath';
import { useGradebook, type GradebookColumn } from './GradebookContext';
import { GradebookCellContent } from './GradebookCellContent';
import { bandTint, cellAnchorId, cellAriaLabel } from './cellFormat';
import { GRADEBOOK_KIND_META } from './kindMeta';
import { Private } from './Private';
import { GradebookPopovers } from './GradebookPopovers';

interface Focus {
  sessionId: string;
  uid: string;
}

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

const HATCH =
  'bg-[repeating-linear-gradient(135deg,rgb(100_116_139/0.16)_0_6px,transparent_6px_12px)]';

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export const GradebookGrid: React.FC = () => {
  const gb = useGradebook();
  const {
    rosterId,
    students,
    columns,
    getCell,
    overall,
    view,
    setView,
    settings,
    scale,
    popover,
    openCell,
    openHeader,
    marks,
  } = gb;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [hoverCol, setHoverCol] = useState<string | null>(null);

  const scrolledFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el || columns.length === 0 || scrolledFor.current === rosterId) return;
    scrolledFor.current = rosterId;
    el.scrollLeft = el.scrollWidth;
  }, [rosterId, columns.length]);

  const focusCell = (next: Focus) => {
    setFocus(next);
    const el = wrapRef.current?.querySelector<HTMLElement>(
      `[data-gb-cell="${CSS.escape(cellAnchorId(next.sessionId, next.uid))}"]`
    );
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const active =
    focus &&
    columns.some((c) => c.sessionId === focus.sessionId) &&
    students.some((s) => s.uid === focus.uid)
      ? focus
      : columns.length && students.length
        ? {
            sessionId: columns[columns.length - 1].sessionId,
            uid: students[0].uid,
          }
        : null;

  const move = (dRow: number, dCol: number) => {
    if (!active) return;
    const r = students.findIndex((s) => s.uid === active.uid);
    const c = columns.findIndex((x) => x.sessionId === active.sessionId);
    const nr = Math.min(students.length - 1, Math.max(0, r + dRow));
    const nc = Math.min(columns.length - 1, Math.max(0, c + dCol));
    focusCell({ sessionId: columns[nc].sessionId, uid: students[nr].uid });
  };

  const flagByKey = new Map(
    settings.flags
      .filter((f) => f.visibility !== 'off')
      .map((f) => [f.key.toUpperCase(), f.id])
  );

  const onGridKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (!target.dataset?.gbCell || isTyping(target) || !active) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    if (arrows[e.key]) {
      e.preventDefault();
      move(...arrows[e.key]);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      openCell(active.sessionId, active.uid);
      return;
    }
    if (/^[0-9.]$/.test(e.key)) {
      e.preventDefault();
      openCell(active.sessionId, active.uid, e.key);
      return;
    }
    const flagId = flagByKey.get(e.key.toUpperCase());
    if (flagId && e.key.length === 1) {
      e.preventDefault();
      void marks.toggleFlag(active.sessionId, active.uid, flagId);
    }
  };

  const onPopoverClose = (reason?: 'enter') => {
    const p = popover;
    gb.closePopover();
    if (p?.type !== 'cell') return;
    const r = students.findIndex((s) => s.uid === p.studentUid);
    const next = reason === 'enter' ? students[r + 1] : undefined;
    focusCell({ sessionId: p.sessionId, uid: next?.uid ?? p.studentUid });
  };

  const sortName = () => {
    const s = view.sort;
    if (s.key === 'last' || s.key === 'first') {
      setView({
        sort: { key: s.key, dir: s.dir === 'asc' ? 'desc' : 'asc', ref: null },
      });
    } else {
      setView({ sort: { key: 'last', dir: 'asc', ref: null } });
    }
  };
  const sortOverall = () => {
    const s = view.sort;
    setView({
      sort: {
        key: 'overall',
        dir: s.key === 'overall' && s.dir === 'desc' ? 'asc' : 'desc',
        ref: null,
      },
    });
  };

  const nameSorted = view.sort.key === 'last' || view.sort.key === 'first';
  const colAverage = (c: GradebookColumn): string => {
    if (c.completionOnly) {
      const n = students.filter(
        (s) => getCell(c.sessionId, s.uid).final.status === 'complete'
      ).length;
      return `${n}/${students.length}`;
    }
    const avg = average(
      students.map((s) => {
        const f = getCell(c.sessionId, s.uid).final;
        return f.status === 'scored' && f.counts ? f.pct : null;
      })
    );
    return avg === null ? '–' : `${Math.round(avg)}%`;
  };
  const headerTitles = columnHeaderTitles(columns);
  const classOverall = average(students.map((s) => overall(s.uid).pct));

  const td = 'border-b border-r border-slate-100 p-0';
  const hd = 'border-b border-r border-white/10 p-0';
  const litCol = (id: string) =>
    id === hoverCol || id === focus?.sessionId || id === popover?.sessionId;
  const stickyName =
    'sticky left-0 w-[200px] min-w-[200px] max-w-[200px] text-left';
  const stickyOverall =
    'sticky left-[200px] w-[88px] min-w-[88px] border-r-slate-200 shadow-[4px_0_6px_-4px_rgba(29,42,93,.12)]';

  return (
    <div
      ref={wrapRef}
      className="min-h-0 flex-1 scroll-pb-12 scroll-pl-[288px] scroll-pt-24 overflow-auto rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(29,42,93,.06),0_1px_3px_rgba(29,42,93,.08)]"
      onKeyDown={onGridKeyDown}
    >
      <table
        className="min-w-full border-separate border-spacing-0 tabular-nums"
        onMouseOver={(e) => {
          const col =
            (e.target as HTMLElement)
              .closest('[data-gb-col]')
              ?.getAttribute('data-gb-col') ?? null;
          if (col !== hoverCol) setHoverCol(col);
        }}
        onMouseLeave={() => setHoverCol(null)}
      >
        <thead>
          <tr>
            <th
              className={`${hd} ${stickyName} sticky top-0 z-30 bg-brand-blue-primary align-bottom`}
            >
              <button
                type="button"
                onClick={sortName}
                {...tourAttr('gradebook.grid.sort-student')}
                className="inline-flex items-center gap-1 px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-200 hover:text-white"
                title="Sort by name"
              >
                Student
                {nameSorted && (
                  <small className="font-semibold normal-case text-slate-300">
                    {view.sort.dir === 'asc' ? 'A–Z' : 'Z–A'}
                  </small>
                )}
              </button>
            </th>
            <th
              className={`${hd} ${stickyOverall} sticky top-0 z-30 border-r-white/20 bg-brand-blue-primary align-bottom`}
            >
              <button
                type="button"
                onClick={sortOverall}
                {...tourAttr('gradebook.grid.sort-overall')}
                className="w-full px-2 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-200 hover:text-white"
                title="Sort by overall"
              >
                Overall
                {view.sort.key === 'overall' &&
                  (view.sort.dir === 'desc' ? ' ↓' : ' ↑')}
              </button>
            </th>
            {columns.map((c) => {
              const open =
                popover?.type === 'header' && popover.sessionId === c.sessionId;
              return (
                <th
                  key={c.sessionId}
                  data-gb-col={c.sessionId}
                  className={`${hd} sticky top-0 z-20 align-bottom ${
                    litCol(c.sessionId)
                      ? 'bg-brand-blue-dark'
                      : 'bg-brand-blue-primary'
                  }`}
                >
                  <button
                    type="button"
                    data-gb-head={c.sessionId}
                    {...tourFieldAttr(
                      'gradebook.grid.column-header',
                      'gradebook',
                      c.sessionId
                    )}
                    onClick={() => openHeader(c.sessionId)}
                    aria-expanded={open}
                    aria-haspopup="dialog"
                    className="flex w-28 flex-col gap-1 px-2.5 py-2.5 text-left"
                  >
                    <span className="flex min-h-[18px] items-center gap-1.5">
                      <span
                        className="rounded-full bg-white/15 px-1.5 py-px text-[10px] font-bold tracking-wide text-white"
                        title={GRADEBOOK_KIND_META[c.kind].label}
                      >
                        {GRADEBOOK_KIND_META[c.kind].letter}
                      </span>
                      {c.hasUnpublished && (
                        <span
                          className="h-[7px] w-[7px] rounded-full bg-amber-400"
                          title="Not published"
                        />
                      )}
                    </span>
                    <span className="-mr-1.5 line-clamp-2 break-words text-[12.5px] font-semibold leading-tight text-white text-balance">
                      {headerTitles.get(c.sessionId) ?? c.title}
                    </span>
                    <span className="text-[11px] font-normal text-white/75">
                      {c.dueAt ? dateFmt.format(c.dueAt) : ' '}
                    </span>
                  </button>
                </th>
              );
            })}
            <td
              aria-hidden
              data-gb-spare
              className="sticky top-0 z-20 w-full border-b border-white/10 bg-brand-blue-primary p-0"
            />
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => {
            const o = overall(s.uid);
            const rowBg = `${i % 2 ? 'bg-slate-100' : 'bg-white'} group-hover:bg-brand-blue-lighter`;
            const tint = view.tint ? bandTint(o.pct, scale) : '';
            return (
              <tr key={s.uid} className="group">
                <th
                  scope="row"
                  className={`${td} ${rowBg} ${stickyName} z-10 px-3.5 py-1 font-normal`}
                >
                  <button
                    type="button"
                    {...tourFieldAttr(
                      'gradebook.grid.student-name',
                      'gradebook',
                      `row-${i + 1}`
                    )}
                    onClick={() =>
                      spaNavigate(
                        buildGradebookPath(rosterId, 'student', s.uid)
                      )
                    }
                    className="block max-w-full truncate text-left text-sm font-medium text-slate-800 hover:text-brand-blue-primary hover:underline"
                  >
                    <Private>{s.displayName}</Private>
                  </button>
                  {s.missing > 0 && (
                    <span className="block text-[11px] font-medium text-brand-red-primary">
                      {s.missing} missing
                    </span>
                  )}
                </th>
                <td
                  className={`${td} ${rowBg} ${stickyOverall} z-10 text-center text-sm font-bold text-slate-900`}
                >
                  <Private className={tint}>
                    {o.pct === null ? '–' : `${o.pct.toFixed(1)}%`}
                  </Private>
                </td>
                {columns.map((c, columnIndex) => {
                  const cell = getCell(c.sessionId, s.uid);
                  const isActive =
                    active?.sessionId === c.sessionId && active.uid === s.uid;
                  const na = cell.final.status === 'not-assigned';
                  return (
                    <td
                      key={c.sessionId}
                      data-gb-col={c.sessionId}
                      className={`${td} ${
                        litCol(c.sessionId) ? 'bg-[#dde3f5]' : rowBg
                      }`}
                    >
                      <button
                        type="button"
                        data-gb-cell={cellAnchorId(c.sessionId, s.uid)}
                        {...tourFieldAttr(
                          'gradebook.grid.cell',
                          'gradebook',
                          `row-${i + 1}-item-${columnIndex + 1}`
                        )}
                        tabIndex={isActive ? 0 : -1}
                        onClick={() => {
                          setFocus({ sessionId: c.sessionId, uid: s.uid });
                          openCell(c.sessionId, s.uid);
                        }}
                        onFocus={() =>
                          setFocus({ sessionId: c.sessionId, uid: s.uid })
                        }
                        aria-label={cellAriaLabel(
                          s.displayName,
                          c,
                          cell,
                          view.cellFormat
                        )}
                        title={na ? 'Not assigned' : undefined}
                        className={`relative grid h-[46px] w-28 place-items-center text-sm font-medium text-slate-800 hover:shadow-[inset_0_0_0_2px_var(--color-slate-200)] focus:outline-hidden focus:shadow-[inset_0_0_0_2px_var(--color-brand-blue-primary)] ${
                          na ? HATCH : ''
                        }`}
                      >
                        {!na && <GradebookCellContent cell={cell} column={c} />}
                      </button>
                    </td>
                  );
                })}
                <td
                  aria-hidden
                  data-gb-spare
                  className={`border-b border-slate-100 p-0 ${rowBg}`}
                />
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="text-xs font-semibold text-slate-600">
            <th
              scope="row"
              className={`${stickyName} sticky bottom-0 z-30 border-t border-slate-300 bg-slate-200 px-3.5 py-2.5`}
            >
              Class average
            </th>
            <td
              className={`${stickyOverall} sticky bottom-0 z-30 border-t border-slate-300 bg-slate-200 py-2.5 text-center`}
            >
              <Private>
                {classOverall === null ? '–' : `${Math.round(classOverall)}%`}
              </Private>
            </td>
            {columns.map((c) => (
              <td
                key={c.sessionId}
                data-gb-col={c.sessionId}
                className={`sticky bottom-0 z-20 border-r border-t border-slate-200 border-t-slate-300 py-2.5 text-center ${
                  litCol(c.sessionId) ? 'bg-[#c9d1ec]' : 'bg-slate-200'
                }`}
              >
                <Private>{colAverage(c)}</Private>
              </td>
            ))}
            <td
              aria-hidden
              data-gb-spare
              className="sticky bottom-0 z-20 border-t border-slate-300 bg-slate-200 p-0"
            />
          </tr>
        </tfoot>
      </table>
      <GradebookPopovers onCellClose={onPopoverClose} />
    </div>
  );
};
