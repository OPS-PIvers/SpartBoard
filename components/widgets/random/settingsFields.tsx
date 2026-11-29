import React from 'react';
import { Lock } from 'lucide-react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import type {
  ProjectsConfig,
  RandomConfig,
  RandomGroup,
  StationsConfig,
} from '@/types';
import { resolveRandomGroupName } from './groupNames';
import {
  buildStationsFromRandomGroups,
  shouldResolveRosterNames,
} from '@/components/widgets/Stations/nexus';
import { getLocalIsoDate } from '@/utils/localDate';
import {
  countRosterGroupMembers,
  groupMakerGroups,
} from '@/utils/rosterGroups';
import { combineRosterNames } from '@/utils/rosterNameLists';
import { useRosterGroupsIntegrationSettings } from '@/hooks/useRosterGroupsIntegrationSettings';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { openConnectionEditor } from '@/context/connectionsUiStore';
import { getTitle } from '@/utils/widgetHelpers';
import { safeSize } from './groupMaker';
import {
  classSwitchPatch,
  useWidgetRoster as useSharedWidgetRoster,
} from '@/components/common/useWidgetRoster';

/** The class this Group Maker draws from, which can differ from the board's active class. */
function useWidgetRoster(ctx: CustomRenderCtx) {
  const { rosterId, roster, perWidget, selectRoster } = useSharedWidgetRoster({
    ...ctx.widget,
    config: ctx.config,
  });
  return { rosterId, roster: roster ?? undefined, perWidget, selectRoster };
}

function useStudentCount(ctx: CustomRenderCtx): number {
  const config = ctx.config as unknown as RandomConfig;
  const { roster: activeRoster } = useWidgetRoster(ctx);
  if ((config.rosterMode ?? 'class') === 'class' && activeRoster) {
    const absent =
      activeRoster.absent?.date === getLocalIsoDate()
        ? activeRoster.absent.studentIds.length
        : 0;
    return Math.max(0, activeRoster.students.length - absent);
  }
  return combineRosterNames(config.firstNames ?? '', config.lastNames ?? '')
    .length;
}

export const RandomGroupCountField: React.FC<{
  ctx: CustomRenderCtx;
  kind: 'home' | 'expert' | 'groups';
}> = ({ ctx, kind }) => {
  const config = ctx.config as unknown as RandomConfig;
  const count = useStudentCount(ctx);
  // Groups mode defaults to 3 per group, jigsaw to 4 — mirror RandomWidget so
  // the panel and the on-widget stepper never disagree.
  const groupSize = config.groupSize ?? (kind === 'groups' ? 3 : 4);
  const estimatedHome = Math.max(2, Math.ceil(count / safeSize(groupSize)));
  const home = Math.max(2, config.numHomeGroups ?? estimatedHome);
  const value =
    kind === 'home'
      ? home
      : kind === 'groups'
        ? Math.max(2, config.numGroups ?? estimatedHome)
        : (config.numExpertGroups ?? Math.max(2, Math.ceil(home / 2)));
  const key =
    kind === 'home'
      ? 'numHomeGroups'
      : kind === 'groups'
        ? 'numGroups'
        : 'numExpertGroups';

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      className="flex items-center gap-3"
      {...tourAttr(
        'widget-settings.random.group-count',
        ctx.widget.id,
        ctx.widget.type
      )}
    >
      {/* no-tour-anchor: the wrapping group row carries the group-count anchor */}
      <input
        type="range"
        min={2}
        max={20}
        step={1}
        value={value}
        aria-labelledby={ctx.labelId}
        onChange={(event) =>
          ctx.updateConfig({ [key]: event.target.valueAsNumber })
        }
        className="w-full accent-brand-blue-primary"
      />
      <span className="w-8 text-right text-xs text-slate-600">{value}</span>
    </div>
  );
};

export const RandomRosterActionsField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const { showConfirm } = useDialog();
  const { roster: activeRoster } = useWidgetRoster(ctx);

  const importRoster = () => {
    if (!activeRoster) return;
    ctx.updateConfig({
      firstNames: activeRoster.students
        .map((student) => student.firstName)
        .join('\n'),
      lastNames: activeRoster.students
        .map((student) => student.lastName)
        .join('\n'),
      lastResult: null,
      remainingStudents: [],
    });
  };

  const clearNames = async () => {
    const confirmed = await showConfirm(
      ctx.t('widgetSettings.random.clearNamesConfirm'),
      {
        title: ctx.t('widgetSettings.random.clearNamesTitle'),
        confirmLabel: ctx.t('widgetSettings.random.clear'),
        variant: 'danger',
      }
    );
    if (confirmed) {
      ctx.updateConfig({
        firstNames: '',
        lastNames: '',
        lastResult: null,
        remainingStudents: [],
      });
    }
  };

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      className="grid grid-cols-2 gap-2"
    >
      <button
        type="button"
        disabled={!activeRoster}
        onClick={importRoster}
        className="rounded-lg bg-brand-blue-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
        {...tourAttr(
          'widget-settings.random.import-class',
          ctx.widget.id,
          ctx.widget.type
        )}
      >
        {ctx.t('widgetSettings.random.importClass')}
      </button>
      <button
        type="button"
        onClick={() => void clearNames()}
        className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
        {...tourAttr(
          'widget-settings.random.clear-names',
          ctx.widget.id,
          ctx.widget.type
        )}
      >
        {ctx.t('widgetSettings.random.clearNames')}
      </button>
    </div>
  );
};

function resultGroups(result: RandomConfig['lastResult']): RandomGroup[] {
  if (!Array.isArray(result) || result.length === 0) return [];
  const first = result[0];
  if (typeof first === 'object' && first !== null && 'names' in first) {
    return result as RandomGroup[];
  }
  if (Array.isArray(first)) {
    return (result as unknown as string[][]).map((names, index) => ({
      id: `Group ${index + 1}`,
      names: names ?? [],
    }));
  }
  return [];
}

export const RandomSendToStationsField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const {
    activeDashboard,
    activeRosterId,
    addToast,
    setActiveRoster,
    updateWidget,
  } = useDashboard();
  const { showConfirm } = useDialog();
  const { roster: widgetRoster, perWidget } = useWidgetRoster(ctx);
  const stationsWidget = activeDashboard?.widgets.find(
    (widget) => widget.type === 'stations'
  );

  const send = async () => {
    if (!stationsWidget) {
      addToast(ctx.t('widgetSettings.random.addStations'), 'info');
      return;
    }
    const config = ctx.config as unknown as RandomConfig;
    const groups = resultGroups(config.lastResult);
    if (groups.length === 0) {
      addToast(ctx.t('widgetSettings.random.generateGroupsFirst'), 'info');
      return;
    }
    const stationsConfig = stationsWidget.config as StationsConfig;
    const existing = stationsConfig.stations ?? [];
    if (
      existing.length > 0 &&
      !(await showConfirm(
        ctx.t('widgetSettings.random.replaceStationsConfirm', {
          count: existing.length,
        }),
        {
          title: ctx.t('widgetSettings.random.replaceStationsTitle'),
          confirmLabel: ctx.t('widgetSettings.random.replace'),
          variant: 'danger',
        }
      ))
    ) {
      return;
    }

    let rosterNameToId: Map<string, string> | undefined;
    let stationsClass: Partial<StationsConfig> = {};
    if (
      shouldResolveRosterNames(config.rosterMode, stationsConfig.rosterMode)
    ) {
      const roster = widgetRoster;
      if (roster) {
        // Stations shows the board's class, so bring it to this Group Maker's class.
        if (perWidget) {
          if (stationsConfig.rosterId !== roster.id) {
            stationsClass = classSwitchPatch('stations', roster.id);
          }
        } else if (roster.id !== activeRosterId) {
          setActiveRoster(roster.id);
        }
        rosterNameToId = new Map(
          roster.students.map((student) => [
            `${student.firstName} ${student.lastName}`.trim(),
            student.id,
          ])
        );
      }
    }
    const next = buildStationsFromRandomGroups(
      groups,
      activeDashboard?.sharedGroups,
      rosterNameToId
    );
    updateWidget(stationsWidget.id, {
      config: { ...stationsConfig, ...stationsClass, ...next },
    });
    addToast(
      ctx.t('widgetSettings.random.groupsSent', { count: groups.length }),
      'success'
    );
  };

  return (
    <button
      id={ctx.id}
      type="button"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      disabled={!stationsWidget}
      onClick={() => void send()}
      className="w-full rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
      {...tourAttr(
        'widget-settings.random.send-stations',
        ctx.widget.id,
        ctx.widget.type
      )}
    >
      {ctx.t('widgetSettings.random.sendToStations')}
    </button>
  );
};

/**
 * D7/A5 — the Group Maker pushes a group set over to Projects; Projects then
 * confirms the import. The push stages a snapshot rather than committing it,
 * because resolving students to district accounts can only be reported where
 * the teacher can see who fell out (D8).
 */
export const RandomSendToProjectsField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const { activeDashboard, addToast, updateWidget } = useDashboard();
  const { showConfirm } = useDialog();
  const { rosterId: activeRosterId } = useWidgetRoster(ctx);
  const projectsWidget = activeDashboard?.widgets.find(
    (widget) => widget.type === 'projects'
  );

  const send = async () => {
    if (!projectsWidget) {
      addToast(ctx.t('widgetSettings.random.addProjects'), 'info');
      return;
    }
    const config = ctx.config as unknown as RandomConfig;
    // A typed name list cannot resolve to students, so it is refused outright
    // rather than importing groups nobody can sign in to (D7).
    if ((config.rosterMode ?? 'class') !== 'class' || !activeRosterId) {
      addToast(ctx.t('widgetSettings.random.projectsNeedsRoster'), 'info');
      return;
    }
    // Keep each group's original position: the "Group N" fallback has to match
    // what the Group Maker itself shows, so an empty group cannot renumber it.
    const groups = resultGroups(config.lastResult)
      .map((group, index) => ({ group, index }))
      .filter(({ group }) => (group.studentIds?.length ?? 0) > 0);
    if (groups.length === 0) {
      addToast(
        ctx.t('widgetSettings.random.generateGroupsFirstProjects'),
        'info'
      );
      return;
    }

    const projectsConfig = projectsWidget.config as ProjectsConfig;
    if (
      projectsConfig.pendingImport &&
      !(await showConfirm(
        ctx.t('widgetSettings.random.replaceProjectsImportConfirm'),
        {
          title: ctx.t('widgetSettings.random.replaceProjectsImportTitle'),
          confirmLabel: ctx.t('widgetSettings.random.replace'),
          variant: 'danger',
        }
      ))
    ) {
      return;
    }

    updateWidget(projectsWidget.id, {
      config: {
        ...projectsConfig,
        pendingImport: {
          rosterId: activeRosterId,
          at: Date.now(),
          groups: groups.map(({ group, index }) => {
            // D33 — a shared group's color travels with it to the project board.
            const color = activeDashboard?.sharedGroups?.find(
              (shared) => shared.id === group.id
            )?.color;
            return {
              name: resolveRandomGroupName(
                group,
                index,
                activeDashboard?.sharedGroups
              ),
              studentIds: group.studentIds ?? [],
              ...(color ? { color } : {}),
            };
          }),
        },
      },
    });
    addToast(
      ctx.t('widgetSettings.random.groupsSentToProjects', {
        count: groups.length,
      }),
      'success'
    );
  };

  return (
    <button
      id={ctx.id}
      type="button"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      disabled={!projectsWidget}
      onClick={() => void send()}
      className="w-full rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-40"
      {...tourAttr(
        'widget-settings.random.send-projects',
        ctx.widget.id,
        ctx.widget.type
      )}
    >
      {ctx.t('widgetSettings.random.sendToProjects')}
    </button>
  );
};

/**
 * "Keep these groups together" — the Lock role
 * (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D6/D7).
 *
 * Deliberately separate from the pool control in the class picker: one
 * checkbox meaning "include" or "keep together" depending on what else is
 * ticked was rejected as unexplainable. Reuses the Randomizer's existing lock
 * metaphor — the same idea as pinning a single name, applied to a saved group
 * — rather than introducing the word "constraints".
 *
 * Teacher-facing surface, so group names are shown here.
 */
export const RandomLockedGroupsField: React.FC<{ ctx: CustomRenderCtx }> = ({
  ctx,
}) => {
  const config = ctx.config as unknown as RandomConfig;
  const rollout = useRosterGroupsIntegrationSettings();
  const { roster: activeRoster } = useWidgetRoster(ctx);
  const groups = groupMakerGroups(activeRoster);
  const locked = Array.isArray(config.lockedRosterGroupIds)
    ? config.lockedRosterGroupIds
    : [];

  // The schema gates the card on the permission; the org-wide switch is read
  // here so the listener stays on this widget's panel rather than every one.
  // Explained rather than left as a control that silently does nothing.
  if (!rollout.enabled) {
    return (
      <p id={ctx.id} className="text-xs text-slate-500">
        {ctx.t('widgetSettings.random.rosterGroupsOff')}
      </p>
    );
  }

  if ((config.rosterMode ?? 'class') !== 'class' || groups.length === 0) {
    return (
      <p id={ctx.id} className="text-xs text-slate-500">
        {ctx.t('widgetSettings.random.lockedGroupsEmpty')}
      </p>
    );
  }

  const toggle = (groupId: string) => {
    const next = locked.includes(groupId)
      ? locked.filter((id) => id !== groupId)
      : [...locked, groupId];
    ctx.updateConfig({ lockedRosterGroupIds: next });
  };

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      className="flex flex-col gap-1"
    >
      {groups.map((g, groupIndex) => {
        const size = countRosterGroupMembers(activeRoster, g.id) ?? 0;
        return (
          <label
            key={g.id}
            className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer"
          >
            <input
              type="checkbox"
              checked={locked.includes(g.id)}
              onChange={() => toggle(g.id)}
              {...tourFieldAttr(
                'widget-settings.random.locked-group',
                ctx.widget.type,
                `row-${groupIndex + 1}`
              )}
              data-tour-widget={ctx.widget.id}
              className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary/40"
            />
            <Lock size={14} className="text-slate-400 shrink-0" />
            <span className="truncate">{g.name}</span>
            <span className="ml-auto text-xs tabular-nums text-slate-400">
              {size}
            </span>
          </label>
        );
      })}
    </div>
  );
};

/**
 * "Save as class groups" — the write-back half of the two-way link
 * (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D3/D18).
 *
 * Always creates; it never edits a saved group in place, so a teacher can't
 * lose a hand-built group to a stray randomize. Saves `studentIds` rather
 * than display names (D4), and writes through `appendRosterGroups` so a group
 * another tab added in the meantime survives (D24).
 */
export const RandomSaveAsClassGroupsField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const { addToast, appendRosterGroups } = useDashboard();
  const { showPrompt } = useDialog();
  const rollout = useRosterGroupsIntegrationSettings();
  const config = ctx.config as unknown as RandomConfig;
  const { roster: activeRoster } = useWidgetRoster(ctx);

  const save = async () => {
    const groups = resultGroups(config.lastResult).filter(
      (g) => (g.studentIds?.length ?? 0) > 0
    );
    if (!activeRoster || groups.length === 0) {
      addToast(
        ctx.t('widgetSettings.random.saveAsGroupsNeedsClassGroups'),
        'info'
      );
      return;
    }
    // Dated by default so six rounds of "Team 1" stay tellable apart.
    const dated = `${ctx.t('widgetSettings.random.saveAsGroupsPrefix')} – ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
    const base = await showPrompt(
      ctx.t('widgetSettings.random.saveAsGroupsPrompt', {
        count: groups.length,
      }),
      {
        title: ctx.t('widgetSettings.random.saveAsGroupsTitle'),
        defaultValue: dated,
        confirmLabel: ctx.t('widgetSettings.random.saveAsGroupsConfirm'),
      }
    );
    if (base === null) return;
    const name = base.trim() || dated;
    try {
      await appendRosterGroups(
        activeRoster.id,
        groups.map((g, i) => ({
          id: crypto.randomUUID(),
          name: `${name} (${i + 1})`,
          studentIds: g.studentIds ?? [],
        }))
      );
      addToast(
        ctx.t('widgetSettings.random.saveAsGroupsDone', {
          count: groups.length,
        }),
        'success'
      );
    } catch {
      addToast(ctx.t('widgetSettings.random.saveAsGroupsFailed'), 'error');
    }
  };

  if (!rollout.enabled) {
    return (
      <p id={ctx.id} className="text-xs text-slate-500">
        {ctx.t('widgetSettings.random.rosterGroupsOff')}
      </p>
    );
  }

  // Custom-name mode has no roster to save into, so the button could only ever
  // toast. Mirrors the same guard on the lock card above.
  if ((config.rosterMode ?? 'class') !== 'class') {
    return (
      <p id={ctx.id} className="text-xs text-slate-500">
        {ctx.t('widgetSettings.random.saveAsGroupsNeedsClassGroups')}
      </p>
    );
  }

  return (
    <button
      id={ctx.id}
      type="button"
      {...tourAttr(
        'widget-settings.random.save-as-groups',
        ctx.widget.id,
        ctx.widget.type
      )}
      onClick={() => void save()}
      className="w-full px-3 py-2 text-sm font-bold text-brand-blue-primary bg-white border border-dashed border-slate-300 rounded-lg hover:border-brand-blue-primary hover:bg-brand-blue-lighter transition-colors"
    >
      {ctx.t('widgetSettings.random.saveAsGroupsAction')}
    </button>
  );
};

/** While the Randomizer Follows a Stations widget: where its names come from, and a way to the connection. */
export const RandomNamesFromStationsField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const { activeDashboard } = useDashboard();
  const leader = ctx.followLeader;
  if (!leader || !activeDashboard) return null;
  const follow = activeDashboard.connections?.find(
    (c) =>
      c.kind === 'follow' &&
      c.followerId === ctx.widget.id &&
      c.leaderId === leader.id
  );
  const title =
    [leader.customTitle?.trim(), ctx.toolLabel?.(leader.type)].find(Boolean) ??
    getTitle(leader);
  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2"
    >
      <span className="min-w-0 text-sm text-slate-700">
        {ctx.t('widgetSettings.random.namesFromStations', { title })}
      </span>
      <button
        type="button"
        disabled={!follow}
        onClick={() =>
          follow &&
          openConnectionEditor(
            activeDashboard.id,
            follow,
            activeDashboard.connections ?? []
          )
        }
        className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-brand-blue-primary hover:bg-slate-100 disabled:opacity-40"
        {...tourAttr(
          'widget-settings.random.names-connection',
          ctx.widget.id,
          ctx.widget.type
        )}
      >
        {ctx.t('widgetSettings.random.editConnection')}
      </button>
    </div>
  );
};
