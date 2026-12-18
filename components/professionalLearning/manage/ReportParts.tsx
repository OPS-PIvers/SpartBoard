import React, { useContext, useState } from 'react';
import { ArrowLeft, ExternalLink, Sheet } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import { logError } from '@/utils/logError';
import { createReportSheet } from '@/utils/reportSheet';
import { share } from './useReport';
import type {
  ReportCounts,
  SheetTab,
} from '@/config/professionalLearningReports';

export const Stat: React.FC<{ label: string; value: number | string }> = ({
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

export const ReportCard: React.FC<{
  label: string;
  children: React.ReactNode;
}> = ({ label, children }) => (
  <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5">
    <SectionLabel>{label}</SectionLabel>
    {children}
  </section>
);

/** Where assigned staff are, and anyone who took it without an assignment. */
export const StatusCards: React.FC<{ counts: ReportCounts }> = ({ counts }) => {
  const a = counts.assigned;
  const others = counts.others.finished + counts.others.inProgress;
  return (
    <>
      <ReportCard label="Assigned staff">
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
      </ReportCard>
      {others > 0 && (
        <ReportCard label="Without an assignment">
          <div className="flex flex-wrap gap-8">
            <Stat label="Finished" value={counts.others.finished} />
            <Stat label="In progress" value={counts.others.inProgress} />
          </div>
        </ReportCard>
      )}
    </>
  );
};

/** A report page: Back, the title, Export to Sheets, then the report once it loads. */
export const ReportFrame: React.FC<{
  /** The Back button's label and action; a report on its own tab has none. */
  back?: { label: string; onClose: () => void };
  title: string;
  /** The exported sheet's name; the title plus "report" when left out. */
  sheetName?: string;
  /** Controls beside Export, such as a school year. */
  actions?: React.ReactNode;
  loaded: boolean;
  loadError: string | null;
  /** The sheet's tabs, once the report has loaded. */
  sheet: () => SheetTab[] | null;
  logId: Record<string, string>;
  children: React.ReactNode;
}> = ({
  back,
  title,
  sheetName,
  actions,
  loaded,
  loadError,
  sheet,
  logId,
  children,
}) => {
  const auth = useContext(AuthContext);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const error = loadError ?? exportError;

  const exportSheet = async () => {
    const tabs = sheet();
    if (!tabs) return;
    setExporting(true);
    setExportError(null);
    try {
      const token = await auth?.ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) throw new Error('no-token');
      setSheetUrl(
        await createReportSheet(token, sheetName ?? `${title} report`, tabs)
      );
    } catch (err) {
      logError('ProfessionalLearning report export', err, logId);
      setExportError("The sheet couldn't be made. Try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-8">
      <div className="flex flex-wrap items-center gap-3">
        {back && (
          <Button
            variant="quiet"
            textCase="sentence"
            icon={<ArrowLeft className="h-4 w-4" />}
            onClick={back.onClose}
            {...tourAttr('learning.report-back')}
          >
            {back.label}
          </Button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-slate-900">
          {title}
        </h2>
        {actions}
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
            disabled={!loaded || exporting}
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

      {loaded
        ? children
        : !loadError && (
            <div className="flex justify-center py-12">
              <Spinner />
            </div>
          )}
    </div>
  );
};
