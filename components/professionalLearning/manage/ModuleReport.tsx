import React from 'react';
import {
  moduleReportSheet,
  type PartResults,
} from '@/config/professionalLearningReports';
import type { LearningModule } from '@/config/professionalLearningModules';
import { loadModuleReport } from '../data/learningDelivery';
import { ReportCard, ReportFrame, Stat, StatusCards } from './ReportParts';
import { share, useReport } from './useReport';

const PartCard: React.FC<{
  part: PartResults;
  index: number;
  minGroup: number;
}> = ({ part, index, minGroup }) => {
  const most = Math.max(1, ...part.bands.map((b) => b.count));
  return (
    <ReportCard label={part.title || `Part ${index + 1}`}>
      {part.hidden ? (
        <p className="text-sm text-slate-600">
          Results show once {minGroup} people finish.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-8">
            <Stat
              label="Average"
              value={part.average === null ? 'Not scored' : `${part.average}%`}
            />
            <Stat label="Finished" value={part.finished} />
          </div>
          {part.bands.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {part.bands.map((b) => (
                <li
                  key={b.label}
                  className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-3 text-xs"
                >
                  <span className="font-medium text-slate-600 tabular-nums">
                    {b.label}%
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <span
                      className="block h-full rounded-full bg-brand-blue-primary"
                      style={{ width: share(b.count, most) }}
                    />
                  </span>
                  <span className="text-right font-semibold text-slate-900 tabular-nums">
                    {b.count}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {part.questions.length > 0 && (
            <ol className="flex flex-col divide-y divide-slate-100 border-t border-slate-100">
              {part.questions.map((q) => (
                <li key={q.number} className="flex items-start gap-3 py-2">
                  <span className="w-6 shrink-0 text-xs font-semibold text-slate-500 tabular-nums">
                    {q.number}
                  </span>
                  <span className="min-w-0 flex-1 text-sm text-slate-800">
                    {q.text || `Question ${q.number}`}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-slate-900 tabular-nums">
                    {q.percentCorrect === null
                      ? 'Not scored'
                      : `${q.percentCorrect}% correct`}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </ReportCard>
  );
};

/** A published module's report (L28, L36): where assigned staff are, and each scored Part's group results. */
export const ModuleReport: React.FC<{
  module: Pick<LearningModule, 'id' | 'title'>;
  onClose: () => void;
}> = ({ module, onClose }) => {
  const { report, error } = useReport(
    loadModuleReport,
    module.id,
    'ProfessionalLearning module report'
  );
  const title = module.title || 'Untitled module';
  return (
    <ReportFrame
      backLabel="Modules"
      title={title}
      loaded={report !== null}
      loadError={error}
      sheet={() => (report ? moduleReportSheet(title, report) : null)}
      logId={{ moduleId: module.id }}
      onClose={onClose}
    >
      {report && (
        <>
          <StatusCards counts={report} />
          {report.parts.map((p, i) => (
            <PartCard
              key={p.partId}
              part={p}
              index={i}
              minGroup={report.minGroup}
            />
          ))}
        </>
      )}
    </ReportFrame>
  );
};
