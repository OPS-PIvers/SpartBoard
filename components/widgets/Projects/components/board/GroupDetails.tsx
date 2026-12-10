import React, { useState } from 'react';
import { CheckCircle2, History, Link2, Paperclip, Users } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';
import type { ProjectStep, ProjectUpload, ProjectWorkLink } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { lastFirst } from '@/utils/studentName';
import { StudentNameList } from '@/components/common/StudentNameList';
import { useProjectGroupEvents } from '@/hooks/useProjectGroupEvents';
import { sortUploads, uploadArchiveLabel } from '../../projectUploads';
import { describeEvent, relativeTime } from '../../boardHelpers';
import { SectionLabel } from '@/components/common/SectionLabel';

interface GroupDetailsProps {
  runId: string;
  groupId: string;
  classId: string;
  memberUids: string[];
  steps: ProjectStep[];
  workLinks: ProjectWorkLink[];
  uploads: ProjectUpload[];
  workLoading: boolean;
  submittedAt?: number;
  submittedLate?: boolean;
  /** Present when the group has submitted and the teacher may reopen it. */
  onReopen?: () => Promise<void>;
}

const TEXT = 'min(13px, 3.8cqmin)';
const SMALL = 'min(11px, 3.2cqmin)';
const ICON = { width: 'min(13px, 3.4cqmin)', height: 'min(13px, 3.4cqmin)' };

const stepTitle = (steps: ProjectStep[], stepId?: string): string | null =>
  stepId ? (steps.find((s) => s.id === stepId)?.title ?? null) : null;

const Section: React.FC<{
  icon: typeof Users;
  label: string;
  children: React.ReactNode;
}> = ({ icon: Icon, label, children }) => (
  <section className="min-w-0">
    <SectionLabel
      as="h4"
      size="inherit"
      tracking="wide"
      block={false}
      className="flex items-center"
      style={{
        gap: 'min(4px, 1cqmin)',
        fontSize: `calc(${SMALL} * var(--widget-text-scale, 1))`,
      }}
    >
      <Icon aria-hidden style={ICON} />
      {label}
    </SectionLabel>
    <div
      style={{
        marginTop: 'min(4px, 1cqmin)',
        fontSize: `calc(${TEXT} * var(--widget-text-scale, 1))`,
      }}
    >
      {children}
    </div>
  </section>
);

const Quiet: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-slate-500">{children}</p>
);

/** D35 — members, work and recent events for one expanded row; listeners live only while it is open. */
export const GroupDetails: React.FC<GroupDetailsProps> = ({
  runId,
  groupId,
  classId,
  memberUids,
  steps,
  workLinks,
  uploads,
  workLoading,
  submittedAt,
  submittedLate,
  onReopen,
}) => {
  const [reopening, setReopening] = useState(false);
  const { orgId } = useAuth();
  const hasSignIn = !classId.startsWith('local:');
  const { byStudentUid } = useAssignmentPseudonymsMulti(
    hasSignIn && memberUids.length > 0 ? runId : null,
    [classId],
    orgId
  );
  const { events, loading: eventsLoading } = useProjectGroupEvents(
    runId,
    groupId
  );
  // Captured once per expand so render stays pure; "2m ago" need not tick.
  const [now] = useState(() => Date.now());

  const nameOf = (uid: string): string | undefined =>
    lastFirst(byStudentUid.get(uid)) || undefined;
  const names = memberUids.map(nameOf).filter((n): n is string => Boolean(n));
  const namesPending = memberUids.length > 0 && byStudentUid.size === 0;

  return (
    <div
      className="grid rounded-lg bg-white/80 text-slate-700"
      style={{
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 40cqw), 1fr))',
        gap: 'min(12px, 2.4cqmin)',
        padding: 'min(10px, 2cqmin) min(12px, 2.4cqmin)',
      }}
    >
      {submittedAt !== undefined && submittedAt > 0 && (
        <Section
          icon={CheckCircle2}
          label={submittedLate ? 'Late' : 'Submitted'}
        >
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span>
              {new Date(submittedAt).toLocaleString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </span>
            {onReopen && (
              <button
                type="button"
                {...tourTypeAttr('projects.group-reopen', 'projects')}
                disabled={reopening}
                onClick={() => {
                  setReopening(true);
                  void onReopen().finally(() => setReopening(false));
                }}
                className="font-bold text-brand-blue-primary hover:underline disabled:opacity-50"
              >
                Reopen
              </button>
            )}
          </p>
        </Section>
      )}

      <Section icon={Users} label="Members">
        {memberUids.length === 0 ? (
          <Quiet>No students have joined.</Quiet>
        ) : namesPending ? (
          <Quiet>Loading names…</Quiet>
        ) : names.length > 0 ? (
          <StudentNameList names={names} aria-label="Members" />
        ) : (
          <p className="leading-snug">{`${memberUids.length} students`}</p>
        )}
      </Section>

      <Section icon={Link2} label="Work">
        {workLoading ? (
          <Quiet>Loading…</Quiet>
        ) : workLinks.length === 0 && uploads.length === 0 ? (
          <Quiet>Nothing shared yet.</Quiet>
        ) : (
          <ul className="space-y-0.5">
            {workLinks.map((link) => {
              const forStep = stepTitle(steps, link.stepId);
              return (
                <li key={link.id} className="flex min-w-0 items-baseline gap-1">
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate font-semibold text-brand-blue-primary hover:underline"
                    data-pii="true"
                  >
                    {link.label?.trim() ? link.label : link.url}
                  </a>
                  {forStep && (
                    <span
                      className="shrink-0 text-slate-500"
                      style={{
                        fontSize: `calc(${SMALL} * var(--widget-text-scale, 1))`,
                      }}
                    >
                      {forStep}
                    </span>
                  )}
                </li>
              );
            })}
            {sortUploads(uploads).map((upload) => (
              <li key={upload.id} className="flex min-w-0 items-baseline gap-1">
                <Paperclip
                  aria-hidden
                  className="shrink-0 self-center text-slate-400"
                  style={ICON}
                />
                {upload.driveUrl ? (
                  <a
                    href={upload.driveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate font-semibold text-brand-blue-primary hover:underline"
                    data-pii="true"
                  >
                    {upload.fileName}
                  </a>
                ) : (
                  <span className="truncate font-semibold" data-pii="true">
                    {upload.fileName}
                  </span>
                )}
                <span
                  className="shrink-0 text-slate-500"
                  style={{
                    fontSize: `calc(${SMALL} * var(--widget-text-scale, 1))`,
                  }}
                >
                  {uploadArchiveLabel(upload)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={History} label="Recent">
        {eventsLoading ? (
          <Quiet>Loading…</Quiet>
        ) : events.length === 0 ? (
          <Quiet>No activity yet.</Quiet>
        ) : (
          <ul className="space-y-0.5">
            {events.map((event) => (
              <li key={event.id} className="leading-snug">
                {describeEvent(event, steps, nameOf)}
                <span
                  className="text-slate-500"
                  style={{
                    fontSize: `calc(${SMALL} * var(--widget-text-scale, 1))`,
                  }}
                >
                  {' · '}
                  {relativeTime(event.at, now)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
};
