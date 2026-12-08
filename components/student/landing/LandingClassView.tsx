import { SegmentedControl } from '@/components/common/SegmentedControl';
import React from 'react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { StudentGradesState } from '@/hooks/useStudentGrades';
import type { TurnInMap } from '@/hooks/useStudentTurnIns';
import type { SeenMarks } from '@/utils/gradebook/studentGrades';
import {
  completedItems,
  type DoneItem,
  type LandingPartition,
} from '@/utils/studentLanding';
import { LandingGradebook } from './LandingGradebook';
import {
  DoneRow,
  EmptyBox,
  ListBox,
  LiveBanner,
  ResourceRow,
  WorkRow,
} from './LandingRows';
import type { LandingClass, LandingTab } from './types';
import { landingTabs, panelId, tabId } from './tabs';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

interface LandingClassViewProps {
  cls: LandingClass;
  partition: LandingPartition;
  checks: TurnInMap;
  tab: LandingTab;
  onTabChange: (tab: LandingTab) => void;
  gradesEnabled: boolean;
  /** This class's grades, when the student gradebook is on. */
  grades?: StudentGradesState;
  initialSeen?: SeenMarks;
  /** Rows on the Completed or Gradebook tab. */
  doneCount: number;
  nowMs: number;
  pseudonymUid: string | null;
  onLockedClick: (a: AssignmentSummary) => void;
  onOpenGradeOnly: (item: DoneItem) => void;
  /** The Agenda and pinned links, above the tabs (D11). */
  classTop?: React.ReactNode;
}

export const LandingClassView: React.FC<LandingClassViewProps> = ({
  cls,
  partition: p,
  checks,
  tab,
  onTabChange,
  gradesEnabled,
  grades,
  initialSeen,
  doneCount,
  nowMs,
  pseudonymUid,
  onLockedClick,
  onOpenGradeOnly,
  classTop,
}) => {
  const head = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">
        {cls.name}
      </h1>
      <p className="mt-0.5 text-sm text-slate-500">
        {[cls.periodLabel, cls.teachers].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
  const empty =
    !p.live.length &&
    !p.work.length &&
    !p.resources.length &&
    !p.done.length &&
    !p.expired.length;
  if (empty && !gradesEnabled) {
    return (
      <>
        {head}
        {classTop && <div className="mt-5">{classTop}</div>}
        <div className="mt-6">
          <EmptyBox text={`Nothing has been assigned in ${cls.name} yet.`} />
        </div>
      </>
    );
  }

  let body: React.ReactNode;
  if (tab === 'assignments') {
    body = p.work.length ? (
      <ListBox>
        {p.work.map((row) => (
          <WorkRow
            key={row.assignment.compositeId}
            row={row}
            nowMs={nowMs}
            pseudonymUid={pseudonymUid}
          />
        ))}
      </ListBox>
    ) : (
      <EmptyBox text="You're all caught up.">
        {p.resources.length > 0 && (
          <button
            type="button"
            onClick={() => onTabChange('resources')}
            {...tourAttr('student.assignments.see-resources')}
            className="mt-2 rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            See {p.resources.length}{' '}
            {p.resources.length === 1 ? 'resource' : 'resources'}
          </button>
        )}
      </EmptyBox>
    );
  } else if (tab === 'resources') {
    body = p.resources.length ? (
      <ListBox>
        {p.resources.map((row) => (
          <ResourceRow
            key={row.assignment.compositeId}
            row={row}
            nowMs={nowMs}
          />
        ))}
      </ListBox>
    ) : (
      <EmptyBox text="No resources right now." />
    );
  } else if (gradesEnabled && grades) {
    body = (
      <LandingGradebook
        grades={grades}
        partition={p}
        checks={checks}
        nowMs={nowMs}
        studentUid={initialSeen ? null : pseudonymUid}
        classId={cls.classId}
        teachers={cls.teachers}
        initialSeen={initialSeen}
        onLockedClick={onLockedClick}
        onOpenGradeOnly={onOpenGradeOnly}
      />
    );
  } else {
    const rows = (items: DoneItem[]) => (
      <ListBox>
        {items.map((item) => (
          <DoneRow
            key={item.key}
            item={item}
            check={checks[item.key]}
            nowMs={nowMs}
            teachers={cls.teachers}
            onLockedClick={onLockedClick}
            onOpenGradeOnly={onOpenGradeOnly}
          />
        ))}
      </ListBox>
    );
    body = (
      <>
        {p.done.length ? (
          rows(completedItems(p.done))
        ) : (
          <EmptyBox text="Nothing completed yet." />
        )}
        {p.expired.length > 0 && (
          <section className="mt-6" aria-labelledby={`expired-${cls.classId}`}>
            <h2
              id={`expired-${cls.classId}`}
              className="mb-2 px-1 text-sm font-semibold text-slate-600"
            >
              Expired{' '}
              <span className="font-normal tabular-nums text-slate-400">
                {p.expired.length}
              </span>
            </h2>
            {rows(completedItems(p.expired))}
          </section>
        )}
      </>
    );
  }

  const tabs = landingTabs(p, gradesEnabled, doneCount);
  return (
    <>
      {head}
      <div className="mt-5 flex flex-col gap-4">
        <LiveBanner rows={p.live} classNameOf={() => undefined} />
        {classTop}
        <div className="hidden min-[896px]:block">
          <SegmentedControl
            fullWidth
            size="touch"
            ariaLabel={`${cls.name} sections`}
            value={tab}
            onChange={onTabChange}
            tabId={(id) => tabId(cls.classId, id)}
            panelId={() => panelId(cls.classId)}
            options={tabs.map((t) => ({
              value: t.id,
              label: t.label,
              badge: (
                <span className="text-[11px] tabular-nums opacity-70">
                  {t.count}
                </span>
              ),
              anchor: tourFieldAttr(
                'student.assignments.tab',
                'student-assignments',
                t.id
              ),
            }))}
          />
        </div>
        <div
          id={panelId(cls.classId)}
          role="tabpanel"
          aria-labelledby={tabId(cls.classId, tab)}
        >
          {body}
        </div>
      </div>
    </>
  );
};
