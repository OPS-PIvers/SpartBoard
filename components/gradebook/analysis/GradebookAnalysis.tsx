import React, { useMemo, useState } from 'react';
import { useGradebook } from '@/components/gradebook/GradebookContext';
import { useCompareAverages } from '@/hooks/gradebook/useCompareAverages';
import { useTargetLookup } from '@/hooks/gradebook/useTargetLookup';
import {
  collectTargets,
  type AnalysisData,
  type RosterFacts,
} from '@/utils/analysis/analysisData';
import { columnInPeriod, studentName } from '@/utils/gradebook/gradebookModel';
import { buildGradebookPath } from '@/utils/gradebookPath';
import { spaNavigate } from '@/utils/plcPath';
import { AnalysisView } from '@/components/analysis/AnalysisView';
import { useAnalysisKinds } from '@/components/analysis/analysisKinds';
import { shortClassName } from '@/utils/analysis/buildAnalysisData';
import { GradebookAnalyzeModal } from './GradebookAnalyzeModal';

/** D27 Analysis tab (ANALYSIS.md D2) for the selected class and grading period. */
export const GradebookAnalysis: React.FC = () => {
  const gb = useGradebook();
  const kinds = useAnalysisKinds();
  const lookup = useTargetLookup();
  const [analyzeId, setAnalyzeId] = useState<string | null>(null);
  const [compareOn, setCompareOn] = useState(false);
  const others = gb.rosters.filter((r) => r.id !== gb.rosterId);
  const [compareId, setCompareId] = useState<string | null>(null);
  const compareRoster =
    others.find((r) => r.id === compareId) ?? others[0] ?? null;

  const period = gb.periods.find((p) => p.id === gb.periodId) ?? null;
  const data: AnalysisData = useMemo(
    () => ({
      students: gb.students.map((s) => ({
        uid: s.uid,
        studentId: s.student.id,
        name: studentName(s, gb.view.nameFormat),
      })),
      columns: gb.allColumns.filter(
        (c) => !c.hidden && columnInPeriod(c, period)
      ),
      cell: gb.getCell,
      overallPct: (uid) => gb.overall(uid).pct,
    }),
    [gb, period]
  );
  const roster: RosterFacts = useMemo(
    () => ({
      groups: (gb.roster.groups ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        studentIds: g.studentIds,
      })),
      accommodatedIds: new Set(
        Object.keys(gb.roster.defaultOverridesByStudentId ?? {})
      ),
    }),
    [gb.roster]
  );
  const targets = useMemo(() => collectTargets(data, lookup), [data, lookup]);
  const configs = useMemo(
    () => new Map(gb.allColumns.map((c) => [c.sessionId, c.config])),
    [gb.allColumns]
  );
  const averages = useCompareAverages(
    compareOn && compareRoster ? compareRoster.id : null,
    configs,
    gb.now,
    gb.settings,
    gb.scale
  );

  const openStudent = (uid: string) =>
    spaNavigate(buildGradebookPath(gb.rosterId, 'student', uid));

  return (
    <>
      <AnalysisView
        data={data}
        roster={roster}
        categories={gb.settings.categories}
        flags={gb.settings.flags.filter((f) => f.visibility !== 'off')}
        kinds={kinds}
        periods={[]}
        scope={null}
        method={gb.settings.method}
        scale={gb.scale}
        targets={targets}
        privacy={gb.privacy}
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
        onAnalyze={setAnalyzeId}
        onGrade={() => {
          gb.setFilters({ needsGrading: true });
          spaNavigate(buildGradebookPath(gb.rosterId));
        }}
      />
      {analyzeId && (
        <GradebookAnalyzeModal
          sessionId={analyzeId}
          onClose={() => setAnalyzeId(null)}
        />
      )}
    </>
  );
};
