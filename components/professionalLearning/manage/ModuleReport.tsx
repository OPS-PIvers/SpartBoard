import React, { useContext, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import { logError } from '@/utils/logError';
import {
  moduleReportSheet,
  partResultsTitle,
  type ModuleReport as ModuleReportData,
  type PartResults,
} from '@/config/professionalLearningReports';
import { type LearningModule } from '@/config/professionalLearningModules';
import { MAX_RATING } from '@/functions/src/shared/learningFeedback';
import {
  grantAttempt,
  loadModuleReport,
  remindNotFinished,
} from '../data/learningDelivery';
import { ReportCard, ReportFrame, Stat, StatusCards } from './ReportParts';
import { share, useReport } from './useReport';

const PartCard: React.FC<{
  part: PartResults;
  index: number;
  minGroup: number;
}> = ({ part, index, minGroup }) => {
  const most = Math.max(1, ...part.bands.map((b) => b.count));
  return (
    <ReportCard label={partResultsTitle(part, index)}>
      {part.hidden ? (
        <p className="text-sm text-slate-600">
          Results show once {minGroup} people finish.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-8">
            {!part.statements && (
              <Stat
                label="Average"
                value={
                  part.average === null ? 'Not scored' : `${part.average}%`
                }
              />
            )}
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
          {part.statements && part.statements.length > 0 && (
            <ul className="flex flex-col divide-y divide-slate-100 border-t border-slate-100">
              {part.statements.map((s, i) => (
                <li key={i} className="flex items-start gap-3 py-2">
                  <span className="min-w-0 flex-1 text-sm break-words text-slate-800">
                    {s.text}
                  </span>
                  <span className="max-w-[45%] shrink-0 text-right text-sm font-semibold text-slate-900 tabular-nums">
                    {s.average === null
                      ? `Shown once ${minGroup} people answer`
                      : `${s.average} of ${MAX_RATING}`}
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

const grantFailText = (err: unknown): string => {
  const message = err instanceof Error ? err.message : '';
  return /attempts left|full email/.test(message)
    ? message
    : "That attempt couldn't be given. Try again.";
};

const AttemptsCard: React.FC<{
  moduleId: string;
  stuck: number;
  grant: (moduleId: string, email: string) => Promise<number>;
}> = ({ moduleId, stuck, grant }) => {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const submit = async () => {
    const who = email.trim();
    setBusy(true);
    setNote(null);
    try {
      await grant(moduleId, who);
      setEmail('');
      setNote({ text: `${who} has another attempt.`, ok: true });
    } catch (err) {
      logError('ProfessionalLearning grant attempt', err, { moduleId });
      setNote({ text: grantFailText(err), ok: false });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ReportCard label="Attempts">
      <Stat label="Out of attempts" value={stuck} />
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <TextField
          type="email"
          label="Email"
          placeholder="name@district.org"
          value={email}
          onChange={setEmail}
          className="w-72"
          anchor={tourAttr('learning.report-grant-email')}
        />
        <Button
          type="submit"
          textCase="sentence"
          isLoading={busy}
          disabled={busy || !email.trim()}
          {...tourAttr('learning.report-grant-attempt')}
        >
          Give another attempt
        </Button>
      </form>
      {note && (
        <p
          role={note.ok ? 'status' : 'alert'}
          className={`text-sm font-medium ${note.ok ? 'text-emerald-700' : 'text-brand-red-primary'}`}
        >
          {note.text}
        </p>
      )}
    </ReportCard>
  );
};

const remindText = (
  r: { sent: number; open: number },
  notFinished: number
): string => {
  if (r.sent > 0)
    return `Reminder sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.`;
  if (r.open === 0)
    return 'The people who haven’t finished can’t get reminder emails yet.';
  if (r.open < notFinished)
    return `${r.open} of ${notFinished} people got a reminder today. The rest can’t get reminder emails yet.`;
  return 'Everyone who hasn’t finished got a reminder today.';
};

const RemindCard: React.FC<{
  moduleId: string;
  open: number;
  remind: (moduleId: string) => Promise<{ sent: number; open: number }>;
}> = ({ moduleId, open, remind }) => {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      setNote({ text: remindText(await remind(moduleId), open), ok: true });
    } catch (err) {
      logError('ProfessionalLearning remind', err, { moduleId });
      setNote({ text: "Reminders couldn't be sent. Try again.", ok: false });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ReportCard label="Reminders">
      <Stat label="Not finished" value={open} />
      <div>
        <Button
          variant="outline"
          textCase="sentence"
          isLoading={busy}
          disabled={busy}
          onClick={() => void send()}
          {...tourAttr('learning.report-remind')}
        >
          Email a reminder
        </Button>
      </div>
      {note && (
        <p
          role={note.ok ? 'status' : 'alert'}
          className={`text-sm font-medium ${note.ok ? 'text-emerald-700' : 'text-brand-red-primary'}`}
        >
          {note.text}
        </p>
      )}
    </ReportCard>
  );
};

export const ModuleReport: React.FC<{
  module: Pick<LearningModule, 'id' | 'title'>;
  grant?: (moduleId: string, email: string) => Promise<number>;
  load?: (moduleId: string) => Promise<ModuleReportData>;
  remind?: (moduleId: string) => Promise<{ sent: number; open: number }>;
}> = ({
  module,
  grant = grantAttempt,
  load = loadModuleReport,
  remind = remindNotFinished,
}) => {
  const auth = useContext(AuthContext);
  const remindOn = auth?.canAccessFeature('pl-reminder-emails') ?? false;
  const { report, error } = useReport(
    load,
    module.id,
    'ProfessionalLearning module report'
  );
  const title = module.title || 'Untitled module';
  return (
    <ReportFrame
      title={title}
      loaded={report !== null}
      loadError={error}
      sheet={() => (report ? moduleReportSheet(title, report) : null)}
      logId={{ moduleId: module.id }}
    >
      {report && (
        <>
          <StatusCards counts={report} />
          {remindOn && report.assigned.people > report.assigned.finished && (
            <RemindCard
              moduleId={module.id}
              open={report.assigned.people - report.assigned.finished}
              remind={remind}
            />
          )}
          {report.stuck > 0 && (
            <AttemptsCard
              moduleId={module.id}
              stuck={report.stuck}
              grant={grant}
            />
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
    </ReportFrame>
  );
};
