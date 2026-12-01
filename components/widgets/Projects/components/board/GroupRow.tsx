import React from 'react';
import { ChevronRight } from 'lucide-react';
import type {
  ProjectGroup,
  ProjectStep,
  ProjectStepState,
  SubShareProjectGroupView,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useProjectGroupWork } from '@/hooks/useProjectGroupWork';
import { useProjectUploads } from '@/hooks/useProjectUploads';
import {
  STEP_STATE_LABELS,
  STEP_STATE_ORDER,
  completedStepCount,
  stepStateOf,
} from '../../projectSteps';
import { STATE_STYLES } from '../../stepVisuals';
import { StateMark } from '../../StateMark';
import {
  cellKey,
  groupColorOf,
  stepsWithWork,
  type ProjectSubmitStatus,
} from '../../boardHelpers';
import { GroupDetails } from './GroupDetails';
import { tourTypeAttr } from '@/config/tourAnchors';
import { ChipSelect } from '@/components/common/ChipSelect';

const stateOptions = STEP_STATE_ORDER.map((state) => (
  <option key={state} value={state}>
    {STEP_STATE_LABELS[state]}
  </option>
));

export type BoardGroup = SubShareProjectGroupView &
  Partial<
    Pick<
      ProjectGroup,
      'memberUids' | 'workLinks' | 'submittedAt' | 'submittedLate'
    >
  >;

const SUBMIT_LABELS: Record<ProjectSubmitStatus, string> = {
  submitted: 'Submitted',
  late: 'Late',
  missing: 'Missing',
};

const SUBMIT_TONES: Record<ProjectSubmitStatus, string> = {
  submitted: 'text-emerald-700',
  late: 'text-amber-700',
  missing: 'text-brand-red-primary',
};

interface GroupRowProps {
  group: BoardGroup;
  steps: ProjectStep[];
  collapsed: boolean;
  dense: boolean;
  /** A substitute sees the tracker but cannot move it. */
  readOnly: boolean;
  /** The live run id; null in a sub share, which opens no listeners. */
  runId: string | null;
  /** D36 — open this row's work/upload listeners for dots even when not expanded. */
  watchWork: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  /** Opens the group's student view; the chevron alone then toggles the details. */
  onOpenGroup: () => void;
  busyKeys: ReadonlySet<string>;
  onPickState: (
    groupId: string,
    stepId: string,
    state: ProjectStepState
  ) => void;
  stickyStyle: React.CSSProperties;
  /** Submitted, Late or Missing on a run that takes submissions. */
  submitStatus?: ProjectSubmitStatus | null;
  /** Clears the submission so the group can edit and submit again. */
  onReopen?: () => Promise<void>;
}

const CELL_PAD = 'min(3px, 0.8cqmin) min(3px, 0.8cqmin)';
const NAME_PAD = 'min(3px, 0.8cqmin) min(8px, 1.8cqmin)';

export const GroupRow: React.FC<GroupRowProps> = ({
  group,
  steps,
  collapsed,
  dense,
  readOnly,
  runId,
  watchWork,
  expanded,
  onToggleExpand,
  onOpenGroup,
  busyKeys,
  onPickState,
  stickyStyle,
  submitStatus = null,
  onReopen,
}) => {
  const { user } = useAuth();
  const listenRunId = runId && (watchWork || expanded) ? runId : null;
  const work = useProjectGroupWork(listenRunId, group.id, group.workLinks);
  const files = useProjectUploads(listenRunId, group.id, user?.uid, 'teacher');
  const withWork = listenRunId
    ? stepsWithWork(work.workLinks, files.uploads)
    : stepsWithWork(group.workLinks ?? [], []);

  const color = groupColorOf(group);
  const nameChip = (
    <span
      className="relative inline-flex min-w-0 items-center overflow-hidden rounded-md"
      style={{
        padding: 'min(2px, 0.5cqmin) min(7px, 1.6cqmin)',
        maxWidth: 'min(220px, 36cqw)',
      }}
    >
      <span aria-hidden className={`absolute inset-0 opacity-20 ${color}`} />
      <span
        className="relative truncate font-bold text-slate-900"
        style={{
          fontSize: dense
            ? 'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))'
            : 'calc(min(15px, 4.6cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {group.name}
      </span>
    </span>
  );
  const statusText = submitStatus && (
    <span
      className={`shrink-0 font-bold ${SUBMIT_TONES[submitStatus]}`}
      style={{
        fontSize: dense
          ? 'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))'
          : 'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {SUBMIT_LABELS[submitStatus]}
    </span>
  );

  const cellHeight = dense ? 'min(20px, 4.2cqmin)' : 'min(30px, 6.5cqmin)';

  return (
    <>
      <tr>
        <th
          scope="row"
          className="sticky left-0 z-1 w-px whitespace-nowrap text-left align-middle font-normal"
          style={{ ...stickyStyle, padding: NAME_PAD }}
        >
          {readOnly || !runId ? (
            <span
              className="flex min-w-0 items-center"
              style={{ gap: 'min(6px, 1.4cqmin)' }}
            >
              {nameChip}
              {statusText}
            </span>
          ) : (
            <span
              className="flex min-w-0 items-center"
              style={{ gap: 'min(3px, 0.8cqmin)' }}
            >
              <button
                type="button"
                onClick={onOpenGroup}
                {...tourTypeAttr('projects.group-student-view', 'projects')}
                title="Student view"
                aria-haspopup="dialog"
                className="flex min-w-0 rounded-md text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
              >
                {nameChip}
              </button>
              <button
                type="button"
                onClick={onToggleExpand}
                {...tourTypeAttr('projects.group-expand', 'projects')}
                aria-expanded={expanded}
                aria-label={`${expanded ? 'Hide' : 'Show'} members and work for ${group.name}`}
                className="shrink-0 rounded-md focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
                style={{ padding: 'min(3px, 0.8cqmin)' }}
              >
                <ChevronRight
                  aria-hidden
                  className={`shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-90' : ''}`}
                  style={{
                    width: 'min(14px, 3.4cqmin)',
                    height: 'min(14px, 3.4cqmin)',
                  }}
                />
              </button>
              {statusText}
            </span>
          )}
        </th>

        {collapsed ? (
          <td style={{ padding: CELL_PAD }}>
            <span
              className="flex items-center"
              style={{ gap: 'min(8px, 1.8cqmin)' }}
            >
              <span
                className="flex flex-1 overflow-hidden rounded-md"
                style={{ gap: 'min(2px, 0.5cqmin)', height: cellHeight }}
              >
                {steps.map((step) => {
                  const state = stepStateOf(group, step.id);
                  const key = cellKey(group.id, step.id);
                  const label = `${group.name}, ${step.title}, ${STEP_STATE_LABELS[state]}`;
                  return readOnly ? (
                    <span
                      key={step.id}
                      role="img"
                      aria-label={label}
                      title={`${step.title}: ${STEP_STATE_LABELS[state]}`}
                      className={`flex-1 ${STATE_STYLES[state].tone}`}
                    />
                  ) : (
                    <ChipSelect
                      key={step.id}
                      face={null}
                      value={state}
                      onChange={(next) =>
                        onPickState(group.id, step.id, next as ProjectStepState)
                      }
                      dataAttrs={{ 'data-project-cell': key }}
                      anchor={tourTypeAttr('projects.step-cell', 'projects')}
                      disabled={busyKeys.has(key)}
                      ariaLabel={label}
                      title={`${step.title}: ${STEP_STATE_LABELS[state]}`}
                      className={`flex-1 min-w-0 ${STATE_STYLES[state].tone} transition-colors has-[select:disabled]:opacity-50`}
                    >
                      {stateOptions}
                    </ChipSelect>
                  );
                })}
              </span>
              <span
                className="shrink-0 font-semibold text-slate-600 tabular-nums"
                style={{
                  fontSize:
                    'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {completedStepCount(group, steps)}/{steps.length}
              </span>
            </span>
          </td>
        ) : (
          steps.map((step) => {
            const state = stepStateOf(group, step.id);
            const key = cellKey(group.id, step.id);
            const hasWork = withWork.has(step.id);
            const review = state === 'readyForReview';
            const label = `${group.name}, ${step.title}, ${STEP_STATE_LABELS[state]}${hasWork ? ', work attached' : ''}`;
            const cell = `relative w-full flex items-center justify-center rounded-md ${STATE_STYLES[state].tone} ${
              review ? 'ring-2 ring-amber-700 ring-offset-1' : ''
            }`;
            const inner = (
              <>
                {!dense && (
                  <StateMark state={state} size="min(14px, 3.6cqmin)" />
                )}
                {hasWork && (
                  <span
                    aria-hidden
                    className="absolute rounded-full border border-white bg-slate-900"
                    style={{
                      top: 'min(2px, 0.5cqmin)',
                      right: 'min(2px, 0.5cqmin)',
                      width: 'min(7px, 1.8cqmin)',
                      height: 'min(7px, 1.8cqmin)',
                    }}
                  />
                )}
              </>
            );
            return (
              <td key={step.id} style={{ padding: CELL_PAD }}>
                {readOnly ? (
                  <span
                    aria-label={label}
                    className={cell}
                    style={{ height: cellHeight }}
                  >
                    {inner}
                  </span>
                ) : (
                  <ChipSelect
                    face={inner}
                    value={state}
                    onChange={(next) =>
                      onPickState(group.id, step.id, next as ProjectStepState)
                    }
                    dataAttrs={{ 'data-project-cell': key }}
                    anchor={tourTypeAttr('projects.step-cell', 'projects')}
                    disabled={busyKeys.has(key)}
                    ariaLabel={label}
                    className={`${cell} transition-colors has-[select:disabled]:opacity-50`}
                    style={{ height: cellHeight }}
                  >
                    {stateOptions}
                  </ChipSelect>
                )}
              </td>
            );
          })
        )}
      </tr>

      {expanded && runId && (
        <tr>
          <td
            colSpan={collapsed ? 2 : steps.length + 1}
            style={{
              padding: 'min(2px, 0.5cqmin) min(4px, 1cqmin) min(6px, 1.4cqmin)',
            }}
          >
            <GroupDetails
              runId={runId}
              groupId={group.id}
              classId={group.classId}
              memberUids={group.memberUids ?? []}
              steps={steps}
              workLinks={work.workLinks}
              uploads={files.uploads}
              workLoading={work.loading || files.loading}
              submittedAt={group.submittedAt}
              submittedLate={group.submittedLate}
              onReopen={readOnly ? undefined : onReopen}
            />
          </td>
        </tr>
      )}
    </>
  );
};
