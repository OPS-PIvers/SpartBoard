import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import { logError } from '@/utils/logError';
import { listStudentSupportLog } from '@/utils/supportStaff/api';
import type { SupportStaffLogRow } from '@/utils/supportStaff/contract';
import { supportStaffLogLine } from '@/utils/supportStaff/logLine';
import { CaseloadMessage } from './CaseloadMessage';

const WHEN = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** One student's record, the same for Support staff and the student's teachers (CASELOAD_REDESIGN.md C21). */
export const ActivityLog: React.FC<{
  studentSourcedId: string;
  studentName: string;
  /** Class id to its name, shown when the student has more than one Class here. */
  classNames: Record<string, string>;
  load?: (studentSourcedId: string) => Promise<SupportStaffLogRow[]>;
  retryAnchor: TourAnchorAttrs;
}> = ({
  studentSourcedId,
  studentName,
  classNames,
  load = listStudentSupportLog,
  retryAnchor,
}) => {
  const { t } = useTranslation();
  const { orgId, user } = useAuth();
  const myEmail = user?.email?.toLowerCase() ?? '';
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);
  const [attempt, setAttempt] = useState(0);
  const key = `${studentSourcedId}\u0000${attempt}`;
  const [state, setState] = useState<{
    key: string;
    rows: SupportStaffLogRow[] | null;
  }>({ key: '', rows: null });

  useEffect(() => loadDirectory(), [loadDirectory]);
  useEffect(() => {
    let live = true;
    load(studentSourcedId).then(
      (rows) => live && setState({ key, rows }),
      (err: unknown) => {
        logError('supportStaff.log', err);
        if (live) setState({ key, rows: null });
      }
    );
    return () => {
      live = false;
    };
  }, [load, studentSourcedId, key]);

  if (state.key !== key)
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 size={20} className="animate-spin" aria-label="Loading" />
      </div>
    );
  if (!state.rows)
    return (
      <CaseloadMessage
        title="The activity log didn't load."
        action={{
          label: 'Try again',
          onClick: () => setAttempt((n) => n + 1),
          anchor: retryAnchor,
        }}
      />
    );
  if (state.rows.length === 0)
    return <CaseloadMessage title="No changes yet this school year." />;

  const nameOf = (email: string) => {
    const name = directory.find((d) => d.email === email)?.name ?? '';
    return name.length > 0 ? name : email;
  };
  const severalClasses = Object.keys(classNames).length > 1;
  return (
    <ul className="divide-y divide-slate-200 border-y border-slate-200">
      {state.rows.map((row) => {
        const cls =
          severalClasses && row.classlinkClassId
            ? classNames[row.classlinkClassId]
            : undefined;
        return (
          <li key={row.id} className="flex flex-col gap-0.5 py-2.5 text-sm">
            <span className="break-words text-slate-800">
              {supportStaffLogLine(t, row, {
                actor:
                  row.actorEmail === myEmail
                    ? t('supportStaff.log.you', { defaultValue: 'You' })
                    : nameOf(row.actorEmail),
                staff: row.staffEmail ? nameOf(row.staffEmail) : '',
                student: studentName,
              })}
            </span>
            <span className="text-xs text-slate-500">
              {[WHEN.format(row.at), cls].filter(Boolean).join(' · ')}
            </span>
          </li>
        );
      })}
    </ul>
  );
};
