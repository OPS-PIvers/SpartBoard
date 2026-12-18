import React, { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Sheet } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import { logError } from '@/utils/logError';
import { createReportSheet } from '@/utils/reportSheet';
import {
  moduleReportSheet,
  type ModuleReport as Report,
  type PartResults,
} from '@/config/professionalLearningReports';
import type { LearningModule } from '@/config/professionalLearningModules';
import { loadModuleReport } from '../data/learningDelivery';

const Stat: React.FC<{ label: string; value: number | string }> = ({
  label,
  value,
}) => (
  <div className="flex flex-col">
    <span className="text-2xl font-bold text-slate-900 tabular-nums">
      {value}
    </span>
    <span className="text-xs font-medium text-slate-600">{label}</span>
  </div>
);

const share = (n: number, total: number) =>
  total > 0 ? `${(n / total) * 100}%` : '0%';

const PartCard: React.FC<{
  part: PartResults;
  index: number;
  minGroup: number;
}> = ({ part, index, minGroup }) => {
  const most = Math.max(1, ...part.bands.map((b) => b.count));
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
      <SectionLabel>{part.title || `Part ${index + 1}`}</SectionLabel>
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
    </section>
  );
};

/** A published module's report (L28, L36): where assigned staff are, and each scored Part's group results. */
export const ModuleReport: React.FC<{
  module: Pick<LearningModule, 'id' | 'title'>;
  onClose: () => void;
}> = ({ module, onClose }) => {
  const { ensureGoogleScope } = useAuth();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const title = module.title || 'Untitled module';

  useEffect(() => {
    let live = true;
    loadModuleReport(module.id).then(
      (r) => {
        if (live) setReport(r);
      },
      (err: unknown) => {
        logError('ProfessionalLearning module report', err, {
          moduleId: module.id,
        });
        if (live) setError("The report couldn't load. Try again.");
      }
    );
    return () => {
      live = false;
    };
  }, [module.id]);

  const exportSheet = async () => {
    if (!report) return;
    setExporting(true);
    setError(null);
    try {
      const token = await ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) throw new Error('no-token');
      setSheetUrl(
        await createReportSheet(
          token,
          `${title} report`,
          moduleReportSheet(title, report)
        )
      );
    } catch (err) {
      logError('ProfessionalLearning report export', err, {
        moduleId: module.id,
      });
      setError("The sheet couldn't be made. Try again.");
    } finally {
      setExporting(false);
    }
  };

  const a = report?.assigned;
  const othersTotal = report
    ? report.others.finished + report.others.inProgress
    : 0;

  return (
    <div className="flex flex-col gap-6 pb-8">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.report-back')}
        >
          Modules
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-slate-900">
          {title}
        </h2>
        {sheetUrl ? (
          <a
            href={sheetUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-blue-primary hover:underline"
            {...tourAttr('learning.report-open')}
          >
            Open sheet
            <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        ) : (
          <Button
            variant="outline"
            textCase="sentence"
            icon={<Sheet className="h-4 w-4" />}
            onClick={() => void exportSheet()}
            disabled={!report || exporting}
            {...tourAttr('learning.report-export')}
          >
            {exporting ? 'Exporting' : 'Export to Sheets'}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}

      {!report || !a ? (
        !error && (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        )
      ) : (
        <>
          <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
            <SectionLabel>Assigned staff</SectionLabel>
            {a.people === 0 ? (
              <p className="text-sm text-slate-600">Not assigned yet.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-8">
                  <Stat label="Assigned" value={a.people} />
                  <Stat label="Finished" value={a.finished} />
                  <Stat label="In progress" value={a.inProgress} />
                  <Stat label="Not started" value={a.notStarted} />
                </div>
                <div
                  className="flex h-2.5 overflow-hidden rounded-full bg-slate-200"
                  aria-hidden
                >
                  <span
                    className="h-full bg-emerald-500"
                    style={{ width: share(a.finished, a.people) }}
                  />
                  <span
                    className="h-full bg-brand-blue-primary"
                    style={{ width: share(a.inProgress, a.people) }}
                  />
                </div>
              </>
            )}
          </section>

          {othersTotal > 0 && (
            <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
              <SectionLabel>Without an assignment</SectionLabel>
              <div className="flex flex-wrap gap-8">
                <Stat label="Finished" value={report.others.finished} />
                <Stat label="In progress" value={report.others.inProgress} />
              </div>
            </section>
          )}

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
    </div>
  );
};
