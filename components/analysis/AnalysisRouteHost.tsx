import React, { useCallback, useMemo, useState } from 'react';
import { ArrowLeft, ChartColumn, Loader2 } from 'lucide-react';
import type { ClassRoster, RosterGroup } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { tourAttr } from '@/config/tourAnchors';
import {
  useAnalysisSource,
  type AnalysisSource,
} from '@/hooks/analysis/useAnalysisSource';
import {
  useGradebookRosters,
  type GradebookRostersState,
} from '@/hooks/useGradebookRoster';
import { useTargetLookup } from '@/hooks/gradebook/useTargetLookup';
import { isGradebookRoster } from '@/utils/gradebookRoster';
import { buildGradebookPath } from '@/utils/gradebookPath';
import { spaNavigate } from '@/utils/plcPath';
import { DEFAULT_GRADEBOOK_SETTINGS } from '@/utils/gradebook/gradebookCore';
import { collectTargets, columnAverage } from '@/utils/analysis/analysisData';
import {
  buildAnalysisData,
  shortClassName,
  type AnalysisClass,
} from '@/utils/analysis/buildAnalysisData';
import { AnalysisView } from './AnalysisView';
import { ProficiencyDialog } from './ProficiencyDialog';
import { Button } from '@/components/common/Button';
import {
  useGradebookSettings,
  type GradebookScaleOption,
} from '@/hooks/useGradebookSettings';
import { useCourses } from '@/hooks/useCourses';
import {
  courseProficiencyFor,
  courseRosterIds,
  scaleForChoice,
  type CourseProficiencyValue,
} from '@/utils/analysis/courseProficiency';
import type {
  GradebookScaleChoice,
  ProficiencyMethod,
  ProficiencyScale,
} from '@/utils/gradebook/gradebookCore';
import { useAnalysisKinds } from './analysisKinds';
import { DevSampleDataButton } from '@/components/layout/sidebar/DevSampleDataButton';
import { isDevProject } from '@/components/layout/sidebar/DevSyncFromProdButton';

const ALL = 'all';

export const AnalysisShell: React.FC<{
  onClose: () => void;
  children: React.ReactNode;
}> = ({ onClose, children }) => (
  <div
    className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50 print:static print:block print:bg-white"
    data-print-flow
    role="dialog"
    aria-modal="true"
    aria-labelledby="analysis-title"
  >
    <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16 print:h-auto print:bg-white print:px-0 print:pb-2 print:text-slate-900 print:shadow-none">
      <button
        type="button"
        onClick={onClose}
        {...tourAttr('analysis.close')}
        className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20 print:hidden"
        aria-label="Back to board"
        title="Back to board"
      >
        <ArrowLeft className="h-5 w-5" aria-hidden />
      </button>
      <ChartColumn
        className="hidden h-5 w-5 text-white/70 md:block print:hidden"
        aria-hidden
      />
      <h1 id="analysis-title" className="text-base font-bold md:text-lg">
        Analysis
      </h1>
      <span className="ml-auto hidden text-sm text-slate-600 print:inline">
        {new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}
      </span>
    </header>
    {children}
  </div>
);

const Empty: React.FC<{
  title: string;
  body?: string;
  children?: React.ReactNode;
}> = ({ title, body, children }) => (
  <div className="m-auto max-w-sm p-8 text-center">
    <p className="text-base font-bold text-slate-800">{title}</p>
    {body && <p className="mt-1 text-sm text-slate-500">{body}</p>}
    {children && (
      <div className="mt-4 flex justify-center gap-2">{children}</div>
    )}
  </div>
);

/** `/analysis`: the teacher's private page of charts across all their Classes (ANALYSIS.md D1, D6). */
export const AnalysisRouteHost: React.FC = () => {
  const { user, orgId, selectedBuildings, canAccessFeature } = useAuth();
  const { rosters, addToast, appendRosterGroups } = useDashboard();
  const uid = user?.uid ?? null;
  const gb = useGradebookSettings(!!uid);
  const { courses } = useCourses(!!uid);
  const proficiency: AnalysisProficiency = useMemo(
    () => ({
      loading: gb.loading,
      scaleOptions: gb.scaleOptions,
      districtScale: gb.districtScale,
      valueFor: (id) =>
        courseProficiencyFor(id, gb.classProficiency, gb.configForClass),
      courses,
      save: (ids, value) =>
        gb
          .setCourseProficiency(ids, value)
          .catch(() => addToast('Could not save. Try again.', 'error')),
    }),
    [gb, courses, addToast]
  );
  const source = useAnalysisSource(uid, orgId, selectedBuildings);
  const eligible = useMemo(() => rosters.filter(isGradebookRoster), [rosters]);
  const joined = useGradebookRosters(eligible, !!uid);
  const [now] = useState(() => Date.now());
  return (
    <AnalysisPage
      uid={uid}
      allRosters={rosters}
      source={source}
      joined={joined}
      gradebookOn={canAccessFeature('gradebook')}
      proficiency={proficiency}
      onSaveTeam={(rosterId, group) =>
        appendRosterGroups(rosterId, [group]).catch((err: unknown) => {
          addToast('Could not save the Student team. Try again.', 'error');
          throw err;
        })
      }
      now={now}
      sampleData={
        isDevProject ? <DevSampleDataButton variant="page" /> : undefined
      }
    />
  );
};

export interface AnalysisProficiency {
  /** True until saved settings load, so a save can't overwrite them with the seed. */
  loading: boolean;
  scaleOptions: GradebookScaleOption[];
  districtScale: ProficiencyScale;
  valueFor: (rosterId: string) => CourseProficiencyValue;
  courses: readonly { name: string; rosterIds: string[] }[];
  save: (
    rosterIds: string[],
    value: { scale: GradebookScaleChoice; method: ProficiencyMethod }
  ) => Promise<void>;
}

const initialClass = (): string =>
  new URLSearchParams(window.location.search).get('class') ?? ALL;

/** The Analysis page body from loaded data; the dev harness renders it on fixtures. */
export const AnalysisPage: React.FC<{
  uid: string | null;
  allRosters: readonly ClassRoster[];
  source: AnalysisSource;
  joined: GradebookRostersState;
  gradebookOn: boolean;
  proficiency: AnalysisProficiency;
  /** Appends a Reteach group to the Class roster's Student teams. */
  onSaveTeam: (rosterId: string, group: RosterGroup) => Promise<void>;
  now: number;
  /** Dev site only: adds or removes the shared sample classes. */
  sampleData?: React.ReactNode;
}> = ({
  uid,
  allRosters,
  source,
  joined,
  gradebookOn,
  proficiency,
  onSaveTeam,
  now,
  sampleData,
}) => {
  const kinds = useAnalysisKinds();
  const lookup = useTargetLookup();
  const close = useCallback(() => spaNavigate('/'), []);

  const rosters = useMemo(
    () =>
      allRosters
        .filter(isGradebookRoster)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [allRosters]
  );
  const [picked, setClassId] = useState(initialClass);
  const classId = rosters.some((r) => r.id === picked) ? picked : ALL;
  const selected = rosters.find((r) => r.id === classId) ?? null;
  const [profOpen, setProfOpen] = useState(false);

  // ANALYSIS.md D11: one Class reads its Course setting; All classes uses the district scale.
  const course = selected
    ? courseRosterIds(
        selected.id,
        proficiency.courses,
        new Set(rosters.map((r) => r.id))
      )
    : null;
  const prof = selected ? proficiency.valueFor(selected.id) : null;
  const freshScale = prof
    ? scaleForChoice(
        prof.scale,
        proficiency.scaleOptions,
        proficiency.districtScale
      )
    : source.scale;
  // Keep one scale object while its contents match, so the cards' memos hold.
  const [scale, setScale] = useState(freshScale);
  if (JSON.stringify(scale) !== JSON.stringify(freshScale))
    setScale(freshScale);
  const method = prof?.method ?? DEFAULT_GRADEBOOK_SETTINGS.method;

  const classOf = useCallback(
    (id: string): AnalysisClass[] => {
      const roster = rosters.find((r) => r.id === id);
      const join = joined.joins.get(id);
      return roster && join
        ? [{ roster, studentByUid: join.studentByUid }]
        : [];
    },
    [rosters, joined.joins]
  );
  const classes = useMemo(
    () =>
      selected ? classOf(selected.id) : rosters.flatMap((r) => classOf(r.id)),
    [selected, rosters, classOf]
  );

  const settings = DEFAULT_GRADEBOOK_SETTINGS;
  const build = useMemo(
    () =>
      buildAnalysisData({
        ownerUid: uid ?? '',
        rows: source.rows,
        marks: source.marks,
        configs: source.configs,
        classes,
        settings,
        now,
      }),
    [uid, source.rows, source.marks, source.configs, classes, settings, now]
  );
  const targets = useMemo(
    () => collectTargets(build.data, lookup),
    [build.data, lookup]
  );

  // Compare classes reads the other Class from the same loaded rows (ANALYSIS.md D6).
  const others = selected ? rosters.filter((r) => r.id !== selected.id) : [];
  const [compareOn, setCompareOn] = useState(false);
  const [compareId, setCompareId] = useState<string | null>(null);
  const compareRoster =
    others.find((r) => r.id === compareId) ?? others[0] ?? null;
  const averages = useMemo(() => {
    if (!compareOn || !compareRoster) return null;
    const other = buildAnalysisData({
      ownerUid: uid ?? '',
      rows: source.rows,
      marks: source.marks,
      configs: source.configs,
      classes: classOf(compareRoster.id),
      settings,
      now,
    }).data;
    return new Map(
      other.columns.map((c) => [
        c.sessionId,
        columnAverage(other, c, other.students),
      ])
    );
  }, [
    compareOn,
    compareRoster,
    uid,
    source.rows,
    source.marks,
    source.configs,
    classOf,
    settings,
    now,
  ]);

  // With the Gradebook on, a student opens in its student view; otherwise the view filters to them.
  const openStudent = useMemo(() => {
    if (!gradebookOn) return undefined;
    return (uid: string) => {
      const rosterId = selected?.id ?? build.classesByUid.get(uid)?.[0];
      if (rosterId) spaNavigate(buildGradebookPath(rosterId, 'student', uid));
    };
  }, [gradebookOn, selected, build.classesByUid]);

  if (!uid) {
    return (
      <AnalysisShell onClose={close}>
        <Empty title="Analysis is not available" />
      </AnalysisShell>
    );
  }
  if (rosters.length === 0) {
    return (
      <AnalysisShell onClose={close}>
        <Empty
          title="No ClassLink classes"
          body="Import a class from ClassLink in My Classes."
        >
          {sampleData}
        </Empty>
      </AnalysisShell>
    );
  }

  // A roster refetch keeps the loaded page on screen, so filters and Customize survive it.
  const loading =
    source.status === 'loading' ||
    (joined.status === 'loading' && joined.joins.size === 0);
  let body: React.ReactNode;
  if (source.status === 'error' || joined.status === 'error') {
    body = (
      <Empty
        title="Could not load scores"
        body="Reload the page to try again."
      />
    );
  } else if (loading) {
    body = (
      <div className="grid flex-1 place-items-center">
        <Loader2
          className="h-10 w-10 animate-spin text-brand-blue-primary"
          aria-label="Loading"
        />
      </div>
    );
  } else {
    body = (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-4 md:px-6 md:pt-6 print:overflow-visible print:p-0">
        <AnalysisView
          key={selected?.id ?? ALL}
          data={build.data}
          roster={build.roster}
          categories={null}
          flags={[]}
          kinds={kinds}
          method={method}
          scale={scale}
          actions={
            <>
              {sampleData}
              {selected && !proficiency.loading && (
                <Button
                  variant="quiet"
                  size="sm"
                  textCase="sentence"
                  {...tourAttr('analysis.proficiency')}
                  onClick={() => setProfOpen(true)}
                >
                  Proficiency
                </Button>
              )}
              <Button
                variant="quiet"
                size="sm"
                textCase="sentence"
                {...tourAttr('analysis.print')}
                onClick={() => window.print()}
              >
                Print
              </Button>
            </>
          }
          targets={targets}
          periods={source.periods}
          scope={{
            value: selected?.id ?? ALL,
            options: [
              { id: ALL, label: 'All classes' },
              ...rosters.map((r) => ({ id: r.id, label: r.name })),
            ],
            onChange: (id) => {
              setClassId(id);
              setCompareOn(false);
            },
          }}
          privacy={false}
          compare={
            compareRoster
              ? {
                  label: shortClassName(compareRoster.name),
                  on: compareOn,
                  setOn: setCompareOn,
                  options:
                    others.length > 1
                      ? others.map((r) => ({
                          id: r.id,
                          label: shortClassName(r.name),
                        }))
                      : undefined,
                  selectedId: compareRoster.id,
                  onSelect: setCompareId,
                  averages,
                }
              : null
          }
          onOpenStudent={openStudent}
          onSaveTeam={
            selected
              ? (name, uids) => {
                  const ids = new Map(
                    build.data.students.map((s) => [s.uid, s.studentId])
                  );
                  const studentIds = uids.flatMap((u) => {
                    const id = ids.get(u);
                    return id ? [id] : [];
                  });
                  const key = [...studentIds].sort().join(',');
                  // The same team saved earlier (another visit) is not added twice.
                  const dup = (selected.groups ?? []).some(
                    (g) =>
                      g.name === name &&
                      [...g.studentIds].sort().join(',') === key
                  );
                  if (dup) return Promise.resolve();
                  return onSaveTeam(selected.id, {
                    id: crypto.randomUUID(),
                    name,
                    studentIds,
                    inGroupMaker: true,
                  });
                }
              : undefined
          }
        />
      </div>
    );
  }
  return (
    <AnalysisShell onClose={close}>
      {body}
      {profOpen && selected && prof && course && (
        <ProficiencyDialog
          name={selected.name}
          courseName={course.courseName}
          value={prof}
          scaleOptions={proficiency.scaleOptions}
          onChange={(next) =>
            void proficiency.save(course.rosterIds, {
              scale: next.scale,
              method: next.method,
            })
          }
          onClose={() => setProfOpen(false)}
        />
      )}
    </AnalysisShell>
  );
};
