import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { TurnInMap } from '@/hooks/useStudentTurnIns';
import {
  completedItems,
  recentResults,
  upNextRows,
  type DoneItem,
  type LandingPartition,
} from '@/utils/studentLanding';
import {
  DoneRow,
  EmptyBox,
  ListBox,
  LiveBanner,
  ResourceRow,
  WorkRow,
} from './LandingRows';
import type { LandingClass } from './types';
import { LandingResultsContext } from './resultsContext';
import { tourAttr } from '@/config/tourAnchors';

interface LandingOverviewProps {
  partition: LandingPartition;
  classOf: (a: AssignmentSummary) => LandingClass | undefined;
  firstName: string | null;
  nowMs: number;
  pseudonymUid: string | null;
  checks: TurnInMap;
  onLockedClick: (a: AssignmentSummary) => void;
  onOpenGradeOnly: (item: DoneItem) => void;
}

const greetingFor = (hour: number): string =>
  hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

const SEE_ALL_ROOM = 32;

const scrollerOf = (el: HTMLElement): HTMLElement | null => {
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
};

/** How many Up next rows fit above the bottom of the page's scroller; null until measured. */
const useRowsThatFit = (
  listRef: React.RefObject<HTMLDivElement | null>,
  workCount: number
): number | null => {
  const [fit, setFit] = useState<number | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const scroller = list && scrollerOf(list);
    if (!scroller || !list || typeof ResizeObserver === 'undefined') return;
    // Room where every row was rendered and did not fit; stops growing back into it.
    let tooSmallAt = -1;
    const measure = () => {
      const rows = list.querySelectorAll(':scope > ul > li');
      if (!rows.length) return;
      let height = 0;
      rows.forEach((r) => (height += r.getBoundingClientRect().height));
      const rowHeight = height / rows.length;
      if (rowHeight <= 0) return;
      const all = rows.length >= workCount;
      const box = scroller.getBoundingClientRect();
      const top =
        list.getBoundingClientRect().top - box.top + scroller.scrollTop;
      const pad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      const room = scroller.clientHeight - pad - top;
      const fitsAll = all
        ? height <= room
        : room > tooSmallAt && rowHeight * workCount <= room;
      if (all && !fitsAll) tooSmallAt = Math.max(tooSmallAt, room);
      const next = fitsAll
        ? workCount
        : Math.min(
            workCount - 1,
            Math.max(0, Math.floor((room - SEE_ALL_ROOM) / rowHeight))
          );
      setFit((prev) => (prev === next ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (scroller.firstElementChild)
      observer.observe(scroller.firstElementChild);
    return () => observer.disconnect();
  }, [listRef, workCount]);
  return fit;
};

/** D19: Live only when something is live, then Up next across classes. */
export const LandingOverview: React.FC<LandingOverviewProps> = ({
  partition: p,
  classOf,
  firstName,
  nowMs,
  pseudonymUid,
  checks,
  onLockedClick,
  onOpenGradeOnly,
}) => {
  const [seeAll, setSeeAll] = useState(false);
  const [seeAllResults, setSeeAllResults] = useState(false);
  const results = useContext(LandingResultsContext);
  const [seeAllRes, setSeeAllRes] = useState(false);
  const resShown = seeAllRes ? p.resources : p.resources.slice(0, 3);
  const now = new Date(nowMs);
  const listRef = useRef<HTMLDivElement>(null);
  const fit = useRowsThatFit(listRef, p.work.length);
  const roomy = fit !== null && fit >= p.work.length;
  const pinned = upNextRows(p.work, nowMs, 0).shown.length;
  const { shown: firstRows, total } = upNextRows(
    p.work,
    nowMs,
    fit === null ? undefined : Math.max(3, fit - pinned)
  );
  const shown = seeAll || roomy ? p.work : firstRows;
  // A row already showing View results on Up next doesn't repeat under Results.
  const onUpNext = new Set(
    results?.row ? shown.map((r) => r.assignment.compositeId) : []
  );
  const resultRows = results?.section
    ? recentResults(p, checks, nowMs).filter(
        (r) => !onUpNext.has(r.assignment.compositeId)
      )
    : [];
  const resultsShown = seeAllResults ? resultRows : resultRows.slice(0, 3);
  const greeting = greetingFor(now.getHours());
  return (
    <>
      <div>
        <p className="text-sm text-slate-500">
          {now.toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {firstName ? `${greeting}, ${firstName}` : greeting}
        </h1>
      </div>
      <div className="mt-5 flex flex-col gap-4">
        <LiveBanner rows={p.live} classNameOf={(a) => classOf(a)?.name} />
        <section
          aria-labelledby="landing-up-next"
          className="flex flex-col gap-2"
        >
          <h2
            id="landing-up-next"
            className="text-sm font-semibold text-slate-500"
          >
            Up next
          </h2>
          {shown.length ? (
            <div ref={listRef}>
              <ListBox>
                {shown.map((row) => (
                  <WorkRow
                    key={row.assignment.compositeId}
                    row={row}
                    nowMs={nowMs}
                    pseudonymUid={pseudonymUid}
                    cls={classOf(row.assignment)}
                  />
                ))}
              </ListBox>
            </div>
          ) : (
            <EmptyBox text="You're all caught up." />
          )}
          {!roomy && (seeAll || total > firstRows.length) && (
            <button
              type="button"
              onClick={() => setSeeAll((v) => !v)}
              {...tourAttr('student.assignments.see-all')}
              className="relative touch-target-expand self-start rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
            >
              {seeAll ? 'Show less' : `See all ${total} assignments`}
            </button>
          )}
        </section>
        {resultRows.length > 0 && (
          <section
            aria-labelledby="landing-results"
            className="flex flex-col gap-2"
          >
            <h2
              id="landing-results"
              className="text-sm font-semibold text-slate-500"
            >
              Results
            </h2>
            <ListBox>
              {completedItems(resultsShown).map((item) => {
                const cls = item.row && classOf(item.row.assignment);
                return (
                  <DoneRow
                    key={item.key}
                    item={item}
                    check={checks[item.key]}
                    nowMs={nowMs}
                    teachers={cls?.teachers ?? ''}
                    cls={cls}
                    onLockedClick={onLockedClick}
                    onOpenGradeOnly={onOpenGradeOnly}
                  />
                );
              })}
            </ListBox>
            {resultRows.length > 3 && (
              <button
                type="button"
                onClick={() => setSeeAllResults((v) => !v)}
                {...tourAttr('student.assignments.see-all-results')}
                className="relative touch-target-expand self-start rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
              >
                {seeAllResults
                  ? 'Show less'
                  : `See all ${resultRows.length} results`}
              </button>
            )}
          </section>
        )}
        {p.resources.length > 0 && (
          <section
            aria-labelledby="landing-resources"
            className="flex flex-col gap-2"
          >
            <h2
              id="landing-resources"
              className="text-sm font-semibold text-slate-500"
            >
              Resources
            </h2>
            <ListBox>
              {resShown.map((row) => (
                <ResourceRow
                  key={row.assignment.compositeId}
                  row={row}
                  nowMs={nowMs}
                  cls={classOf(row.assignment)}
                />
              ))}
            </ListBox>
            {p.resources.length > 3 && (
              <button
                type="button"
                onClick={() => setSeeAllRes((v) => !v)}
                {...tourAttr('student.assignments.see-all-resources')}
                className="relative touch-target-expand self-start rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
              >
                {seeAllRes
                  ? 'Show less'
                  : `See all ${p.resources.length} resources`}
              </button>
            )}
          </section>
        )}
      </div>
    </>
  );
};
