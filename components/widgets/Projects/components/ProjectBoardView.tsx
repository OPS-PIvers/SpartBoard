import { Button } from '@/components/common/Button';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ClipboardList,
  Flag,
  SquarePen,
  Users,
} from 'lucide-react';
import type { ProjectStepState, ProjectsConfig, WidgetData } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { clearRunClassIds, setRunClassIds } from '../runClassRegistry';
import { useProjectRun } from '@/hooks/useProjectRun';
import { tourAttr } from '@/config/tourAnchors';
import { useSubShareProject } from '../useSubShareProject';
import {
  useSharedBoardItem,
  useSharedBoardItemPublisher,
} from '@/hooks/useSharedBoardItem';
import {
  contentVersion,
  type SharedBoardProjectPayload,
} from '@/utils/sharedBoardItems';
import { projectShareView } from '@/utils/bundleSubShareContent';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { getFontClass, hexToRgba } from '@/utils/styles';
import {
  NO_STUDENT_SIGN_IN_WARNING,
  STEP_STATE_LABELS,
  STEP_STATE_ORDER,
  groupsForClass,
  rosterHasStudentSignIn,
  sortGroupsForBoard,
} from '../projectSteps';
import {
  DENSE_GROUPS,
  DENSE_STEPS,
  DOT_GROUP_LIMIT,
  boardClassIds,
  boardClassOptions,
  boardDefaultClassId,
  cellKey,
  resolveBoardClassId,
  reviewCells,
  rosterForClass,
  submitStatusOf,
} from '../boardHelpers';
import { db } from '@/config/firebase';
import { reopenProjectGroup } from '@/utils/projectRunWrites';
import { STATE_STYLES } from '../stepVisuals';
import { StateMark } from '../StateMark';
import { BoardClassPicker } from './board/BoardClassPicker';
import { GroupRow, type BoardGroup } from './board/GroupRow';
import { openSelectMenu } from '@/utils/selectMenu';
import { GroupViewModal } from './board/GroupViewModal';
import { Spinner } from '@/components/common/Spinner';

const HEADER_PAD = 'min(4px, 1cqmin) min(3px, 0.8cqmin)';

interface ProjectBoardViewProps {
  widget: WidgetData;
  projectId: string;
  onBackToLibrary: () => void;
  onGrade: () => void;
  onManageGroups: () => void;
}

const NO_GROUPS: BoardGroup[] = [];

/** The projected tracker (D31–D37): always a grid, one row per group, one column per step. */
export const ProjectBoardView: React.FC<ProjectBoardViewProps> = ({
  widget,
  projectId,
  onBackToLibrary,
  onGrade,
  onManageGroups,
}) => {
  const config = widget.config as ProjectsConfig;
  const { fontFamily, cardColor = '#ffffff', cardOpacity = 0.75 } = config;
  const collapsed = config.boardCollapsed ?? config.showStatus === false;

  const { updateWidget, updateDashboard, rosters, addToast, activeDashboard } =
    useDashboard();
  const { user } = useAuth();
  const shared = useSubShareProject(projectId);
  // On a Synced or View-Only board the project may be another member's; their
  // client keeps a copy of the tracker under the share.
  const boardItem = useSharedBoardItem<SharedBoardProjectPayload>(
    'project',
    config.projectOwnerUid,
    shared.active ? null : projectId
  );
  const onBoard = boardItem.status === 'foreign';
  const readOnly = shared.active || onBoard;
  // A substitute can read neither the project nor its run, so in a share the
  // bundled copy stands in and no listener is opened against either.
  const live = useProjectRun(
    user?.uid,
    readOnly ? undefined : projectId,
    user?.uid
  );
  const { setStepState } = live;
  const ownTracker = useMemo(
    () =>
      !readOnly && live.run
        ? projectShareView(live.run, projectId, live.groups)
        : null,
    [readOnly, live.run, live.groups, projectId]
  );
  const ownTrackerVersion = useMemo(
    () => (ownTracker ? contentVersion(ownTracker) : null),
    [ownTracker]
  );
  useSharedBoardItemPublisher<SharedBoardProjectPayload>({
    kind: 'project',
    itemId: ownTracker ? projectId : null,
    title: ownTracker?.run.title ?? '',
    version: ownTrackerVersion,
    build: () => Promise.resolve(ownTracker as SharedBoardProjectPayload),
    stampedOwnerUid: config.projectOwnerUid,
    stampOwner: (uid) =>
      updateWidget(widget.id, { config: { projectOwnerUid: uid } }),
  });
  const run = shared.active
    ? shared.run
    : onBoard
      ? (boardItem.item?.payload.run ?? null)
      : live.run;
  const groups: BoardGroup[] = shared.active
    ? shared.groups
    : onBoard
      ? (boardItem.item?.payload.groups ?? NO_GROUPS)
      : live.groups;
  const loading = shared.active
    ? shared.loading
    : boardItem.status === 'pending' || (!onBoard && live.loading);
  const liveRunId = readOnly ? null : (live.run?.id ?? null);

  // A set, not a scalar: two cells can be in flight at once and each owns its key.
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(
    () => new Set<string>()
  );
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [viewGroupId, setViewGroupId] = useState<string | null>(null);
  // Missing is judged against the open time; a due date passing mid-lesson shows on the next open.
  const [openedAt] = useState(() => Date.now());
  const reopenGroup = async (groupId: string) => {
    if (!liveRunId) return;
    try {
      await reopenProjectGroup(db, liveRunId, groupId, user?.uid);
    } catch {
      addToast('That group could not be reopened.', 'error');
    }
  };
  // A substitute can pick a class but must not write the teacher's board.
  const [localClassId, setLocalClassId] = useState<string | null>(null);
  const reviewButtonRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const classIds = useMemo(
    () => boardClassIds(readOnly ? null : live.run, groups),
    [groups, live.run, readOnly]
  );
  const classOptions = useMemo(
    () => boardClassOptions(classIds, run?.classNames, rosters),
    [classIds, rosters, run?.classNames]
  );
  // S13: a board with no class of its own starts on the board's class.
  const defaultClassId = boardDefaultClassId(
    rosters,
    activeDashboard?.defaultRosterId
  );
  const savedClassId = config.boardClassId ?? defaultClassId;
  const selectedClassId = resolveBoardClassId(
    readOnly ? (localClassId ?? savedClassId) : savedClassId,
    classIds
  );
  useEffect(() => {
    setRunClassIds(widget.id, classIds);
    return () => clearRunClassIds(widget.id);
  }, [widget.id, classIds]);
  const selectedRoster = rosterForClass(rosters, selectedClassId);
  // Skipped when no roster is loaded (a sub share): no roster, nothing to judge.
  const noSignIn =
    !readOnly &&
    !!selectedRoster &&
    Array.isArray(selectedRoster.students) &&
    !rosterHasStudentSignIn(selectedRoster);

  const visibleGroups = useMemo(
    () => sortGroupsForBoard(groupsForClass(groups, selectedClassId)),
    [groups, selectedClassId]
  );

  const steps = useMemo(() => run?.steps ?? [], [run?.steps]);
  const waiting = useMemo(
    () => reviewCells(visibleGroups, steps),
    [steps, visibleGroups]
  );
  const dense =
    visibleGroups.length > DENSE_GROUPS || steps.length > DENSE_STEPS;
  const watchAllWork = !readOnly && visibleGroups.length <= DOT_GROUP_LIMIT;
  const viewGroup =
    !readOnly && viewGroupId
      ? live.groups.find((g) => g.id === viewGroupId)
      : undefined;

  const cardStyle = { backgroundColor: hexToRgba(cardColor, cardOpacity) };
  // Sticky cells sit over scrolled content, so they need a near-opaque fill.
  const stickyStyle = {
    backgroundColor: hexToRgba(cardColor, Math.max(cardOpacity, 0.94)),
  };
  const fontClassName = getFontClass(
    fontFamily ?? 'global',
    activeDashboard?.globalStyle?.fontFamily ?? 'sans'
  );

  const runAction = async (action: Promise<void>, key: string) => {
    setBusyKeys((keys) => new Set(keys).add(key));
    try {
      await action;
    } catch {
      addToast('That change could not be saved.', 'error');
    } finally {
      setBusyKeys((keys) => {
        const next = new Set(keys);
        next.delete(key);
        return next;
      });
    }
  };

  const pickState = (
    groupId: string,
    stepId: string,
    state: ProjectStepState
  ) =>
    void runAction(
      setStepState(groupId, stepId, state, 'teacher'),
      cellKey(groupId, stepId)
    );

  const openFirstReview = () => {
    const cell = waiting
      .map((w) =>
        gridRef.current?.querySelector<HTMLSelectElement>(
          `select[data-project-cell="${cellKey(w.groupId, w.stepId)}"]`
        )
      )
      .find((el) => el && !el.disabled);
    if (!cell) return;
    cell.focus();
    openSelectMenu(cell);
  };

  const pickClass = (classId: string) => {
    setExpandedGroupId(null);
    if (readOnly) {
      setLocalClassId(classId);
      return;
    }
    updateWidget(widget.id, { config: { ...config, boardClassId: classId } });
    const picked = rosterForClass(rosters, classId);
    if (picked) updateDashboard({ defaultRosterId: picked.id });
  };

  const backButton = (
    <button
      type="button"
      onClick={onBackToLibrary}
      {...tourAttr('projects.back-to-library', widget.id, 'projects')}
      className="shrink-0 inline-flex items-center rounded-full bg-white/70 border border-slate-200 text-slate-600 font-semibold"
      style={{
        gap: 'min(3px, 0.8cqmin)',
        padding: 'min(4px, 0.9cqmin) min(9px, 2cqmin)',
        fontSize: 'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
      }}
      aria-label="Back to the project library"
    >
      <ChevronLeft
        aria-hidden
        style={{ width: 'min(13px, 3.4cqmin)', height: 'min(13px, 3.4cqmin)' }}
      />
      Library
    </button>
  );

  const framed = (body: React.ReactNode): React.ReactElement => (
    <div
      className="h-full w-full bg-transparent flex flex-col"
      style={{ gap: 'min(8px, 1.8cqmin)', padding: 'min(12px, 2.6cqmin)' }}
    >
      {!readOnly && <div className="shrink-0">{backButton}</div>}
      <div className="flex-1 min-h-0">{body}</div>
    </div>
  );

  if (loading) {
    return framed(
      <div className="h-full w-full flex items-center justify-center">
        <Spinner
          size="ml"
          label="Loading this project"
          style={{ width: 'min(32px, 12cqmin)', height: 'min(32px, 12cqmin)' }}
          className="text-slate-300"
        />
      </div>
    );
  }

  if (!run) {
    return framed(
      <ScaledEmptyState
        icon={ClipboardList}
        title="Not started yet"
        subtitle={
          readOnly
            ? 'This project had no groups yet when it was shared.'
            : 'Set up groups from the Library tab to start this project.'
        }
      />
    );
  }

  const manageGroupsButton = (
    <Button
      type="button"
      onClick={onManageGroups}
      {...tourAttr('projects.manage-groups', widget.id, 'projects')}
      textCase="sentence"
      size="sm"
      shape="pill"
      style={{
        gap: 'min(4px, 1cqmin)',
        padding: 'min(6px, 1.4cqmin) min(12px, 2.8cqmin)',
        fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <Users
        aria-hidden
        style={{ width: 'min(14px, 3.8cqmin)', height: 'min(14px, 3.8cqmin)' }}
      />
      Manage groups
    </Button>
  );

  const body =
    visibleGroups.length === 0 ? (
      <ScaledEmptyState
        icon={ClipboardList}
        title={
          classIds.length === 0 ? 'No groups yet' : 'No groups in this class'
        }
        subtitle={
          readOnly
            ? 'This project runs with another class.'
            : 'Make groups for this class to start tracking it.'
        }
        action={readOnly ? undefined : manageGroupsButton}
      />
    ) : (
      <div
        ref={gridRef}
        {...tourAttr('projects.board-grid', widget.id, 'projects')}
        className="h-full overflow-auto rounded-xl"
        style={{
          ...cardStyle,
          padding: 'min(4px, 1cqmin) min(4px, 1cqmin) min(6px, 1.4cqmin) 0',
        }}
      >
        <table
          className="w-full h-full border-separate"
          style={{
            borderSpacing: 0,
            // Scroll only when cells would fall below a tappable minimum.
            minWidth: collapsed
              ? '220px'
              : `calc(96px + ${steps.length} * 20px)`,
          }}
        >
          <caption className="sr-only">
            {`${run.title}: each group's progress through every step`}
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 top-0 z-3 w-px text-left"
                style={{ ...stickyStyle, padding: HEADER_PAD }}
              >
                <span className="sr-only">Group</span>
              </th>
              {collapsed ? (
                <th
                  scope="col"
                  className="sticky top-0 z-2 align-bottom font-bold text-slate-800"
                  style={{ ...stickyStyle, padding: HEADER_PAD }}
                >
                  <span
                    className="flex items-end"
                    style={{ gap: 'min(8px, 1.8cqmin)' }}
                  >
                    <span
                      className="flex flex-1 min-w-0"
                      style={{ gap: 'min(2px, 0.5cqmin)' }}
                    >
                      {steps.map((step) => (
                        <span
                          key={step.id}
                          title={step.title}
                          className="flex-1 min-w-0 wrap-break-word line-clamp-2 text-center leading-tight"
                          style={{
                            fontSize:
                              'calc(min(18px, 3cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          {step.title}
                        </span>
                      ))}
                    </span>
                    <span
                      aria-hidden
                      className="invisible shrink-0 tabular-nums"
                      style={{
                        fontSize:
                          'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {steps.length}/{steps.length}
                    </span>
                  </span>
                </th>
              ) : (
                steps.map((step) => (
                  <th
                    key={step.id}
                    scope="col"
                    title={step.title}
                    className="sticky top-0 z-2 align-bottom text-center font-bold text-slate-800"
                    style={{
                      ...stickyStyle,
                      width: `${100 / steps.length}%`,
                      padding: HEADER_PAD,
                      fontSize: dense
                        ? 'calc(min(16px, 2.8cqmin) * var(--widget-text-scale, 1))'
                        : 'calc(min(22px, 3.4cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <span
                      className={`block leading-tight wrap-break-word ${
                        dense ? 'line-clamp-2' : 'line-clamp-3'
                      }`}
                    >
                      {step.title}
                    </span>
                  </th>
                ))
              )}
            </tr>
          </thead>
          <tbody>
            {visibleGroups.map((group) => (
              <GroupRow
                key={group.id}
                group={group}
                steps={steps}
                collapsed={collapsed}
                dense={dense}
                readOnly={readOnly}
                runId={liveRunId}
                watchWork={watchAllWork}
                expanded={expandedGroupId === group.id}
                onToggleExpand={() =>
                  setExpandedGroupId((id) =>
                    id === group.id ? null : group.id
                  )
                }
                onOpenGroup={() => setViewGroupId(group.id)}
                busyKeys={busyKeys}
                onPickState={pickState}
                stickyStyle={stickyStyle}
                submitStatus={submitStatusOf(
                  group,
                  readOnly ? null : live.run,
                  openedAt
                )}
                onReopen={
                  (group.submittedAt ?? 0) > 0
                    ? () => reopenGroup(group.id)
                    : undefined
                }
              />
            ))}
          </tbody>
        </table>
      </div>
    );

  return (
    <div
      className={`h-full w-full bg-transparent flex flex-col ${fontClassName}`}
      style={{
        gap: 'min(6px, 1.4cqmin)',
        padding: 'min(12px, 2.6cqmin)',
      }}
    >
      <div
        className="flex items-center justify-between shrink-0"
        style={{ gap: 'min(8px, 1.8cqmin)' }}
      >
        <div
          className="flex items-center min-w-0"
          style={{ gap: 'min(6px, 1.4cqmin)' }}
        >
          {!readOnly && backButton}
          <span
            className="font-black text-slate-800 truncate"
            title={run.title}
            style={{
              fontSize:
                'calc(min(18px, 5.4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {run.title}
          </span>
        </div>
        <div
          className="flex items-center min-w-0"
          style={{ gap: 'min(6px, 1.4cqmin)' }}
        >
          {waiting.length > 0 && !readOnly && (
            <button
              ref={reviewButtonRef}
              type="button"
              onClick={openFirstReview}
              {...tourAttr('projects.review-waiting', widget.id, 'projects')}
              className="shrink-0 inline-flex items-center rounded-full bg-amber-400 font-bold text-amber-950"
              style={{
                gap: 'min(4px, 1cqmin)',
                padding: 'min(4px, 0.9cqmin) min(9px, 2cqmin)',
                fontSize:
                  'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <Flag
                aria-hidden
                style={{
                  width: 'min(12px, 3.2cqmin)',
                  height: 'min(12px, 3.2cqmin)',
                }}
              />
              {waiting.length} waiting for review
            </button>
          )}
          {classOptions.length > 0 && (
            <BoardClassPicker
              widgetId={widget.id}
              options={classOptions}
              value={selectedClassId}
              onChange={pickClass}
            />
          )}
          {/* Every control here writes the teacher's board or their run. */}
          {!readOnly && (
            <>
              <div
                role="group"
                aria-label="Board layout"
                className="shrink-0 inline-flex rounded-full bg-white/70 border border-slate-200"
                style={{ padding: 'min(2px, 0.5cqmin)' }}
              >
                {(
                  [
                    { value: true, label: 'Bars' },
                    { value: false, label: 'Grid' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={collapsed === option.value}
                    {...(option.value
                      ? tourAttr('projects.layout-bars', widget.id, 'projects')
                      : tourAttr(
                          'projects.layout-grid',
                          widget.id,
                          'projects'
                        ))}
                    onClick={() => {
                      if (collapsed === option.value) return;
                      updateWidget(widget.id, {
                        config: { ...config, boardCollapsed: option.value },
                      });
                    }}
                    className={`rounded-full font-semibold transition-colors ${
                      collapsed === option.value
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    style={{
                      padding: 'min(3px, 0.7cqmin) min(9px, 2cqmin)',
                      fontSize:
                        'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <OverflowMenu
                ariaLabel="Project actions"
                triggerAnchor={tourAttr(
                  'projects.actions-menu',
                  widget.id,
                  'projects'
                )}
                tourId="projects.actions-menu-item"
                tourScope="projects"
                items={[
                  {
                    id: 'grade-groups',
                    label: 'Grade groups',
                    icon: SquarePen,
                    onClick: onGrade,
                  },
                  {
                    id: 'manage-groups',
                    label: 'Manage groups',
                    icon: Users,
                    onClick: onManageGroups,
                  },
                ]}
              />
            </>
          )}
        </div>
      </div>

      {noSignIn && (
        <p
          className="shrink-0 flex items-center text-amber-800"
          title={NO_STUDENT_SIGN_IN_WARNING}
          style={{
            gap: 'min(4px, 1cqmin)',
            fontSize: 'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <AlertTriangle
            aria-hidden
            className="shrink-0"
            style={{
              width: 'min(12px, 3.2cqmin)',
              height: 'min(12px, 3.2cqmin)',
            }}
          />
          <span className="truncate">{NO_STUDENT_SIGN_IN_WARNING}</span>
        </p>
      )}

      <div className="flex-1 min-h-0">{body}</div>

      {visibleGroups.length > 0 && (
        <div
          className="shrink-0 flex flex-wrap items-center text-slate-600"
          style={{
            gap: 'min(10px, 2.2cqmin)',
            fontSize: 'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {STEP_STATE_ORDER.map((state) => (
            <span
              key={state}
              className="flex items-center"
              style={{ gap: 'min(4px, 1cqmin)' }}
            >
              <span
                aria-hidden
                className={`flex items-center justify-center rounded-sm ${STATE_STYLES[state].tone}`}
                style={{
                  width: 'min(16px, 4cqmin)',
                  height: 'min(16px, 4cqmin)',
                }}
              >
                <StateMark state={state} size="min(10px, 2.6cqmin)" />
              </span>
              {STEP_STATE_LABELS[state]}
            </span>
          ))}
        </div>
      )}

      {viewGroup && live.run && (
        <GroupViewModal
          run={live.run}
          group={viewGroup}
          onClose={() => setViewGroupId(null)}
          onSetState={(stepId, state) =>
            setStepState(viewGroup.id, stepId, state, 'teacher')
          }
        />
      )}
    </div>
  );
};
