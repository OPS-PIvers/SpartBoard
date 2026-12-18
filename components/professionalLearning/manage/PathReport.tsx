import React, { useMemo } from 'react';
import {
  pathLineKey,
  pathReportSheet,
  type PathReport as Report,
} from '@/config/professionalLearningReports';
import type { LearningModule } from '@/config/professionalLearningModules';
import type { LearningConfig } from '@/config/professionalLearning';
import {
  FINISH,
  routeLines,
  type LearningPath,
  type PathLine,
  type RouteLine,
} from '@/config/professionalLearningPaths';
import { PathMap } from '../PathMap';
import { loadPathReport } from '../data/learningDelivery';
import { ReportCard, ReportFrame, StatusCards } from './ReportParts';
import { useReport } from './useReport';

const peopleText = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** A route's count on the map, with its label when it has one. */
const LineCount: React.FC<{ route: RouteLine | null; people: number }> = ({
  route,
  people,
}) => (
  <span
    title={
      route?.full ? `${route.full}: ${peopleText(people)}` : peopleText(people)
    }
    className={`flex min-w-6 items-center justify-center gap-1 truncate rounded-full border px-1.5 py-0.5 text-[11px] leading-4 ${
      people > 0
        ? 'border-brand-blue-primary/40 bg-brand-blue-lighter text-brand-blue-dark'
        : 'border-slate-200 bg-white text-slate-500'
    }`}
  >
    {route?.label && <span className="truncate">{route.label}</span>}
    <span className="shrink-0 font-bold tabular-nums">{people}</span>
  </span>
);

/** A published path's report (L28, L36): on the map, how many people reached each module and which routes they took. */
export const PathReport: React.FC<{
  path: Pick<LearningPath, 'id' | 'title' | 'nodes'>;
  modules: readonly LearningModule[];
  config: LearningConfig;
  onClose: () => void;
  /** Must be stable; a dev harness passes sample data. */
  load?: (pathId: string) => Promise<Report>;
}> = ({ path, modules, config, onClose, load = loadPathReport }) => {
  const { report, error } = useReport(
    load,
    path.id,
    'ProfessionalLearning path report'
  );
  const title = path.title || 'Untitled path';
  const byId = useMemo(() => new Map(modules.map((m) => [m.id, m])), [modules]);
  const positionName = (id: string) =>
    config.positions.find((x) => x.id === id)?.name ?? 'Removed position';
  const moduleTitle = (moduleId: string) => {
    const m = byId.get(moduleId);
    return m ? m.title || 'Untitled module' : 'Removed module';
  };
  const people = (r: Report, line: PathLine) =>
    r.lines[pathLineKey(line.from, line.outlet)] ?? 0;

  const sheet = (r: Report) => {
    const name = (nodeId: string) => {
      const i = path.nodes.findIndex((n) => n.id === nodeId);
      return i < 0
        ? 'Finish'
        : `${i + 1}. ${moduleTitle(path.nodes[i].moduleId)}`;
    };
    return pathReportSheet(
      title,
      r,
      path.nodes.map((n) => ({
        title: moduleTitle(n.moduleId),
        reached: r.nodes[n.id]?.reached ?? 0,
        finished: r.nodes[n.id]?.finished ?? 0,
      })),
      path.nodes.flatMap((n) =>
        routeLines(n, byId, positionName).map((line) => ({
          from: name(n.id),
          route: line.label || 'Everyone',
          to: line.to === FINISH ? 'Finish' : name(line.to),
          people: people(r, { from: n.id, outlet: line.outlet }),
        }))
      )
    );
  };

  return (
    <ReportFrame
      backLabel="Paths"
      title={title}
      loaded={report !== null}
      loadError={error}
      sheet={() => (report ? sheet(report) : null)}
      logId={{ pathId: path.id }}
      onClose={onClose}
    >
      {report && (
        <>
          <StatusCards counts={report} />
          <ReportCard label="Map">
            <PathMap
              nodes={path.nodes}
              modules={byId}
              positionName={positionName}
              metaOf={(n) => {
                const c = report.nodes[n.id] ?? { reached: 0, finished: 0 };
                return `${c.finished} of ${c.reached} finished`;
              }}
              lineControl={(line, route) => (
                <LineCount route={route} people={people(report, line)} />
              )}
            />
          </ReportCard>
        </>
      )}
    </ReportFrame>
  );
};
